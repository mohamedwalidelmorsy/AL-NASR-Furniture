#!/usr/bin/env node
/**
 * One-time, idempotent migration that prepares the catalog for sheet management (2026-12):
 *  1. Re-indexes `sort` to 10, 20, 30 … in the current display order (a strictly monotonic re-numbering, so every
 *     listing keeps exactly its order — verified below before anything is written). The owner then sees small
 *     positive "الترتيب" numbers instead of -1000 … 45.
 *  2. Seeds data/catalog-sync/manifest.json with the renditions already published (keyed by product + SHA-256),
 *     so moving an existing product's unchanged images into a code folder re-uses the published files.
 *  3. Records data/catalog-sync/url-baseline.json: every product URL that existed at automation launch. The
 *     validation gate refuses a catalog in which one of them stops resolving without an owner decision.
 *
 *   node scripts/catalog-sync/migrate.mjs [--check]
 */
import path from 'node:path';
import { readCatalog, readJson, stableJson, writeFileAtomic, CATALOG_FILES, MANIFEST_FILE } from './lib/catalog-io.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const check = process.argv.includes('--check');
const cat = readCatalog(root);
const all = [...cat.legacy, ...cat.expansion];

const isActive = (p) => (p.status ?? 'active') === 'active';
const listedIn = (p, c) => p.categoryId === c || (p.alsoIn ?? []).includes(c);
function listings(records) {
  const out = {};
  for (const c of cat.categories) {
    out[`cat:${c.id}`] = records.filter((p) => isActive(p) && listedIn(p, c.id)).sort((a, b) => a.sort - b.sort).map((p) => p.id);
    for (const p of records.filter((x) => isActive(x) && x.categoryId === c.id)) {
      out[`rel:${p.id}`] = records.filter((x) => isActive(x) && x.categoryId === p.categoryId && x.id !== p.id).sort((a, b) => a.sort - b.sort).slice(0, 3).map((x) => x.id);
    }
  }
  return out;
}

// 1. sort re-index -------------------------------------------------------------------------------------
const order = all.map((p, i) => ({ p, i })).sort((a, b) => a.p.sort - b.p.sort || a.i - b.i);
const already = order.every(({ p }, k) => p.sort === (k + 1) * 10);
const before = JSON.stringify(listings(all));
if (!already) {
  const clone = JSON.parse(JSON.stringify(all));
  const byId = new Map(clone.map((p) => [p.id, p]));
  order.forEach(({ p }, k) => { byId.get(p.id).sort = (k + 1) * 10; });
  const after = JSON.stringify(listings(clone));
  if (before !== after) throw new Error('sort re-index would change a listing order — aborting');
  if (!check) order.forEach(({ p }, k) => { p.sort = (k + 1) * 10; });
}

// 2. manifest seed ---------------------------------------------------------------------------------------
const manifest = readJson(root, MANIFEST_FILE, { version: 1, renditions: {} });
let seeded = 0;
for (const p of all) for (const loc of ['en', 'ar']) for (const im of p.gallery[loc] ?? []) {
  const sha = im.source?.sha256;
  if (!sha) continue;
  const key = `${p.id}:${sha}`;
  if (manifest.renditions[key]) continue;
  manifest.renditions[key] = { card: im.card, full: im.full, width: im.width, height: im.height, legacy: true };
  seeded++;
}
manifest.renditions = Object.fromEntries(Object.entries(manifest.renditions).sort(([a], [b]) => (a < b ? -1 : 1)));

// 3. URL baseline ----------------------------------------------------------------------------------------
const catSlug = (id) => cat.categories.find((c) => c.id === id)?.slug ?? id;
const baselinePath = 'data/catalog-sync/url-baseline.json';
const existingBaseline = readJson(root, baselinePath, null);
const baseline = existingBaseline ?? {
  createdAt: new Date().toISOString().slice(0, 10),
  note: 'Product URLs that existed when catalog automation launched. Each must keep resolving (product page, archived page, or 308 redirect) unless the owner hid it in the sheet.',
  urls: all.flatMap((p) => ['en', 'ar'].map((l) => ({ id: p.id, path: `/${l}/collections/${catSlug(p.categoryId)}/${p.slug}`, status: p.status ?? 'active' })))
    .concat(all.flatMap((p) => (p.previousRoutes ?? []).flatMap((r) => ['en', 'ar'].map((l) => ({ id: p.id, path: `/${l}/collections/${catSlug(r.categoryId)}/${r.slug}`, status: 'redirect' }))))),
};

console.log(JSON.stringify({ sortReindexed: !already, listingsUnchanged: true, renditionsSeeded: seeded, baselineUrls: baseline.urls.length, check }));
if (check) process.exit(0);
writeFileAtomic(path.join(root, CATALOG_FILES.legacy), stableJson(cat.legacy));
writeFileAtomic(path.join(root, CATALOG_FILES.expansion), stableJson(cat.expansion));
writeFileAtomic(path.join(root, MANIFEST_FILE), stableJson(manifest));
if (!existingBaseline) writeFileAtomic(path.join(root, baselinePath), stableJson(baseline));
