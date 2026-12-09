/**
 * Pure planning core of the catalog sync (no I/O, no clock, no randomness: same input → same output).
 *
 *   computePlan({ catalog, rows, drive, renditions, labels, options }) → { next, changed, changes, rows, jobs, blocked, ... }
 *
 * Inputs: the current catalog files, the owner's sheet rows, an index of product folders in Drive, and the
 * renditions already produced. Output: the next catalog (only valid, approved changes applied), one result per
 * sheet row (what happened + Arabic messages for the owner), and the image jobs still to render.
 *
 * Policy (see docs/plans/catalog-automation/IMPLEMENTATION.md):
 *  - one invalid row never blocks valid rows; an invalid row leaves its live product exactly as it was;
 *  - nothing is ever deleted: rows missing from the sheet and folders missing from Drive keep the live product;
 *  - only DRAFT → READY_TO_PUBLISH publishes a new product; PUBLISHED rows apply edits automatically;
 *  - more than max(3, 10 %) products leaving the site in one run blocks the whole run (allowBulk overrides).
 */
import { COARSE_UNIT, DISCLAIMER, ILLUSTRATIVE_SUFFIX, codeFromFolderName, idFromCode, normalizeCode, parseBool, parseCategory, parseStatus, parseUnitKind, publicCode } from './sheet-schema.mjs';

export const IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
export const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
export const MIN_IMAGE_SIDE = 500;
const LIMITS = { name: 120, desc: 1500, materials: 300, colors: 200, pieceName: 80, pieces: 30 };

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const naturalCmp = (a, b) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
const arDigits = (s) => String(s).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));

