#!/usr/bin/env node
/**
 * Catalog sync CLI: Google Sheet + Drive → src/data/catalog/*.json + public/images/catalog/**.
 *
 *   plan     [--dry-run] [--allow-bulk] --out DIR   read sheet + Drive, compute changes, save a snapshot
 *   apply    --out DIR                              render images, write the catalog, validate (needs sharp)
 *   finalize --out DIR --deployed true|false [--result ok|failed] [--detail TEXT]
 *                                                   write statuses/messages back to the sheet, release the lock
 *   validate                                        validate the catalog in the working tree
 *   setup-sheet [--prepopulate]                     create/repair the workbook layout (idempotent)
 *   release-lock                                    clear a stuck lock
 *   deploy-guard --worker NAME --mode sync|release|dry-run --target production|staging
 *
 * Environment: CATALOG_SHEET_ID, CATALOG_DRIVE_ROOT_IDS (comma-separated), CATALOG_SA_EMAIL,
 * GOOGLE_ACCESS_TOKEN or GOOGLE_IMPERSONATE_SERVICE_ACCOUNT, SITE_URL, QUIET_MINUTES (10), SHEET_QUIET_SECONDS (120),
 * MAX_IMAGES_PER_RUN (150), CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN (deploy-guard), GITHUB_OUTPUT.
 * Exit codes: 0 ok, 1 failure, 3 blocked by a safety gate, 4 skipped (lock held / owner editing).
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { createGoogleClient, getAccessToken, walkDrive } from './lib/google.mjs';
import { SyncError } from './lib/http.mjs';
import { logger } from './lib/log.mjs';
import { COLUMNS, LAST_COL, SHEET, STATUS, colLetter, headerMatches, loadLabels, normalizeCode, q, rowToObject } from './lib/sheet-schema.mjs';
import { readCatalog, readManifest, writeCatalog, writeFileAtomic } from './lib/catalog-io.mjs';
import { buildDriveIndex, computePlan } from './lib/model.mjs';
import { acquireLock, releaseLock } from './lib/lock.mjs';
import { validateCatalog } from './lib/validate.mjs';
import { catalogToRows, productUrl } from './lib/export-rows.mjs';
import { setupSheet } from './lib/sheet-setup.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const { positionals, values: args } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string', default: path.join(process.env.RUNNER_TEMP ?? '/tmp', 'catalog-sync') },
    'dry-run': { type: 'boolean', default: false },
    'allow-bulk': { type: 'boolean', default: false },
    prepopulate: { type: 'boolean', default: false },
    deployed: { type: 'string' },
    'failed-sha': { type: 'string', default: '' },
    force: { type: 'boolean', default: false },
    result: { type: 'string', default: 'ok' },
    detail: { type: 'string', default: '' },
    worker: { type: 'string' },
    mode: { type: 'string', default: 'sync' },
    target: { type: 'string', default: 'production' },
  },
});
const cmd = positionals[0];
const env = process.env;
const MAX_ROWS = 1000;
const runId = env.GITHUB_RUN_ID ? `gh-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT ?? 1}` : `local-${process.pid}-${Date.now()}`;
const runUrl = env.GITHUB_RUN_ID ? `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}` : '';
const siteUrl = env.SITE_URL || 'https://alnasrfurniture.com';
const snapshotPath = () => path.join(args.out, 'snapshot.json');

function output(key, value) {
  if (env.GITHUB_OUTPUT) fs.appendFileSync(env.GITHUB_OUTPUT, `${key}=${value}\n`);
}
function summary(md) {
  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, md + '\n');
}
const cairo = (ms) => new Date(ms).toLocaleString('sv-SE', { timeZone: 'Africa/Cairo', hour12: false }).slice(0, 16);
const required = (k) => { if (!env[k]) throw new SyncError('validation', `${k} is required`); return env[k]; };

async function google() {
  return createGoogleClient({ token: await getAccessToken({ env }) });
}

async function readSheet(client, sheetId) {
  const [header, body] = await client.getValues(sheetId, [`${q(SHEET.products)}!A1:${LAST_COL}1`, `${q(SHEET.products)}!A2:${LAST_COL}${MAX_ROWS}`]);
  if (!headerMatches(header[0])) {
    const got = (header[0] ?? []).join(' | ');
    throw new SyncError('safety', `sheet header does not match the expected columns (got: ${got.slice(0, 300)})`);
  }
  return body.map((cells, i) => ({ rowNumber: i + 2, cells, raw: rowToObject(cells) }));
}

// ---------------------------------------------------------------------------------------------- plan
async function plan() {
  const dry = args['dry-run'];
  const sheetId = required('CATALOG_SHEET_ID');
  const rootIds = required('CATALOG_DRIVE_ROOT_IDS').split(',').map((s) => s.trim()).filter(Boolean);
  const client = await google();
  const now = Date.now();
  fs.mkdirSync(args.out, { recursive: true });

  // Owner still typing? (ignore the service account's own writes)
  const meta = await client.getFile(sheetId, 'modifiedTime,lastModifyingUser(me,displayName)');
  const quietS = Number(env.SHEET_QUIET_SECONDS ?? 120);
  if (!meta.lastModifyingUser?.me && now - Date.parse(meta.modifiedTime) < quietS * 1000 && !dry) {
    logger.info('plan.skip.owner_editing', { modifiedTime: meta.modifiedTime });
    output('result', 'skipped'); output('changed', 'false');
    summary(`⏸️ Skipped: the sheet was edited less than ${quietS}s ago (owner still editing). Next run picks it up.`);
    return 4;
  }
  if (!dry) await acquireLock(client, sheetId, runId);

  const sheetRows = await readSheet(client, sheetId);
  // Failed deploys of the same commit are retried by later runs at most 3 times (no endless build loops).
  const [[, deployFailures = ''] = []] = (await client.getValues(sheetId, [`${q(SHEET.system)}!A5:B5`]))[0];
  const [failedSha = '', failedCount = '0'] = String(deployFailures).split(':');
  output('failed_sha', failedSha); output('failed_count', failedCount);
  const walk = await walkDrive(client, rootIds);
  const drive = buildDriveIndex(walk);
  const catalog = readCatalog(root);
  const manifest = readManifest(root);
  const labels = loadLabels(root);
  const options = { now, allowBulk: args['allow-bulk'], quietMinutes: Number(env.QUIET_MINUTES ?? 10), siteUrl };
  const failures = failureMap(manifest, drive);
  const result = computePlan({ catalog, rows: sheetRows.map(({ rowNumber, raw }) => ({ rowNumber, raw })), drive, renditions: manifest.renditions, labels, options: { ...options, failures } });

  const snapshot = {
    version: 1, runId, createdAt: new Date(now).toISOString(), dryRun: dry, options,
    sheet: { id: '[redacted]', rows: sheetRows.map(({ rowNumber, cells }) => ({ rowNumber, cells })) },
    drive: { folderCount: walk.folders.length, fileCount: walk.files.length, walk },
    plan: { blocked: result.blocked, changed: result.changed, changes: result.changes, jobs: result.jobs, rows: result.rows, globalMessages: result.globalMessages },
  };
  writeFileAtomic(snapshotPath(), JSON.stringify(snapshot));
  const counts = countOutcomes(result.rows);
  logger.info('plan.done', { changed: result.changed, blocked: result.blocked?.reason ?? null, changes: result.changes.length, jobs: result.jobs.length, folders: walk.folders.length, files: walk.files.length, codeFolders: drive.byCode.size, ...counts });
  output('changed', String(result.changed && !result.blocked));
  output('blocked', result.blocked?.reason ?? '');
  output('result', result.blocked ? 'blocked' : result.changed ? 'changes' : 'no-changes');
  summary(planSummary(result, walk, drive, dry));
  return result.blocked ? 3 : 0;
}

function failureMap(manifest, drive) {
  const m = new Map();
  for (const folders of drive.byCode.values()) for (const f of folders) for (const file of f.files) {
    const key = `${file.driveFileId}:${file.md5 ?? file.sha256 ?? ''}`;
    if (manifest.failures?.[key]) m.set(file.driveFileId, manifest.failures[key].message);
  }
  return m;
}

function countOutcomes(rows) {
  const c = {};
  for (const r of rows) c[r.outcome] = (c[r.outcome] ?? 0) + 1;
  return c;
}

function planSummary(result, walk, drive, dry) {
  const lines = [`## Catalog sync — ${dry ? 'dry run' : 'plan'}`, ''];
  if (result.blocked) lines.push(`⛔ **Blocked by safety gate \`${result.blocked.reason}\`** — nothing was changed. ${result.blocked.removed ? `Products that would leave the site: ${result.blocked.removed.join(', ')}` : ''}`, '');
  lines.push(`Drive: ${walk.folders.length} folders, ${walk.files.length} files, ${drive.byCode.size} product (code) folders. Sheet rows: ${result.rows.length}.`, '');
  const c = countOutcomes(result.rows);
  lines.push('| outcome | rows |', '|---|---|', ...Object.entries(c).map(([k, v]) => `| ${k} | ${v} |`), '');
  if (result.changes.length) lines.push('Changes (codes only):', '', ...result.changes.map((x) => `- ${x.kind}: \`${x.code ?? x.id}\` (${x.fields.join(', ')}${x.pendingImages ? `, ${x.pendingImages} image(s) to render` : ''})`), '');
  return lines.join('\n');
}

// --------------------------------------------------------------------------------------------- apply
async function apply() {
  const snap = JSON.parse(fs.readFileSync(snapshotPath(), 'utf8'));
  if (snap.plan.blocked) throw new SyncError('safety', `plan was blocked (${snap.plan.blocked.reason})`);
  const manifest = readManifest(root);
  manifest.failures ??= {};
  const jobs = snap.plan.jobs;
  const maxImages = Number(env.MAX_IMAGES_PER_RUN ?? 150);
  let rendered = 0, failed = 0;
  if (jobs.length) {
    const { default: sharp } = await import('sharp');
    sharp.cache(false);
    const { renderImage, verifyDownload } = await import('./lib/images.mjs');
    const client = await google();
    const queue = jobs.slice(0, maxImages);
    if (jobs.length > maxImages) logger.warn('apply.images.capped', { total: jobs.length, thisRun: maxImages });
    const worker = async () => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        const failKey = `${job.driveFileId}:${job.md5 ?? job.sha256 ?? ''}`;
        try {
          const buf = await client.download(job.driveFileId);
          verifyDownload(buf, job);
          const { sha256, rendition } = await renderImage({ sharp, buf, job, root });
          manifest.renditions[`${job.productId}:${sha256}`] = { ...rendition, createdAt: snap.createdAt.slice(0, 10) };
          delete manifest.failures[failKey];
          rendered++;
        } catch (e) {
          // Bad files are recorded (shown to the owner, not retried until re-uploaded); transient errors abort the run.
          if (e instanceof SyncError && e.code === 'validation') {
            manifest.failures[failKey] = { message: e.message, at: snap.createdAt.slice(0, 10), code: job.code };
            failed++;
            logger.warn('apply.image.invalid', { code: job.code, file: job.name, reason: e.message, ...(e.details ?? {}) });
          } else throw e;
        }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  }

  // Recompute on the same snapshot with the new renditions (deterministic).
  const catalog = readCatalog(root);
  const walk = snap.drive.walk;
  const drive = buildDriveIndex(walk);
  const labels = loadLabels(root);
  const rows = snap.sheet.rows.map(({ rowNumber, cells }) => ({ rowNumber, raw: rowToObject(cells) }));
  const result = computePlan({ catalog, rows, drive, renditions: manifest.renditions, labels, options: { ...snap.options, failures: failureMap(manifest, drive) } });
  if (result.blocked) throw new SyncError('safety', `blocked: ${result.blocked.reason}`);

  pruneManifest(manifest, result.next, snap.createdAt);
  manifest.renditions = Object.fromEntries(Object.entries(manifest.renditions).sort(([a], [b]) => (a < b ? -1 : 1)));
  manifest.failures = Object.fromEntries(Object.entries(manifest.failures).sort(([a], [b]) => (a < b ? -1 : 1)));
  const written = writeCatalog(root, result.next, manifest);
  const { collectGarbage } = await import('./lib/images.mjs');
  const removed = collectGarbage(root, result.next, manifest);
  const v = validateCatalog(root, readCatalog(root));
  snap.apply = { rows: result.rows, changes: result.changes, rendered, failed, removedFiles: removed.length, written, validation: v, stillPending: result.jobs.length };
  writeFileAtomic(snapshotPath(), JSON.stringify(snap));
  logger.info('apply.done', { rendered, failed, written, removedFiles: removed.length, changes: result.changes.length, stillPending: result.jobs.length, valid: v.ok });
  summary([`### Apply`, '', `Images rendered: ${rendered}, invalid: ${failed}, still pending: ${result.jobs.length}. Files written: ${written.join(', ') || 'none'}. Unreferenced renditions removed: ${removed.length}.`, '', v.ok ? '✅ Catalog validation passed' : `❌ Catalog validation failed:\n\n${v.errors.map((e) => `- ${e}`).join('\n')}`].join('\n'));
  output('catalog_changed', String(written.length > 0));
  if (!v.ok) { for (const e of v.errors) logger.error('validate.error', { error: e }); return 1; }
  return 0;
}

/** Non-legacy renditions not used by the catalog are kept 7 days (in-flight multi-run renders), then dropped. */
function pruneManifest(manifest, catalog, nowIso) {
  const used = new Set();
  for (const p of [...catalog.legacy, ...catalog.expansion]) for (const l of ['en', 'ar']) for (const im of p.gallery[l] ?? []) used.add(im.full);
  const cutoff = Date.parse(nowIso) - 7 * 86400_000;
  for (const [k, r] of Object.entries(manifest.renditions)) {
    if (r.legacy || used.has(r.full)) continue;
    if (!r.createdAt || Date.parse(r.createdAt) < cutoff) delete manifest.renditions[k];
  }
}

