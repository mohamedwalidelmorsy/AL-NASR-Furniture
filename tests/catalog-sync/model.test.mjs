// @vitest-environment node
/** Catalog sheet sync — planner (lifecycle, validation, safety gates, idempotency). Pure: no network, no disk writes. */
import { describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import path from 'node:path';
import { readCatalog, readManifest, serializeCatalog } from '../../scripts/catalog-sync/lib/catalog-io.mjs';
import { STATUS, loadLabels, normalizeCode, codeFromFolderName, rowToObject, parseStatus } from '../../scripts/catalog-sync/lib/sheet-schema.mjs';
import { catalogToRows } from '../../scripts/catalog-sync/lib/export-rows.mjs';
import { buildDriveIndex, computePlan, parsePieces, slugify, withDisclaimer, stripDisclaimer } from '../../scripts/catalog-sync/lib/model.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const NOW = Date.parse('2026-12-09T12:00:00Z');
const OLD = '2026-12-01T10:00:00Z';
const labels = loadLabels(root);
const fresh = () => readCatalog(root);
const baseRows = (catalog) => catalogToRows(catalog, labels).map((cells, i) => ({ rowNumber: i + 2, raw: rowToObject(cells) }));
const emptyDrive = { byCode: new Map() };
const cat = (id) => labels.categories.find((c) => c.id === id).ar;
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

function plan({ catalog = fresh(), rows, drive = emptyDrive, renditions = readManifest(root).renditions, options = {} } = {}) {
  return computePlan({ catalog, rows: rows ?? baseRows(catalog), drive, renditions, labels, options: { now: NOW, quietMinutes: 10, ...options } });
}
const row = (rows, code) => rows.find((r) => r.raw.code === code);

/** A product folder "BR-90 …" with n images, plus renditions for them (as if already rendered). */
function folder(code, n = 2, { productId = `pv-${code.toLowerCase()}`, rendered = true, created = OLD, extraFiles = [], name } = {}) {
  const files = Array.from({ length: n }, (_, i) => ({ id: `f-${code}-${i}`, name: `0${i + 1}.jpg`, mimeType: 'image/jpeg', size: '200000', sha256Checksum: sha(`${code}/${i}`), md5Checksum: `md5-${code}-${i}`, createdTime: created, modifiedTime: created, imageMediaMetadata: { width: 1600, height: 1200 }, folderId: `d-${code}` }));
  const walk = { folders: [{ id: 'root-cat', name: 'Bedrooms', path: ['Bedrooms'], parentId: 'root' }, { id: `d-${code}`, name: name ?? `${code} test design`, path: ['Bedrooms', name ?? `${code} test design`], parentId: 'root-cat' }], files: [...files, ...extraFiles] };
  const renditions = {};
  if (rendered) for (const f of files) renditions[`${productId}:${f.sha256Checksum}`] = { card: `/images/catalog/x/${f.id}-640.webp`, full: `/images/catalog/x/${f.id}-1400.webp`, width: 1400, height: 1050, originalWidth: 1600, originalHeight: 1200 };
  return { walk, renditions, files };
}
const merge = (...walks) => ({ folders: walks.flatMap((w) => w.folders), files: walks.flatMap((w) => w.files) });

function newRow(code, over = {}) {
  return {
    rowNumber: 500,
    raw: {
      ...rowToObject([]), code, category: cat('bedrooms'), unitKind: '', status: STATUS.READY_TO_PUBLISH,
      nameAr: 'غرفة نوم تجريبية', nameEn: 'Test Walnut Bedroom', descAr: 'وصف عربي', descEn: 'English description',
      pieces: 'سرير | Bed | 1 | 200×180×110\nكومود | Nightstand | 2 |', materialsAr: 'خشب زان', materialsEn: 'Beech wood', illustrative: true, featured: false, order: '', ...over,
    },
  };
}

describe('round trip: the live catalog exported to the sheet reads back unchanged', () => {
  it('one row per non-merged product (79 at launch), zero changes, byte-identical catalog files', () => {
    const catalog = fresh();
    const rows = baseRows(catalog);
    expect(rows).toHaveLength([...catalog.legacy, ...catalog.expansion].filter((p) => p.status !== 'merged').length);
    expect(rows.length).toBeGreaterThanOrEqual(79);
    const p = plan({ catalog, rows });
    expect(p.blocked).toBeNull();
    expect(p.changes).toEqual([]);
    expect(p.jobs).toEqual([]);
    expect(serializeCatalog(p.next)).toEqual(serializeCatalog(catalog));
    expect(p.rows.filter((r) => r.validation === 'error')).toEqual([]);
  });
  it('the quotation disclaimer is stripped on export and re-appended on import (no doubling)', () => {
    const t = 'A bedroom.';
    expect(stripDisclaimer(withDisclaimer(t, 'en', true), 'en')).toBe(t);
    expect(withDisclaimer(withDisclaimer(t, 'ar', true), 'ar', true)).toBe(withDisclaimer(t, 'ar', true));
  });
});

describe('lifecycle', () => {
  it('DRAFT is validated but never published', () => {
    const f = folder('BR-90');
    const rows = [...baseRows(fresh()), newRow('BR-90', { status: STATUS.DRAFT })];
    const p = plan({ rows, drive: buildDriveIndex(f.walk), renditions: { ...readManifest(root).renditions, ...f.renditions } });
    const r = p.rows.find((x) => x.code === 'BR-90');
    expect(r.outcome).toBe('draft');
    expect(r.validation).toBe('draft');
    expect(p.changes).toEqual([]);
    expect([...p.next.legacy, ...p.next.expansion].some((x) => x.id === 'pv-br-90')).toBe(false);
  });

  it('READY_TO_PUBLISH with rendered images creates an active product with provenance, slug, sort and disclaimer', () => {
    const f = folder('BR-90', 3);
    const rows = [...baseRows(fresh()), newRow('BR-90')];
    const p = plan({ rows, drive: buildDriveIndex(f.walk), renditions: { ...readManifest(root).renditions, ...f.renditions } });
    const rec = p.next.expansion.find((x) => x.id === 'pv-br-90');
    expect(rec).toMatchObject({ code: 'PV-BR-90', slug: 'test-walnut-bedroom', categoryId: 'bedrooms', unitKind: 'bedroom-set', unit: 'set', status: 'active', illustrative: true });
    expect(rec.sync).toMatchObject({ by: 'catalog-sheet', fields: ['created'] });
    expect(rec.description.en).toMatch(/confirmed during quotation/);
    expect(rec.pieces).toEqual([{ name: { en: 'Bed', ar: 'سرير' }, qty: 1, dims: [200, 180, 110] }, { name: { en: 'Nightstand', ar: 'كومود' }, qty: 2, dims: null }]);
    expect(rec.gallery.en.map((g) => g.role)).toEqual(['cover', 'detail', 'detail']);
    expect(rec.gallery.en[0].source).toMatchObject({ originalFilename: '01.jpg', origin: 'catalog-sync', status: 'valid' });
    expect(rec.sort).toBeGreaterThan(Math.max(...[...fresh().legacy, ...fresh().expansion].map((x) => x.sort)));
    expect(p.rows.find((x) => x.code === 'BR-90')).toMatchObject({ outcome: 'create', newStatus: 'PUBLISHED' });
  });

  it('images not rendered yet → image jobs, product applied only after rendering (apply phase)', () => {
    const f = folder('BR-90', 2, { rendered: false });
    const rows = [...baseRows(fresh()), newRow('BR-90')];
    const p = plan({ rows, drive: buildDriveIndex(f.walk) });
    expect(p.jobs.map((j) => j.driveFileId)).toEqual(['f-BR-90-0', 'f-BR-90-1']);
    expect(p.jobs[0].dir).toBe('images/catalog/bedrooms/test-walnut-bedroom');
    expect(p.next.expansion.some((x) => x.id === 'pv-br-90')).toBe(false);
    expect(p.changed).toBe(true);
  });

  it('a new product without a Drive folder is an ERROR and nothing is published', () => {
    const rows = [...baseRows(fresh()), newRow('BR-90')];
    const p = plan({ rows });
    const r = p.rows.find((x) => x.code === 'BR-90');
    expect(r).toMatchObject({ validation: 'error', newStatus: 'ERROR' });
    expect(r.messages.join()).toMatch(/فولدر/);
    expect(p.changes).toEqual([]);
  });

  it('editing a PUBLISHED product applies the change and records which fields changed', () => {
    const catalog = fresh();
    const rows = baseRows(catalog);
    row(rows, 'BR-01').raw.nameEn = 'Soft Arc Bedroom Set — Walnut';
    row(rows, 'BR-01').raw.colorsAr = 'جوزي، أبيض';
    row(rows, 'BR-01').raw.colorsEn = 'Walnut, white';
    const p = plan({ catalog, rows });
    const rec = p.next.legacy.find((x) => x.id === 'pv-br-01');
    expect(rec.name.en).toBe('Soft Arc Bedroom Set — Walnut');
    expect(rec.colors).toEqual({ en: 'Walnut, white', ar: 'جوزي، أبيض' });
    expect(rec.slug).toBe('soft-arc-bedroom-set'); // URL never changes on rename
    expect(rec.sync.fields).toEqual(['colors', 'name']);
    expect(p.changes).toEqual([{ id: 'pv-br-01', code: 'BR-01', kind: 'update', fields: ['name', 'colors'] }]);
  });

  it('an invalid edit to a PUBLISHED product keeps the live version and explains why', () => {
    const catalog = fresh();
    const rows = baseRows(catalog);
    row(rows, 'BR-01').raw.nameEn = '';
    row(rows, 'BR-01').raw.pieces = 'سرير | Bed | 1 | 200×abc';
    const p = plan({ catalog, rows });
    expect(serializeCatalog(p.next)).toEqual(serializeCatalog(catalog));
    const r = p.rows.find((x) => x.code === 'BR-01');
    expect(r.validation).toBe('error');
    expect(r.newStatus).toBeNull(); // stays PUBLISHED: the live product is untouched
    expect(r.messages[0]).toMatch(/فضل زي ما هو/);
    expect(r.messages.join('\n')).toMatch(/بالإنجليزي/);
    expect(r.messages.join('\n')).toMatch(/المقاسات/);
  });

  it('UNPUBLISHED hides (404), ARCHIVED keeps the URL with the archived page, READY brings it back', () => {
    const catalog = fresh();
    const rows = baseRows(catalog);
    row(rows, 'BR-01').raw.status = STATUS.UNPUBLISHED;
    row(rows, 'BR-02').raw.status = STATUS.ARCHIVED;
    const p = plan({ catalog, rows });
    const all = [...p.next.legacy, ...p.next.expansion];
    expect(all.find((x) => x.id === 'pv-br-01').status).toBe('draft');
    expect(all.find((x) => x.id === 'pv-br-02')).toMatchObject({ status: 'archived', archived: { reason: 'Archived by the owner in the catalog sheet', equivalentId: null } });
    expect(all.find((x) => x.id === 'pv-br-02').sync.fields).toContain('status');

    const back = baseRows(p.next);
    expect(row(back, 'BR-01').raw.status).toBe(STATUS.UNPUBLISHED);
    row(back, 'BR-01').raw.status = STATUS.READY_TO_PUBLISH;
    row(back, 'BR-02').raw.status = STATUS.READY_TO_PUBLISH;
    const p2 = plan({ catalog: p.next, rows: back });
    const all2 = [...p2.next.legacy, ...p2.next.expansion];
    expect(all2.find((x) => x.id === 'pv-br-01').status).toBe('active');
    expect(all2.find((x) => x.id === 'pv-br-02').status).toBe('active');
    expect(all2.find((x) => x.id === 'pv-br-02').archived).toBeUndefined();
    expect(p2.rows.find((x) => x.code === 'BR-01').outcome).toBe('republish');
  });

  it('a category change keeps the old URL as a 308 redirect; moving back removes it again', () => {
    const catalog = fresh();
    const rows = baseRows(catalog);
    row(rows, 'BR-03').raw.category = cat('kids-bedrooms');
    const p = plan({ catalog, rows });
    const rec = p.next.legacy.find((x) => x.id === 'pv-br-03');
    expect(rec.categoryId).toBe('kids-bedrooms');
    expect(rec.previousRoutes).toContainEqual({ categoryId: 'bedrooms', slug: rec.slug });
    const back = baseRows(p.next);
    row(back, 'BR-03').raw.category = cat('bedrooms');
    const p2 = plan({ catalog: p.next, rows: back });
    const rec2 = p2.next.legacy.find((x) => x.id === 'pv-br-03');
    expect(rec2.categoryId).toBe('bedrooms');
    expect(rec2.previousRoutes ?? []).not.toContainEqual({ categoryId: 'bedrooms', slug: rec2.slug });
  });

  it('"featured" sets the category cover (active products only, first one wins)', () => {
    const catalog = fresh();
    const rows = baseRows(catalog);
    for (const r of rows) if (r.raw.category === cat('bedrooms')) r.raw.featured = false;
    row(rows, 'BR-05').raw.featured = true;
    const p = plan({ catalog, rows });
    expect(p.next.categories.find((c) => c.id === 'bedrooms').coverProductId).toBe('pv-br-05');
  });

  it('"تصميم توضيحي" unticked is rejected (the site shows every product as an illustrative design)', () => {
    const catalog = fresh();
    const rows = baseRows(catalog);
    row(rows, 'BR-01').raw.illustrative = false;
    const p = plan({ catalog, rows });
    expect(p.rows.find((x) => x.code === 'BR-01').validation).toBe('error');
    expect(p.changes).toEqual([]);
  });
});

describe('validation and safety gates', () => {
  it('blocks the whole run when the sheet lost most rows (accidental delete / wrong tab)', () => {
    const catalog = fresh();
    const p = plan({ catalog, rows: baseRows(catalog).slice(0, 30) });
    expect(p.blocked.reason).toBe('sheet_coverage');
    expect(p.changed).toBe(false);
  });

  it('missing rows (above the coverage threshold) never delete products', () => {
    const catalog = fresh();
    const rows = baseRows(catalog).filter((r) => r.raw.code !== 'BR-01');
    const p = plan({ catalog, rows });
    expect(p.blocked).toBeNull();
    expect(serializeCatalog(p.next)).toEqual(serializeCatalog(catalog));
    expect(p.globalMessages.join()).toMatch(/BR-01/);
  });

  it('blocks a run that would take more than max(3, 10 %) products off the site; allow_bulk overrides', () => {
    const catalog = fresh();
    const rows = baseRows(catalog);
    let n = 0;
    for (const r of rows) if (r.raw.status === STATUS.PUBLISHED && n < 9) { r.raw.status = STATUS.UNPUBLISHED; n++; }
    const p = plan({ catalog, rows });
    expect(p.blocked.reason).toBe('bulk_removal');
    expect(p.blocked.removed).toHaveLength(9);
    expect(serializeCatalog(p.next)).toEqual(serializeCatalog(catalog));
    const ok = plan({ catalog, rows, options: { allowBulk: true } });
    expect(ok.blocked).toBeNull();
    expect(ok.stats.removed).toBe(9);
  });

  it('duplicate codes, invalid codes and unknown statuses are row errors that do not block other rows', () => {
    const catalog = fresh();
    const rows = [...baseRows(catalog), newRow('BR-01'), newRow('ZZ-01'), newRow('hello'), newRow('BR-91', { status: 'منشورر' })];
    row(rows, 'BR-02').raw.nameEn = 'Curve Bedroom Set II';
    const p = plan({ catalog, rows });
    const msgs = (code) => p.rows.filter((r) => r.code === code || r.code === normalizeCode(code)).flatMap((r) => r.messages).join('\n');
    expect(p.rows.filter((r) => r.code === 'BR-01').every((r) => r.validation === 'error')).toBe(true);
    expect(msgs('BR-01')).toMatch(/مكرر/);
    expect(p.rows.find((r) => r.code === 'ZZ-01').messages.join()).toMatch(/أول حرفين/);
    expect(p.rows.find((r) => r.code === null).messages.join()).toMatch(/مش مظبوط/);
    expect(p.rows.find((r) => r.code === 'BR-91').messages.join()).toMatch(/الحالة/);
    // the valid edit elsewhere still goes through
    expect(p.next.legacy.find((x) => x.id === 'pv-br-02').name.en).toBe('Curve Bedroom Set II');
    // the duplicated live product is left exactly as it was
    expect(p.next.legacy.find((x) => x.id === 'pv-br-01')).toEqual(catalog.legacy.find((x) => x.id === 'pv-br-01'));
  });

  it('two Drive folders with the same code are an error (never guesses which one)', () => {
    const a = folder('BR-90', 1);
    const b = folder('BR-90', 1, { name: 'BR-90 copy' });
    b.walk.folders[1].id = 'd-other'; b.walk.files[0].folderId = 'd-other'; b.walk.files[0].id = 'f-other';
    const rows = [...baseRows(fresh()), newRow('BR-90')];
    const p = plan({ rows, drive: buildDriveIndex(merge(a.walk, b.walk)), renditions: a.renditions });
    expect(p.rows.find((r) => r.code === 'BR-90').messages.join()).toMatch(/فولدرات بنفس الكود/);
    expect(p.changes).toEqual([]);
  });

  it('images uploaded in the last 10 minutes wait for the next run (no half-uploaded galleries)', () => {
    const f = folder('BR-90', 2, { created: new Date(NOW - 3 * 60_000).toISOString() });
    const rows = [...baseRows(fresh()), newRow('BR-90')];
    const p = plan({ rows, drive: buildDriveIndex(f.walk), renditions: { ...readManifest(root).renditions, ...f.renditions } });
    expect(p.rows.find((r) => r.code === 'BR-90')).toMatchObject({ outcome: 'deferred', validation: 'deferred' });
    expect(p.changes).toEqual([]);
  });

  it('rejects unsupported, oversized, tiny and previously-corrupt images with owner-readable messages', () => {
    const f = folder('BR-90', 1);
    const extra = [
      { id: 'x1', name: 'photo.heic', mimeType: 'image/heic', size: '1000', folderId: 'd-BR-90' },
      { id: 'x2', name: 'big.jpg', mimeType: 'image/jpeg', size: String(30 * 1024 * 1024), folderId: 'd-BR-90' },
      { id: 'x3', name: 'tiny.jpg', mimeType: 'image/jpeg', size: '900', imageMediaMetadata: { width: 300, height: 200 }, folderId: 'd-BR-90' },
      { id: 'x4', name: 'notes.pdf', mimeType: 'application/pdf', size: '900', folderId: 'd-BR-90' },
    ];
    f.walk.files.push(...extra);
    const rows = [...baseRows(fresh()), newRow('BR-90')];
    const p = plan({ rows, drive: buildDriveIndex(f.walk), renditions: f.renditions, options: { failures: new Map([['f-BR-90-0', 'الصورة بايظة']]) } });
    const m = p.rows.find((r) => r.code === 'BR-90').messages.join('\n');
    expect(m).toMatch(/photo\.heic/);
    expect(m).toMatch(/big\.jpg.*25/);
    expect(m).toMatch(/tiny\.jpg.*صغيرة/);
    expect(m).toMatch(/notes\.pdf.*اتجاهل/);
    expect(m).toMatch(/بايظة/);
    expect(p.changes).toEqual([]);
  });

  it('one image cannot be shown under two different products', () => {
    const catalog = fresh();
    const used = catalog.legacy.find((x) => x.gallery.en[0]?.source?.sha256);
    const f = folder('BR-90', 1);
    f.walk.files[0].sha256Checksum = used.gallery.en[0].source.sha256;
    const rows = [...baseRows(catalog), newRow('BR-90')];
    const p = plan({ catalog, rows, drive: buildDriveIndex(f.walk), renditions: { [`pv-br-90:${used.gallery.en[0].source.sha256}`]: { card: '/x-640.webp', full: '/x-1400.webp', width: 1400, height: 900 } } });
    expect(p.rows.find((r) => r.code === 'BR-90').messages.join()).toMatch(/مستخدمة بالفعل/);
  });

  it('byte-identical uploads in one folder count once', () => {
    const f = folder('BR-90', 2);
    f.walk.files[1].sha256Checksum = f.walk.files[0].sha256Checksum;
    const rows = [...baseRows(fresh()), newRow('BR-90')];
    const p = plan({ rows, drive: buildDriveIndex(f.walk), renditions: { ...readManifest(root).renditions, ...f.renditions } });
    expect(p.next.expansion.find((x) => x.id === 'pv-br-90').gallery.en).toHaveLength(1);
    expect(p.rows.find((r) => r.code === 'BR-90').messages.join()).toMatch(/نسخة مطابقة/);
  });

  it('the primary-image column reorders the gallery; Arabic-text images go to the Arabic gallery only', () => {
    const f = folder('BR-90', 3);
    f.walk.files[2].name = '03-ar.jpg';
    const rows = [...baseRows(fresh()), newRow('BR-90', { primaryImage: '02.jpg' })];
    const p = plan({ rows, drive: buildDriveIndex(f.walk), renditions: { ...readManifest(root).renditions, ...f.renditions } });
    const rec = p.next.expansion.find((x) => x.id === 'pv-br-90');
    expect(rec.gallery.en.map((g) => g.source.originalFilename)).toEqual(['02.jpg', '01.jpg']);
    expect(rec.gallery.ar.map((g) => g.source.originalFilename)).toEqual(['02.jpg', '01.jpg', '03-ar.jpg']);
  });
});

describe('idempotency', () => {
  it('planning again on the result of a sync changes nothing', () => {
    const f = folder('BR-90', 2);
    const renditions = { ...readManifest(root).renditions, ...f.renditions };
    const rows = [...baseRows(fresh()), newRow('BR-90')];
    row(rows, 'DG-01').raw.order = 5;
    const first = plan({ rows, drive: buildDriveIndex(f.walk), renditions });
    expect(first.changed).toBe(true);
    const again = plan({ catalog: first.next, rows, drive: buildDriveIndex(f.walk), renditions, options: { now: NOW + 3600_000 } });
    expect(again.changes).toEqual([]);
    expect(serializeCatalog(again.next)).toEqual(serializeCatalog(first.next));
  });

  it('a re-uploaded identical image with a new Drive id does not churn the gallery', () => {
    const f = folder('BR-90', 2);
    const renditions = { ...readManifest(root).renditions, ...f.renditions };
    const rows = [...baseRows(fresh()), newRow('BR-90')];
    const first = plan({ rows, drive: buildDriveIndex(f.walk), renditions });
    for (const file of f.walk.files) file.id = file.id + '-reuploaded';
    const again = plan({ catalog: first.next, rows, drive: buildDriveIndex(f.walk), renditions, options: { now: NOW + 3600_000 } });
    expect(again.changes).toEqual([]);
  });
});

describe('parsers', () => {
  it('codes: owner spellings normalise; folder names are matched by their leading code only', () => {
    expect(normalizeCode('br 7')).toBe('BR-07');
    expect(normalizeCode('BR_20')).toBe('BR-20');
    expect(normalizeCode('dg-١٢')).toBe('DG-12');
    expect(normalizeCode('BR-2020')).toBeNull();
    expect(codeFromFolderName('BR-20 غرفة نوم جوزي')).toBe('BR-20');
    expect(codeFromFolderName('BR20')).toBe('BR-20');
    expect(codeFromFolderName('Bedrooms')).toBeNull();
    expect(codeFromFolderName('XX-20 nope')).toBeNull();
    expect(codeFromFolderName('BR-205')).toBe('BR-205');
  });
  it('statuses: dropdown labels and Arabic aliases', () => {
    expect(parseStatus(STATUS.PUBLISHED)).toBe('PUBLISHED');
    expect(parseStatus('مؤرشف')).toBe('ARCHIVED');
    expect(parseStatus('')).toBe('');
    expect(parseStatus('something')).toBeNull();
  });
  it('pieces: Arabic digits, empty dimensions, and clear errors', () => {
    expect(parsePieces('سرير | Bed | ١ | ٢٠٠×١٨٠×١١٠').pieces[0]).toEqual({ name: { en: 'Bed', ar: 'سرير' }, qty: 1, dims: [200, 180, 110] });
    expect(parsePieces('ترابيزة | Table').pieces[0]).toEqual({ name: { en: 'Table', ar: 'ترابيزة' }, qty: 1, dims: null });
    expect(parsePieces('سرير | Bed | 0').errors[0]).toMatch(/الكمية/);
    expect(parsePieces('سرير').errors[0]).toMatch(/اكتبه كده/);
    expect(parsePieces('سرير | Bed | 1 | 200x180').errors[0]).toMatch(/3 أرقام/);
  });
  it('slugs are lowercase ascii, hyphenated and bounded', () => {
    expect(slugify('Café Walnut & Oak — Bedroom')).toBe('cafe-walnut-and-oak-bedroom');
    expect(slugify('x'.repeat(100)).length).toBeLessThanOrEqual(60);
  });
});
