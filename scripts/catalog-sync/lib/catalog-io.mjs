/**
 * Reads and writes the build-time catalog files. Writes are atomic (temp file + rename) and keep the existing
 * formatting (2-space JSON + trailing newline) so an unchanged catalog produces a byte-identical file.
 */
import fs from 'node:fs';
import path from 'node:path';

export const CATALOG_FILES = {
  legacy: 'src/data/catalog/products.json',
  expansion: 'src/data/catalog/products.expansion.json',
  categories: 'src/data/catalog/categories.json',
};
export const MANIFEST_FILE = 'data/catalog-sync/manifest.json';

export const stableJson = (v) => JSON.stringify(v, null, 2) + '\n';

export function readJson(root, rel, fallback) {
  const p = path.join(root, rel);
  if (!fs.existsSync(p)) {
    if (fallback !== undefined) return fallback;
    throw new Error(`missing ${rel}`);
  }
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

export function writeFileAtomic(abs, content) {
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const tmp = `${abs}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, content);
  fs.renameSync(tmp, abs);
}

export function readCatalog(root) {
  const legacy = readJson(root, CATALOG_FILES.legacy);
  const expansion = readJson(root, CATALOG_FILES.expansion);
  const categories = readJson(root, CATALOG_FILES.categories);
  return { legacy, expansion, categories };
}

export function readManifest(root) {
  return readJson(root, MANIFEST_FILE, { version: 1, renditions: {} });
}

/** Serialised catalog, as it would be written (used for change detection). */
export function serializeCatalog(c) {
  return {
    [CATALOG_FILES.legacy]: stableJson(c.legacy),
    [CATALOG_FILES.expansion]: stableJson(c.expansion),
    [CATALOG_FILES.categories]: stableJson(c.categories),
  };
}

/** Writes only the files whose content changed. Returns the list of written paths. */
export function writeCatalog(root, c, manifest) {
  const out = serializeCatalog(c);
  if (manifest) out[MANIFEST_FILE] = stableJson(manifest);
  const written = [];
  for (const [rel, content] of Object.entries(out)) {
    const abs = path.join(root, rel);
    const prev = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null;
    if (prev === content) continue;
    writeFileAtomic(abs, content);
    written.push(rel);
  }
  return written;
}

export const allRecords = (c) => [...c.legacy, ...c.expansion];