// ------------------------------------------------------------------------------------------ finalize
const VALIDATION_LABEL = { ok: '✅ سليم', warning: '⚠️ ملاحظة', error: '❌ خطأ', deferred: '⏳ مستني', draft: '📝 مسودة', pending: '⏳ جاري النشر' };

async function finalize() {
  const snap = JSON.parse(fs.readFileSync(snapshotPath(), 'utf8'));
  if (snap.dryRun) { logger.info('finalize.skip.dry_run'); return 0; }
  const sheetId = required('CATALOG_SHEET_ID');
  const client = await google();
  const deployed = args.deployed === 'true';
  const failedRun = args.result !== 'ok';
  const rows = (snap.apply?.rows ?? snap.plan.rows);
  const catalog = readCatalog(root);
  const all = [...catalog.legacy, ...catalog.expansion];
  const now = Date.now();
  const stamp = cairo(now);

  // Re-read codes + statuses: the owner may have moved/inserted rows or changed a status during the build.
  const current = await readSheet(client, sheetId);
  const byCode = new Map();
  const dupes = new Set();
  for (const r of current) {
    const code = normalizeCode(r.raw.code);
    if (!code) continue;
    if (byCode.has(code)) dupes.add(code);
    byCode.set(code, r);
  }
  const snapRaw = new Map(snap.sheet.rows.map((r) => [r.rowNumber, rowToObject(r.cells)]));
  const data = [];
  const set = (rowNumber, key, value) => data.push({ range: `${q(SHEET.products)}!${colLetter(key)}${rowNumber}`, values: [[value]] });
  let published = 0, errors = 0, pendingDeploy = 0;

  for (const res of rows) {
    if (!res.code || dupes.has(res.code)) continue;
    const cur = byCode.get(res.code);
    if (!cur) continue;
    const before = snapRaw.get(res.rowNumber);
    const statusUnchanged = String(cur.raw.status) === String(before?.status ?? '');
    const live = ['create', 'update', 'republish', 'unchanged'].includes(res.outcome);
    let validation = res.validation;
    const messages = [...res.messages];
    let status = null;
    if (live && ['READY_TO_PUBLISH', 'ERROR', 'PUBLISHED', ''].includes(res.ownerStatus ?? '')) {
      if (deployed && !failedRun) { status = 'PUBLISHED'; if (res.productChanged) published++; }
      else if (res.productChanged || res.ownerStatus !== 'PUBLISHED') { validation = 'pending'; messages.unshift(failedRun ? 'النشر ما كملش — الموقع فضل على النسخة اللي قبلها، وهيتعاد تلقائياً في المزامنة الجاية' : 'في انتظار النشر'); pendingDeploy++; }
    } else if (res.newStatus === 'ERROR') { status = 'ERROR'; }
    if (res.validation === 'error') errors++;
    if (status && statusUnchanged && cur.raw.status !== STATUS[status]) set(cur.rowNumber, 'status', STATUS[status]);

    const p = all.find((x) => x.id === res.id);
    const folder = snap.drive.walk.folders.find((f) => f.id === res.folderId);
    const values = {
      driveFolder: folder ? folder.path.join(' / ') : '—',
      gallery: res.gallerySummary || (p ? `الصور الحالية على الموقع (${p.gallery.en.length})` : ''),
      url: p && p.status !== 'draft' && deployed && !failedRun ? productUrl(siteUrl, catalog.categories, p) : p && p.status !== 'draft' ? String(cur.raw.url ?? '') : '',
      validation: VALIDATION_LABEL[validation] ?? validation,
      messages: messages.join('\n'),
    };
    let touched = false;
    for (const [k, v] of Object.entries(values)) if (String(cur.raw[k] ?? '') !== String(v)) { set(cur.rowNumber, k, v); touched = true; }
    if (touched || (res.productChanged && deployed)) set(cur.rowNumber, 'lastSync', stamp);
  }

  const counts = { active: all.filter((p) => (p.status ?? 'active') === 'active').length, archived: all.filter((p) => p.status === 'archived').length, hidden: all.filter((p) => p.status === 'draft').length };
  const state = snap.plan.blocked ? '⛔ اتوقفت للأمان — ما اتنشرش أي تغيير' : failedRun ? '❌ فشل — الموقع شغال بالنسخة السابقة' : pendingDeploy ? '⏳ في انتظار النشر' : '✅ تمام';
  const dash = [
    ['البند', 'القيمة'],
    ['آخر تشغيل (توقيت القاهرة)', stamp],
    ['النتيجة', state],
    ['تفاصيل', snap.plan.blocked ? snap.plan.blocked.message : failedRun ? (args.detail || 'المطوّر اتبلّغ تلقائياً') : ''],
    ['منتجات اتنشرت/اتعدلت في التشغيل ده', String(published)],
    ['صفوف فيها أخطاء', String(errors)],
    ['المنتجات الظاهرة على الموقع', String(counts.active)],
    ['مؤرشفة / مخفية', `${counts.archived} / ${counts.hidden}`],
    ['فولدرات منتجات في Drive', String(buildDriveIndex(snap.drive.walk).byCode.size)],
    ['ملاحظات عامة', (snap.plan.globalMessages ?? []).join('\n')],
    ['سجل التشغيل (للمطوّر)', runUrl],
  ];
  data.push({ range: `${q(SHEET.dashboard)}!A1:B${dash.length}`, values: dash });
  data.push({ range: `${q(SHEET.system)}!A4:B4`, values: [['last_sync_write', new Date(now).toISOString()]] });
  // deploy failure counter (per commit): read by the next plan to cap automatic retries
  const [[, prevFail = ''] = []] = (await client.getValues(sheetId, [`${q(SHEET.system)}!A5:B5`]))[0];
  const [prevSha, prevCount] = String(prevFail).split(':');
  const failSha = args['failed-sha'];
  const failValue = failedRun && failSha ? `${failSha}:${prevSha === failSha ? Number(prevCount || 0) + 1 : 1}` : deployed && !failedRun ? '' : String(prevFail);
  data.push({ range: `${q(SHEET.system)}!A5:B5`, values: [['deploy_failures', failValue]] });
  for (let i = 0; i < data.length; i += 400) await client.updateValues(sheetId, data.slice(i, i + 400));
  await releaseLock(client, sheetId, snap.runId);
  logger.info('finalize.done', { cells: data.length, published, errors, pendingDeploy, deployed, failedRun });
  return 0;
}

