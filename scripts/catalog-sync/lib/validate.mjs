/**
 * Catalog validation gate. Runs on the generated catalog before anything is built or deployed; any error stops
 * the run and the live site stays on its previous version.
 */
import fs from 'node:fs';
import path from 'node:path';
import { readJson } from './catalog-io.mjs';

export const MAX_STATIC_ASSETS = 18_000; // Workers Free: 20,000 files per version; keep 10 % headroom.

export function validateCatalog(root, catalog, { baseline = readJson(root, 'data/catalog-sync/url-baseline.json', null), checkFiles = true } = {}) {
  const errors = [];
  const warnings = [];
  const all = [...catalog.legacy, ...catalog.expansion];
  const cats = new Map(catalog.categories.map((c) => [c.id, c]));
  const isActive = (p) => (p.status ?? 'active') === 'active';
  const dupes = (key) => {
    const seen = new Map();
    for (const p of all) { const k = key(p); if (seen.has(k)) errors.push(`duplicate ${k} (${seen.get(k)}, ${p.id})`); else seen.set(k, p.id); }
  };
  dupes((p) => `id:${p.id}`);
  dupes((p) => `code:${p.code}`);
  dupes((p) => `route:${p.categoryId}/${p.slug}`);

  for (const p of all) {
    if (!cats.has(p.categoryId)) errors.push(`${p.id}: unknown category ${p.categoryId}`);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(p.slug)) errors.push(`${p.id}: invalid slug "${p.slug}"`);
    if (!p.name?.en || !p.name?.ar) errors.push(`${p.id}: missing name`);
    if (typeof p.sort !== 'number' || !Number.isFinite(p.sort)) errors.push(`${p.id}: sort must be a number`);
    if (p.status === 'merged') { if (!all.some((x) => x.id === p.mergedInto && x.status !== 'merged')) errors.push(`${p.id}: merged into missing ${p.mergedInto}`); continue; }
    if (!['active', 'draft', 'archived'].includes(p.status ?? 'active')) errors.push(`${p.id}: unknown status ${p.status}`);
    if (isActive(p) || p.status === 'archived') {
      const en = p.gallery?.en ?? [], ar = p.gallery?.ar ?? [];
      if (!en.length && !ar.length) errors.push(`${p.id}: no images`);
      for (const im of [...en, ...ar]) {
        for (const f of [im.card, im.full]) {
          if (!/^\/(images|assets)\/[^\s?#]+\.(webp|jpg|jpeg|png|avif)$/.test(f ?? '') || f.includes('..')) errors.push(`${p.id}: bad image path ${f}`);
          else if (checkFiles && !fs.existsSync(path.join(root, 'public', f))) errors.push(`${p.id}: missing file public${f}`);
        }
        if (!(im.width > 0 && im.height > 0)) errors.push(`${p.id}: image without dimensions ${im.full}`);
        if (im.source?.origin === 'catalog-sync' && im.source.originalWidth && im.width > im.source.originalWidth) errors.push(`${p.id}: upscaled image ${im.full}`);
      }
    }
  }
  for (const c of catalog.categories) {
    if (!c.coverProductId) continue;
    const p = all.find((x) => x.id === c.coverProductId);
    if (!p || !isActive(p) || p.categoryId !== c.id) errors.push(`category ${c.id}: cover ${c.coverProductId} is not an active product of the category`);
  }

  // Redirects (mirror of next.config.ts catalogRedirects): no source may be a live route; destinations must be live.
  const live = new Set(all.filter((p) => p.status !== 'draft' && p.status !== 'merged').map((p) => `${p.categoryId}/${p.slug}`));
  const redirects = new Map();
  for (const p of all) {
    if (p.status === 'merged' && p.mergedInto) { const to = all.find((x) => x.id === p.mergedInto); if (to) redirects.set(`${p.categoryId}/${p.slug}`, `${to.categoryId}/${to.slug}`); }
    for (const r of p.previousRoutes ?? []) redirects.set(`${r.categoryId}/${r.slug}`, `${p.categoryId}/${p.slug}`);
  }
  for (const [from, to] of redirects) {
    if (live.has(from)) errors.push(`redirect source ${from} is also a live route`);
    if (!live.has(to) && !all.some((p) => p.status === 'draft' && `${p.categoryId}/${p.slug}` === to)) errors.push(`redirect ${from} → ${to} points to a missing route`);
  }

  // Launch-time URLs keep resolving unless the owner hid the product (status draft set through the sheet).
  if (baseline) {
    const slugToCat = new Map(catalog.categories.map((c) => [c.slug, c.id]));
    for (const u of baseline.urls) {
      const m = /^\/(en|ar)\/collections\/([^/]+)\/([^/]+)$/.exec(u.path);
      if (!m) continue;
      const route = `${slugToCat.get(m[2]) ?? m[2]}/${m[3]}`;
      if (live.has(route) || redirects.has(route)) continue;
      const p = all.find((x) => x.id === u.id);
      if (!p) errors.push(`launch URL ${u.path}: product ${u.id} no longer exists (records are never deleted)`);
      else if (p.status === 'draft' && p.sync?.fields?.includes('status')) warnings.push(`launch URL ${u.path} answers 404 because the owner hid ${u.id} in the sheet`);
      else errors.push(`launch URL ${u.path} (${u.id}) no longer resolves`);
    }
  }

  if (checkFiles && fs.existsSync(path.join(root, '.open-next/assets'))) {
    const n = fs.readdirSync(path.join(root, '.open-next/assets'), { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).length;
    if (n > MAX_STATIC_ASSETS) errors.push(`${n} static asset files exceed the safety limit ${MAX_STATIC_ASSETS} (Workers Free allows 20,000 per version)`);
  }
  return { ok: errors.length === 0, errors, warnings, counts: { records: all.length, active: all.filter(isActive).length, archived: all.filter((p) => p.status === 'archived').length, hidden: all.filter((p) => p.status === 'draft').length } };
}