/** Plain text only: strips tags and control characters (React escapes output; this keeps the data clean too). */
export function cleanText(v, { multiline = false } = {}) {
  let s = String(v ?? '').replace(/<[^>]*>/g, '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​﻿]/g, '');
  s = multiline ? s.split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n') : s.replace(/\s+/g, ' ');
  return s.trim();
}

export function withDisclaimer(text, lang, illustrative) {
  if (!illustrative || !text) return text;
  return DISCLAIMER[lang].test(text) ? text : text + ILLUSTRATIVE_SUFFIX[lang];
}

export function stripDisclaimer(text, lang) {
  const sfx = ILLUSTRATIVE_SUFFIX[lang];
  return text.endsWith(sfx) ? text.slice(0, -sfx.length) : text;
}

/**
 * "القطع والمقاسات" cell → pieces. One piece per line:  الاسم بالعربي | English name | الكمية | العرض×العمق×الارتفاع
 * Quantity defaults to 1; dimensions may be left empty ("on request").
 */
export function parsePieces(text) {
  const errors = [];
  const pieces = [];
  const lines = String(text ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length > LIMITS.pieces) errors.push(`عدد القطع أكتر من ${LIMITS.pieces} سطر`);
  for (const [i, line] of lines.slice(0, LIMITS.pieces).entries()) {
    const parts = line.split(/[|｜]/).map((p) => p.trim());
    const n = i + 1;
    if (parts.length < 2 || parts.length > 4) { errors.push(`سطر القطع رقم ${n}: اكتبه كده: الاسم بالعربي | English name | الكمية | العرض×العمق×الارتفاع`); continue; }
    const [ar, en, qtyRaw = '', dimsRaw = ''] = parts;
    if (!ar || !en) { errors.push(`سطر القطع رقم ${n}: اسم القطعة لازم يتكتب بالعربي والإنجليزي`); continue; }
    if (ar.length > LIMITS.pieceName || en.length > LIMITS.pieceName) { errors.push(`سطر القطع رقم ${n}: اسم القطعة طويل جداً`); continue; }
    let qty = 1;
    if (qtyRaw) {
      qty = Number(arDigits(qtyRaw));
      if (!Number.isInteger(qty) || qty < 1 || qty > 999) { errors.push(`سطر القطع رقم ${n}: الكمية لازم تكون رقم صحيح من 1 لـ 999`); continue; }
    }
    let dims = null;
    const d = arDigits(dimsRaw).replace(/\s/g, '');
    if (d && !/^[-—–]$/.test(d)) {
      const nums = d.split(/[×xX*✕]/).map(Number);
      if (nums.length !== 3 || nums.some((x) => !Number.isFinite(x) || x <= 0 || x > 2000)) { errors.push(`سطر القطع رقم ${n}: المقاسات لازم تكون 3 أرقام بالسنتيمتر زي 200×180×110`); continue; }
      dims = nums;
    }
    pieces.push({ name: { en: cleanText(en), ar: cleanText(ar) }, qty, dims });
  }
  return { pieces, errors };
}

export const formatPieces = (pieces) => (pieces ?? []).map((p) => `${p.name.ar} | ${p.name.en} | ${p.qty} | ${p.dims ? p.dims.join('×') : ''}`.replace(/ \| $/, '')).join('\n');

export function slugify(s) {
  const base = String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (base.length <= 60) return base;
  return base.slice(0, 60).replace(/-[^-]*$/, '');
}

/** Groups Drive files under product folders ("BR-20 …"). Nothing outside a code-named folder is a product image. */
export function buildDriveIndex(walk) {
  const byCode = new Map();
  const folderById = new Map(walk.folders.map((f) => [f.id, f]));
  for (const f of walk.folders) {
    const code = codeFromFolderName(f.name);
    if (!code) continue;
    const files = walk.files.filter((x) => x.folderId === f.id);
    const subfolders = walk.folders.filter((x) => x.parentId === f.id).map((x) => x.name);
    const entry = {
      id: f.id, name: f.name, path: [...f.path], subfolders,
      files: files.map((x) => {
        const base = x.name.replace(/\.[^.]+$/, '');
        const loc = /[-_ ](ar|en)$/i.exec(base)?.[1]?.toLowerCase() ?? null;
        return {
          driveFileId: x.id, name: x.name, mimeType: x.mimeType, size: Number(x.size ?? 0),
          sha256: x.sha256Checksum ?? null, md5: x.md5Checksum ?? null,
          modifiedTime: x.modifiedTime ?? null, createdTime: x.createdTime ?? null,
          width: x.imageMediaMetadata?.width ?? null, height: x.imageMediaMetadata?.height ?? null,
          locale: loc, drivePath: f.path.join('/'),
        };
      }).sort((a, b) => naturalCmp(a.name, b.name)),
    };
    if (!byCode.has(code)) byCode.set(code, []);
    byCode.get(code).push(entry);
  }
  return { byCode, folderCount: walk.folders.length, fileCount: walk.files.length, folderById };
}

const renditionKey = (productId, sha) => `${productId}:${sha}`;

export function findRendition(renditions, productId, file, resolvedSha) {
  const sha = file.sha256 ?? resolvedSha?.get(file.driveFileId) ?? null;
  if (sha && renditions[renditionKey(productId, sha)]) return { sha, r: renditions[renditionKey(productId, sha)] };
  if (file.md5) {
    const hit = Object.entries(renditions).find(([k, r]) => k.startsWith(`${productId}:`) && r.md5 === file.md5);
    if (hit) return { sha: hit[0].slice(productId.length + 1), r: hit[1] };
  }
  return { sha, r: null };
}

const ALT = (role, n) => (role === 'cover' ? { en: 'Full view', ar: 'منظر كامل' } : { en: `Detail view ${n}`, ar: `صورة تفصيلية ${n}` });

/**
 * Desired gallery for a product folder. Returns { gallery, pending:[jobs], errors, warnings, quiet }.
 * gallery is null while any image is still pending (plan phase).
 */
export function galleryFromFolder({ folder, product, primaryImage, renditions, resolvedSha, failures, now, quietMinutes }) {
  const errors = [];
  const warnings = [];
  const pending = [];
  const images = [];
  for (const f of folder.files) {
    if (f.name.startsWith('.') || f.name.startsWith('_')) continue;
    if (!IMAGE_MIME.has(f.mimeType)) {
      if (/^image\//.test(f.mimeType)) errors.push(`الصورة "${f.name}" بصيغة مش مدعومة (${f.mimeType}) — ارفعها JPG أو PNG أو WebP`);
      else warnings.push(`الملف "${f.name}" مش صورة واتجاهل`);
      continue;
    }
    if (f.size > MAX_IMAGE_BYTES) { errors.push(`الصورة "${f.name}" حجمها أكبر من 25 ميجا`); continue; }
    if (f.width && f.height && Math.max(f.width, f.height) < MIN_IMAGE_SIDE) { errors.push(`الصورة "${f.name}" صغيرة جداً (${f.width}×${f.height}) — أقل ضلع لازم يكون ${MIN_IMAGE_SIDE} بكسل على الأقل في الطول الأكبر`); continue; }
    const failure = failures?.get(f.driveFileId);
    if (failure) { errors.push(`الصورة "${f.name}": ${failure}`); continue; }
    images.push(f);
  }
  if (folder.subfolders.length) warnings.push(`الفولدرات اللي جوه فولدر المنتج بتتجاهل: ${folder.subfolders.join('، ')}`);

  // Byte-identical uploads (same SHA-256 / MD5) count once.
  const seen = new Map();
  const unique = [];
  for (const f of images) {
    const key = f.sha256 ?? resolvedSha?.get(f.driveFileId) ?? (f.md5 ? `md5:${f.md5}` : `id:${f.driveFileId}`);
    if (seen.has(key)) { warnings.push(`الصورة "${f.name}" نسخة مطابقة من "${seen.get(key)}" واتجاهلت`); continue; }
    seen.set(key, f.name);
    unique.push(f);
  }

  let ordered = unique;
  if (primaryImage) {
    const want = primaryImage.trim().toLowerCase();
    const hit = unique.find((f) => f.name.toLowerCase() === want || f.name.replace(/\.[^.]+$/, '').toLowerCase() === want);
    if (!hit) errors.push(`الصورة الرئيسية "${primaryImage}" مش موجودة في الفولدر`);
    else ordered = [hit, ...unique.filter((f) => f !== hit)];
  }
  if (!ordered.length && !errors.length) errors.push('فولدر المنتج مفيهوش صور');

  const quietMs = (quietMinutes ?? 0) * 60_000;
  const recent = ordered.filter((f) => [f.createdTime, f.modifiedTime].some((t) => t && now - Date.parse(t) < quietMs));

  const gallery = { en: [], ar: [] };
  let complete = true;
  for (const loc of ['en', 'ar']) {
    const list = ordered.filter((f) => !f.locale || f.locale === loc);
    for (const [i, f] of list.entries()) {
      const { sha, r } = findRendition(renditions, product.id, f, resolvedSha);
      if (!r) {
        complete = false;
        if (loc === 'en' || f.locale === 'ar') pending.push({ productId: product.id, code: product.code, driveFileId: f.driveFileId, name: f.name, size: f.size, mimeType: f.mimeType, sha256: sha, md5: f.md5, drivePath: f.drivePath, dir: `images/catalog/${product.categoryId}/${product.slug}`, cover: i === 0 });
        continue;
      }
      const role = i === 0 ? 'cover' : 'detail';
      gallery[loc].push({
        card: r.card, full: r.full, width: r.width, height: r.height, role, alt: ALT(role, i + 1),
        source: { driveFileId: f.driveFileId, locale: loc, drivePath: f.drivePath, originalFilename: f.name, sha256: sha, status: 'valid', origin: 'catalog-sync', originalWidth: r.originalWidth, originalHeight: r.originalHeight },
        ...(f.locale ? { hasEmbeddedText: true } : {}),
      });
    }
    if (!list.length && ordered.length) errors.push(loc === 'en' ? 'مفيش صورة للنسخة الإنجليزي (كل الصور عليها -ar)' : 'مفيش صورة للنسخة العربي (كل الصور عليها -en)');
  }
  const uniquePending = [...new Map(pending.map((j) => [j.driveFileId, j])).values()];
  return { gallery: complete ? gallery : null, pending: uniquePending, errors, warnings, recent: recent.map((f) => f.name), files: ordered };
}

/** Same images in the same order and roles → keep the existing entries (no churn when only Drive ids changed). */
function sameGallery(a, b) {
  const key = (g) => (g ?? []).map((im) => `${im.source?.sha256 ?? ''}|${im.role ?? ''}|${im.card}|${im.full}`).join(',');
  return key(a) === key(b);
}

const RESERVED_FIELDS = ['name', 'description', 'categoryId', 'unitKind', 'unit', 'pieces', 'materials', 'colors', 'sort', 'illustrative', 'status', 'gallery', 'archived', 'previousRoutes'];

function diffFields(before, after) {
  return RESERVED_FIELDS.filter((k) => JSON.stringify(before?.[k]) !== JSON.stringify(after?.[k]));
}

/** Validates the owner content of a row. Returns { content, errors, warnings }. */
export function validateContent(raw, labels, { existing } = {}) {
  const errors = [];
  const warnings = [];
  const categoryId = parseCategory(raw.category, labels);
  if (categoryId === '') errors.push('اختار القسم');
  else if (categoryId === null) errors.push(`القسم "${raw.category}" مش من القائمة`);
  let unitKind = parseUnitKind(raw.unitKind, labels);
  if (unitKind === null) { errors.push(`نوع المنتج "${raw.unitKind}" مش من القائمة`); unitKind = ''; }
  if (!unitKind && categoryId) unitKind = existing?.unitKind && existing.categoryId === categoryId ? existing.unitKind : labels.categories.find((c) => c.id === categoryId)?.unitKind;
  const nameAr = cleanText(raw.nameAr);
  const nameEn = cleanText(raw.nameEn);
  if (!nameAr) errors.push('اكتب اسم المنتج بالعربي');
  if (!nameEn) errors.push('اكتب اسم المنتج بالإنجليزي');
  if (nameAr.length > LIMITS.name || nameEn.length > LIMITS.name) errors.push(`الاسم أطول من ${LIMITS.name} حرف`);
  const descAr = cleanText(raw.descAr, { multiline: true });
  const descEn = cleanText(raw.descEn, { multiline: true });
  if (!descAr) errors.push('اكتب وصف المنتج بالعربي');
  if (!descEn) errors.push('اكتب وصف المنتج بالإنجليزي');
  if (descAr.length > LIMITS.desc || descEn.length > LIMITS.desc) errors.push(`الوصف أطول من ${LIMITS.desc} حرف`);
  const { pieces, errors: pe } = parsePieces(raw.pieces);
  errors.push(...pe);
  const pair = (a, b, label, max) => {
    const ar = cleanText(a), en = cleanText(b);
    if (!ar && !en) return null;
    if (!ar || !en) { errors.push(`اكتب ${label} بالعربي والإنجليزي الاتنين`); return null; }
    if (ar.length > max || en.length > max) { errors.push(`${label} أطول من ${max} حرف`); return null; }
    return { en, ar };
  };
  const materials = pair(raw.materialsAr, raw.materialsEn, 'الخامات', LIMITS.materials);
  const colors = pair(raw.colorsAr, raw.colorsEn, 'الألوان', LIMITS.colors);
  let order = null;
  if (raw.order !== '' && raw.order !== null && raw.order !== undefined) {
    order = Number(arDigits(raw.order));
    if (!Number.isFinite(order) || order < 0 || order > 1_000_000) { errors.push('الترتيب لازم يكون رقم موجب'); order = null; }
  }
  const illustrative = parseBool(raw.illustrative, true);
  if (!illustrative) errors.push('الموقع حالياً بيعرض كل المنتجات كتصميم توضيحي؛ المنتجات بصور حقيقية محتاجة تعديل في الموقع الأول — سيب "تصميم توضيحي" متعلّم أو كلّم المطور');
  return {
    content: { categoryId, unitKind, nameAr, nameEn, descAr, descEn, pieces, materials, colors, order, illustrative, featured: parseBool(raw.featured, false), primaryImage: cleanText(raw.primaryImage) },
    errors, warnings,
  };
}

function uniqueSlug(base, code, categoryId, records) {
  const taken = new Set();
  for (const r of records) {
    if (r.categoryId === categoryId) taken.add(r.slug);
    for (const pr of r.previousRoutes ?? []) if (pr.categoryId === categoryId) taken.add(pr.slug);
  }
  const slug = base || code.toLowerCase();
  return taken.has(slug) ? `${slug}-${code.toLowerCase()}` : slug;
}

function applyContent(rec, c, { isNew }) {
  const before = clone(rec);
  if (!isNew && rec.categoryId !== c.categoryId) {
    const routes = (rec.previousRoutes ?? []).filter((r) => !(r.categoryId === c.categoryId && r.slug === rec.slug));
    if (!routes.some((r) => r.categoryId === rec.categoryId && r.slug === rec.slug)) routes.push({ categoryId: rec.categoryId, slug: rec.slug });
    rec.previousRoutes = routes;
    if (!rec.previousRoutes.length) delete rec.previousRoutes;
  }
  rec.categoryId = c.categoryId;
  if (isNew || before.unitKind !== c.unitKind) rec.unit = COARSE_UNIT[c.unitKind] ?? rec.unit ?? 'set';
  rec.unitKind = c.unitKind;
  rec.name = { en: c.nameEn, ar: c.nameAr };
  rec.description = { en: withDisclaimer(c.descEn, 'en', c.illustrative), ar: withDisclaimer(c.descAr, 'ar', c.illustrative) };
  rec.pieces = c.pieces;
  rec.materials = c.materials;
  if (c.colors) rec.colors = c.colors; else delete rec.colors;
  rec.illustrative = c.illustrative;
  if (c.order !== null) rec.sort = c.order;
  return rec;
}

/**
 * @param {object} input
 * @param {{legacy:object[], expansion:object[], categories:object[]}} input.catalog
 * @param {{rowNumber:number, raw:object}[]} input.rows
 * @param {{byCode:Map<string, object[]>}} input.drive
 * @param {Record<string, object>} input.renditions
 * @param {object} input.labels
 * @param {{ now:number, allowBulk?:boolean, quietMinutes?:number, siteUrl?:string, resolvedSha?:Map, failures?:Map, minSheetCoverage?:number }} input.options
 */
export function computePlan({ catalog, rows, drive, renditions, labels, options }) {
  const now = options.now;
  const today = new Date(now).toISOString().slice(0, 10);
  const stamp = new Date(now).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const next = { legacy: clone(catalog.legacy), expansion: clone(catalog.expansion), categories: clone(catalog.categories) };
  const all = () => [...next.legacy, ...next.expansion];
  const byId = new Map(all().map((p) => [p.id, p]));
  const results = [];
  const jobs = [];
  const changes = [];
  const globalMessages = [];

  // ---- parse + duplicate codes ------------------------------------------------------------------
  const parsed = rows
    .filter((r) => Object.entries(r.raw).some(([k, v]) => !['validation', 'messages', 'lastSync', 'url', 'gallery', 'driveFolder', 'featured', 'illustrative'].includes(k) && String(v ?? '').trim() !== ''))
    .map((r) => {
      const code = normalizeCode(r.raw.code);
      const status = parseStatus(r.raw.status);
      return { rowNumber: r.rowNumber, raw: r.raw, code, id: code ? idFromCode(code) : null, status, errors: [], warnings: [], info: [] };
    });
  const codeCount = new Map();
  for (const r of parsed) if (r.code) codeCount.set(r.code, (codeCount.get(r.code) ?? 0) + 1);
  for (const r of parsed) {
    if (!r.raw.code) r.errors.push('اكتب كود المنتج (زي BR-20)');
    else if (!r.code) r.errors.push(`كود المنتج "${r.raw.code}" مش مظبوط — لازم يكون حرفين وشرطة ورقم زي BR-20`);
    else if (!['BR', 'KB', 'DG', 'CO', 'LR', 'CC', 'DR'].includes(r.code.slice(0, 2))) r.errors.push(`أول حرفين في الكود لازم يكونوا واحد من: BR KB DG CO LR CC DR`);
    else if (codeCount.get(r.code) > 1) r.errors.push(`الكود ${r.code} مكرر في أكتر من صف — كل منتج لازم ياخد كود مختلف`);
    if (r.status === null) r.errors.push(`الحالة "${r.raw.status}" مش من القائمة`);
  }

  // ---- safety: the sheet must still describe the catalog ------------------------------------------
  const knownCodes = all().filter((p) => p.status !== 'merged').map((p) => p.code.replace(/^PV-/, ''));
  const sheetCodes = new Set(parsed.filter((r) => r.code).map((r) => r.code));
  const coverage = knownCodes.length ? knownCodes.filter((c) => sheetCodes.has(c)).length / knownCodes.length : 1;
  if (coverage < (options.minSheetCoverage ?? 0.9)) {
    return { blocked: { reason: 'sheet_coverage', message: `الشيت فيه ${Math.round(coverage * 100)}% بس من منتجات الموقع — المزامنة اتوقفت للأمان (لازم 90% على الأقل). اتأكد إن الصفوف ما اتمسحتش.` }, next: catalog, changed: false, changes: [], rows: [], jobs: [], globalMessages };
  }
  const missing = knownCodes.filter((c) => !sheetCodes.has(c));
  if (missing.length) globalMessages.push(`منتجات موجودة على الموقع ومش في الشيت (فضلت زي ما هي على الموقع): ${missing.join('، ')}`);

  const nextSort = () => Math.max(0, ...all().map((p) => Number(p.sort) || 0)) + 10;
  // Each image belongs to one product (the site never shows the same photo under two designs).
  const shaOwner = new Map();
  for (const p of all()) if (p.status !== 'merged') for (const l of ['en', 'ar']) for (const im of p.gallery?.[l] ?? []) if (im.source?.sha256) shaOwner.set(im.source.sha256, p.id);

  // ---- per row ---------------------------------------------------------------------------------
  for (const r of parsed) {
    const res = { rowNumber: r.rowNumber, code: r.code, id: r.id, ownerStatus: r.status, outcome: 'none', validation: 'ok', messages: [], newStatus: null, folderId: null, gallerySummary: '', productChanged: false };
    results.push(res);
    const fail = (msgs, outcome = 'error') => { res.validation = 'error'; res.outcome = outcome; res.messages.push(...msgs); };
    if (r.errors.length) {
      fail(r.errors);
      if (r.status === 'READY_TO_PUBLISH' || r.status === 'ERROR') res.newStatus = 'ERROR';
      continue;
    }
    const existing = byId.get(r.id);
    if (existing?.status === 'merged') { fail([`الكود ${r.code} محجوز لمنتج اتدمج في ${existing.mergedInto} — استخدم كود تاني`]); if (r.status === 'READY_TO_PUBLISH') res.newStatus = 'ERROR'; continue; }
    const st = r.status || 'DRAFT';
    const folders = drive.byCode.get(r.code) ?? [];
    if (folders.length === 1) res.folderId = folders[0].id;

    // Hide / archive / draft of an existing product: status only.
    if (st === 'UNPUBLISHED' || st === 'ARCHIVED' || (st === 'DRAFT' && existing && (existing.status ?? 'active') === 'active')) {
      if (!existing) { res.outcome = 'none'; res.validation = 'draft'; res.messages.push('المنتج مش منشور على الموقع'); continue; }
      const target = st === 'ARCHIVED' ? 'archived' : 'draft';
      const cur = existing.status ?? 'active';
      if (cur === target) { res.outcome = st === 'ARCHIVED' ? 'archived' : 'unpublished'; res.validation = 'ok'; res.messages.push(st === 'ARCHIVED' ? 'مؤرشف — الرابط بيفتح صفحة "منتج مؤرشف"' : 'مخفي من الموقع'); continue; }
      const before = clone(existing);
      existing.status = target;
      if (target === 'archived') existing.archived = existing.archived ?? { archivedAt: today, reason: 'Archived by the owner in the catalog sheet', equivalentId: null };
      if (target === 'draft') delete existing.archived;
      markSync(existing, before, stamp);
      res.outcome = target === 'archived' ? 'archived' : 'unpublished';
      res.productChanged = true;
      res.messages.push(target === 'archived' ? 'هيتأرشف: الرابط هيفضل شغال ويعرض صفحة "منتج مؤرشف"، وهيختفي من القوائم' : 'هيتخفى من الموقع (ويرجع تاني لو غيرت الحالة لـ READY_TO_PUBLISH)');
      changes.push({ id: existing.id, code: r.code, kind: target === 'archived' ? 'archive' : 'unpublish', fields: ['status'] });
      continue;
    }

    // Validate content (for DRAFT too, so the owner sees problems before publishing).
    const { content, errors, warnings } = validateContent(r.raw, labels, { existing });
    res.messages.push(...warnings);
    const rec = existing ? clone(existing) : null;
    const isNew = !existing;
    let gallery = null;
    let pendingJobs = [];
    let deferred = false;

    if (folders.length > 1) errors.push(`فيه ${folders.length} فولدرات بنفس الكود ${r.code} في Drive: ${folders.map((f) => f.path.join('/')).join(' ، ')} — سيب فولدر واحد بس`);
    else if (folders.length === 1 && content.categoryId) {
      const target = rec ?? { id: r.id, code: publicCode(r.code), categoryId: content.categoryId, slug: uniqueSlug(slugify(content.nameEn), r.code, content.categoryId, all()) };
      const g = galleryFromFolder({ folder: folders[0], product: target, primaryImage: content.primaryImage, renditions, resolvedSha: options.resolvedSha, failures: options.failures, now, quietMinutes: options.quietMinutes });
      errors.push(...g.errors);
      res.messages.push(...g.warnings);
      for (const f of g.files) {
        const sha = f.sha256 ?? options.resolvedSha?.get(f.driveFileId);
        const owner = sha && shaOwner.get(sha);
        if (owner && owner !== r.id) errors.push(`الصورة "${f.name}" مستخدمة بالفعل في منتج تاني (${byId.get(owner)?.code ?? owner}) — كل منتج لازم يكون ليه صوره الخاصة`);
      }
      res.gallerySummary = `${g.files.length} صورة — الرئيسية: ${g.files[0]?.name ?? '—'}`;
      if (!g.errors.length) {
        gallery = g.gallery;
        pendingJobs = g.pending;
        const differs = !gallery || !existing || !sameGallery(gallery.en, existing.gallery.en) || !sameGallery(gallery.ar, existing.gallery.ar);
        if (g.recent.length && differs) deferred = true;
      }
      if (isNew && !rec) res.plannedSlug = target.slug;
    } else if (!folders.length) {
      if (isNew) errors.push(`مفيش فولدر صور في Drive اسمه بيبدأ بالكود ${r.code} (مثال: "${r.code} اسم المنتج")`);
      else res.gallerySummary = `الصور الحالية على الموقع (${existing.gallery.en.length}) — مفيش فولدر بالكود في Drive`;
    }

    if (st === 'DRAFT') {
      res.outcome = 'draft';
      res.validation = errors.length ? 'error' : 'draft';
      res.messages.push(...(errors.length ? errors : ['البيانات سليمة — غيّر الحالة لـ READY_TO_PUBLISH عشان يتنشر']));
      continue;
    }
    // READY_TO_PUBLISH / PUBLISHED / ERROR (auto-retry once the data is fixed)
    if (errors.length) {
      fail(existing && (existing.status ?? 'active') === 'active' ? ['التعديل ما اتنشرش والمنتج فضل زي ما هو على الموقع:', ...errors] : errors);
      if (st !== 'PUBLISHED' || !existing || (existing.status ?? 'active') !== 'active') res.newStatus = 'ERROR';
      continue;
    }
    if (deferred) {
      res.outcome = 'deferred'; res.validation = 'deferred';
      res.messages.push(`⏳ صور اترفعت أو اتعدلت من أقل من ${options.quietMinutes} دقايق — هتتنشر في المزامنة الجاية بعد ما الرفع يخلص`);
      continue;
    }

    const target = rec ?? {
      id: r.id, slug: res.plannedSlug ?? uniqueSlug(slugify(content.nameEn), r.code, content.categoryId, all()), code: publicCode(r.code), categoryId: content.categoryId,
      style: null, unit: COARSE_UNIT[content.unitKind] ?? 'set', sort: content.order ?? nextSort(), illustrative: true, verification: 'concept-render', status: 'active',
      name: { en: '', ar: '' }, description: { en: '', ar: '' }, pieces: [], materials: null, gallery: { en: [], ar: [] }, unitKind: content.unitKind,
    };
    applyContent(target, content, { isNew });
    const wasActive = existing && (existing.status ?? 'active') === 'active';
    if (existing && !wasActive) { target.status = 'active'; delete target.archived; }
    if (gallery) {
      if (!existing || !sameGallery(gallery.en, existing.gallery.en)) target.gallery.en = gallery.en;
      if (!existing || !sameGallery(gallery.ar, existing.gallery.ar)) target.gallery.ar = gallery.ar;
    }
    if (pendingJobs.length) { jobs.push(...pendingJobs); res.pendingImages = pendingJobs.length; }

    const fields = existing ? diffFields(existing, target) : ['created'];
    const changed = isNew || fields.length > 0 || pendingJobs.length > 0;
    if (!changed) {
      res.outcome = wasActive ? 'unchanged' : 'unchanged';
      res.validation = res.messages.length ? 'warning' : 'ok';
      if (st !== 'PUBLISHED') res.newStatus = 'PUBLISHED';
      continue;
    }
    if (!gallery && pendingJobs.length) {
      // Plan phase: images still need rendering; the product is applied in the apply phase.
      res.outcome = isNew ? 'create' : wasActive ? 'update' : 'republish';
      res.productChanged = true;
      res.validation = res.messages.length ? 'warning' : 'ok';
      changes.push({ id: r.id, code: r.code, kind: res.outcome, fields: isNew ? ['created'] : [...new Set([...fields, 'gallery'])], pendingImages: pendingJobs.length });
      continue;
    }
    for (const l of ['en', 'ar']) for (const im of target.gallery[l]) if (im.source?.sha256) shaOwner.set(im.source.sha256, target.id);
    if (isNew) {
      target.sync = { by: 'catalog-sheet', createdAt: stamp, updatedAt: stamp, fields: ['created'] };
      next.expansion.push(target);
      byId.set(target.id, target);
    } else {
      markSync(target, existing, stamp);
      replaceRecord(next, target);
      byId.set(target.id, target);
    }
    res.outcome = isNew ? 'create' : wasActive ? 'update' : 'republish';
    res.productChanged = true;
    res.validation = res.messages.length ? 'warning' : 'ok';
    res.newStatus = 'PUBLISHED';
    changes.push({ id: r.id, code: r.code, kind: res.outcome, fields: isNew ? ['created'] : fields });
  }

  // ---- featured → category cover ------------------------------------------------------------------
  const featured = new Map();
  for (const r of parsed) if (r.id && r.code && !r.errors.length) featured.set(r.id, parseBool(r.raw.featured, false));
  for (const c of next.categories) {
    const actives = all().filter((p) => (p.status ?? 'active') === 'active' && p.categoryId === c.id).sort((a, b) => a.sort - b.sort);
    const flagged = actives.filter((p) => (featured.has(p.id) ? featured.get(p.id) : c.coverProductId === p.id));
    if (flagged.length > 1) for (const p of flagged.slice(1)) results.find((x) => x.id === p.id)?.messages.push(`فيه أكتر من منتج "مميز" في قسم ${c.name.ar} — صورة القسم هتبقى ${flagged[0].code}`);
    const cover = flagged[0]?.id;
    if (cover && c.coverProductId !== cover) { c.coverProductId = cover; changes.push({ id: c.id, kind: 'cover', fields: ['coverProductId'] }); }
    else if (!cover && c.coverProductId) { delete c.coverProductId; changes.push({ id: c.id, kind: 'cover', fields: ['coverProductId'] }); }
  }

  // ---- safety: bulk removal --------------------------------------------------------------------
  const activeBefore = [...catalog.legacy, ...catalog.expansion].filter((p) => (p.status ?? 'active') === 'active');
  const activeAfter = new Set(all().filter((p) => (p.status ?? 'active') === 'active').map((p) => p.id));
  const removed = activeBefore.filter((p) => !activeAfter.has(p.id)).map((p) => p.id);
  const limit = Math.max(3, Math.ceil(activeBefore.length * 0.1));
  if (removed.length > limit && !options.allowBulk) {
    for (const res of results) if (removed.includes(res.id)) { res.validation = 'error'; res.outcome = 'blocked'; res.productChanged = false; res.messages.push(`⛔ المزامنة اتوقفت: ${removed.length} منتج كانوا هيتشالوا من الموقع مرة واحدة (الحد ${limit}). لو ده مقصود، المطور يشغّل المزامنة بخيار allow_bulk_changes.`); }
    return { blocked: { reason: 'bulk_removal', message: `${removed.length} منتج كانوا هيختفوا من الموقع في مزامنة واحدة (الحد ${limit}) — ما اتنشرش أي تغيير`, removed }, next: catalog, changed: false, changes: [], rows: results, jobs: [], globalMessages };
  }

  const changed = changes.length > 0 || jobs.length > 0;
  return { blocked: null, next, changed, changes, rows: results, jobs, removed, globalMessages, stats: { active: activeAfter.size, removed: removed.length } };
}

function markSync(rec, before, stamp) {
  const fields = diffFields(before, rec);
  if (!fields.length) return;
  const prev = rec.sync ?? before.sync;
  rec.sync = { by: 'catalog-sheet', ...(prev?.createdAt ? { createdAt: prev.createdAt } : {}), updatedAt: stamp, fields: [...new Set([...(prev?.fields ?? []), ...fields])].sort() };
}

function replaceRecord(next, rec) {
  for (const list of [next.legacy, next.expansion]) {
    const i = list.findIndex((p) => p.id === rec.id);
    if (i >= 0) { list[i] = rec; return; }
  }
  throw new Error(`record ${rec.id} not found`);
}