// --------------------------------------------------------------------------------------------- misc
async function setup() {
  const sheetId = required('CATALOG_SHEET_ID');
  const sa = required('CATALOG_SA_EMAIL');
  const client = await google();
  const labels = loadLabels(root);
  const rows = args.prepopulate ? catalogToRows(readCatalog(root), labels, { siteUrl }) : null;
  const res = await setupSheet(client, sheetId, { labels, serviceAccount: sa, prepopulateRows: rows, log: (e, f) => logger.info(e, f) });
  logger.info('setup.done', res);
  return 0;
}

// Worker tags are object IDs, not Git refs or arbitrary revision expressions.
function resolveLiveCommit(tag, head, git) {
  const match = typeof tag === 'string' && /^(?:git-)?([0-9a-fA-F]{7,40})$/.exec(tag);
  if (!match) return null;
  // --disambiguate only lists objects. Require exactly one match, even if a ref
  // named after the short SHA exists or multiple objects share the prefix.
  const sha = git('rev-parse', `--disambiguate=${match[1].toLowerCase()}`);
  if (!/^[0-9a-f]{40}$/.test(sha) || git('cat-file', '-t', sha) !== 'commit') return null;
  try {
    git('merge-base', '--is-ancestor', sha, head);
    return sha;
  } catch (error) {
    if (error.status === 1) return null;
    throw error;
  }
}

async function deployGuard() {
  const { liveVersion } = await import('./lib/cloudflare.mjs');
  const live = await liveVersion({ accountId: required('CLOUDFLARE_ACCOUNT_ID'), token: required('CLOUDFLARE_API_TOKEN'), script: args.worker });
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8', cwd: root }).trim();
  const head = git('rev-parse', 'HEAD');
  const liveSha = resolveLiveCommit(live.tag, head, git);
  const CATALOG = [/^src\/data\/catalog\//, /^public\/images\/catalog\//, /^data\/catalog-sync\//];
  // cloudflare/catalog-cron is the separate cron-trigger Worker; it is not part of the site build.
  const NON_SITE = [/^docs\//, /\.md$/, /^tests\//, /^e2e\//, /^\.github\//, /^scripts\//, /^AL-NASR-.*\.html$/, /^\.claude\//, /^data\/catalog-sync\//, /^cloudflare\/catalog-cron\//];
  let files = null;
  if (liveSha) files = git('diff', '--name-only', liveSha, head).split('\n').filter(Boolean);
  const catalogFiles = files ? files.filter((f) => CATALOG.some((r) => r.test(f))) : null;
  const codeFiles = files ? files.filter((f) => !CATALOG.some((r) => r.test(f)) && !NON_SITE.some((r) => r.test(f))) : null;
  const needsDeploy = !liveSha || catalogFiles.length > 0 || codeFiles.length > 0;
  const info = { worker: args.worker, liveVersion: live.versionId, liveTag: live.tag, liveSha, head, catalogFiles: catalogFiles?.length ?? null, codeFiles: codeFiles ?? null, needsDeploy };
  logger.info('deploy_guard', info);
  output('needs_deploy', String(needsDeploy));
  output('live_version', live.versionId);
  output('live_tag', live.tag ?? '');
  const codeChanges = !liveSha || codeFiles.length > 0;
  output('code_changes', String(codeChanges));
  if (args.target === 'production' && codeChanges && args.mode !== 'release') {
    const why = liveSha ? `main has site code changes that are not live yet: ${codeFiles.slice(0, 15).join(', ')}` : `the live version's tag (${live.tag ?? 'none'}) is not a commit on this branch`;
    summary(`⛔ Deploy guard: ${why}. A catalog sync never ships unreleased code — run the workflow with mode=release after reviewing main.`);
    logger.error('deploy_guard.blocked', { why });
    output('allowed', 'false');
    return 3;
  }
  output('allowed', 'true');
  return 0;
}

async function main() {
  switch (cmd) {
    case 'plan': return plan();
    case 'apply': return apply();
    case 'finalize': return finalize();
    case 'validate': { const v = validateCatalog(root, readCatalog(root)); for (const e of v.errors) logger.error('validate.error', { error: e }); for (const w of v.warnings) logger.warn('validate.warning', { warning: w }); logger.info('validate.done', { ok: v.ok, ...v.counts }); return v.ok ? 0 : 1; }
    case 'setup-sheet': return setup();
    case 'release-lock': {
      // Default: release only this run's own lock (after a crash). --force clears any holder (manual recovery).
      const c = await google();
      if (args.force) await c.updateValues(required('CATALOG_SHEET_ID'), [{ range: `${q(SHEET.system)}!A1:B2`, values: [['lock_holder', ''], ['lock_expires', '']] }]);
      else logger.info('lock.release', { released: await releaseLock(c, required('CATALOG_SHEET_ID'), runId) });
      return 0;
    }
    case 'deploy-guard': return deployGuard();
    case 'export-rows': { const rows = catalogToRows(readCatalog(root), loadLabels(root), { siteUrl }); process.stdout.write(JSON.stringify({ header: COLUMNS.map((c) => c.header), rows }, null, 1)); return 0; }
    default:
      console.error('usage: cli.mjs plan|apply|finalize|validate|setup-sheet|release-lock|deploy-guard|export-rows');
      return 2;
  }
}

main().then((code) => { process.exitCode = code; }, (e) => {
  const code = e instanceof SyncError ? e.code : 'internal';
  logger.error('fatal', { code, message: e.message, ...(code === 'internal' ? { stack: e.stack?.split('\n').slice(0, 6).join(' | ') } : {}) });
  output('error_code', code);
  process.exitCode = code === 'locked' ? 4 : code === 'safety' ? 3 : 1;
});
