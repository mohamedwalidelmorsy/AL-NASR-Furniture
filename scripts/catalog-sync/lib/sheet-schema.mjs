/**
 * Layout of the owner-facing catalog workbook and the mapping between sheet cells and catalog fields.
 * Owner columns are white and editable; system columns are grey and protected (written only by the sync).
 * Changing COLUMNS changes the workbook contract: the sync refuses a sheet whose header row does not match.
 */
import fs from 'node:fs';
import path from 'node:path';

export const SHEET = {
  products: 'المنتجات',
  dashboard: 'حالة المزامنة',
  instructions: 'التعليمات',
  system: '_system',
};

export const COLUMNS = [
  { key: 'code', header: 'كود المنتج', owner: true, width: 110 },
  { key: 'category', header: 'القسم', owner: true, width: 150 },
  { key: 'unitKind', header: 'نوع المنتج', owner: true, width: 170 },
  { key: 'status', header: 'الحالة', owner: true, width: 230 },
  { key: 'nameAr', header: 'الاسم بالعربي', owner: true, width: 230 },
  { key: 'nameEn', header: 'الاسم بالإنجليزي', owner: true, width: 230 },
  { key: 'descAr', header: 'الوصف بالعربي', owner: true, width: 340 },
  { key: 'descEn', header: 'الوصف بالإنجليزي', owner: true, width: 340 },
  { key: 'pieces', header: 'القطع والمقاسات (سم)', owner: true, width: 300 },
  { key: 'materialsAr', header: 'الخامات بالعربي', owner: true, width: 200 },
  { key: 'materialsEn', header: 'الخامات بالإنجليزي', owner: true, width: 200 },
  { key: 'colorsAr', header: 'الألوان المتاحة بالعربي', owner: true, width: 190 },
  { key: 'colorsEn', header: 'الألوان المتاحة بالإنجليزي', owner: true, width: 190 },
  { key: 'primaryImage', header: 'الصورة الرئيسية (اسم الملف)', owner: true, width: 210 },
  { key: 'order', header: 'الترتيب', owner: true, width: 80 },
  { key: 'featured', header: 'مميز (صورة القسم)', owner: true, width: 120 },
  { key: 'illustrative', header: 'تصميم توضيحي', owner: true, width: 110 },
  { key: 'driveFolder', header: 'فولدر الصور في Drive', owner: false, width: 170 },
  { key: 'gallery', header: 'صور المعرض', owner: false, width: 280 },
  { key: 'url', header: 'رابط المنتج على الموقع', owner: false, width: 280 },
  { key: 'validation', header: 'حالة التحقق', owner: false, width: 130 },
  { key: 'messages', header: 'رسائل المزامنة', owner: false, width: 380 },
  { key: 'lastSync', header: 'آخر مزامنة', owner: false, width: 160 },
];

export const colIndex = Object.fromEntries(COLUMNS.map((c, i) => [c.key, i]));
export const letter = (i) => {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};
export const colLetter = (key) => letter(colIndex[key]);
export const LAST_COL = letter(COLUMNS.length - 1);
export const FIRST_SYSTEM_COL = COLUMNS.findIndex((c) => !c.owner);
export const q = (sheetName) => `'${sheetName.replace(/'/g, "''")}'`;

/** Lifecycle shown in the "الحالة" dropdown (token first, Arabic after the dash). */
export const STATUS = {
  DRAFT: 'DRAFT — مسودة',
  READY_TO_PUBLISH: 'READY_TO_PUBLISH — جاهز للنشر',
  PUBLISHED: 'PUBLISHED — منشور',
  UNPUBLISHED: 'UNPUBLISHED — مخفي',
  ARCHIVED: 'ARCHIVED — مؤرشف',
  ERROR: 'ERROR — فيه خطأ',
};
const STATUS_ALIASES = {
  مسودة: 'DRAFT', 'جاهز للنشر': 'READY_TO_PUBLISH', جاهز: 'READY_TO_PUBLISH', منشور: 'PUBLISHED',
  مخفي: 'UNPUBLISHED', مؤرشف: 'ARCHIVED', خطأ: 'ERROR', 'فيه خطأ': 'ERROR', READY: 'READY_TO_PUBLISH',
};

/** @returns {string|null} status token, '' for an empty cell, null when unrecognised */
export function parseStatus(v) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  const tok = /^([A-Z_]+)/.exec(s)?.[1];
  if (tok && STATUS[tok]) return tok;
  if (tok && STATUS_ALIASES[tok]) return STATUS_ALIASES[tok];
  const ar = s.replace(/^[A-Z_\s—-]+/, '').trim();
  return STATUS_ALIASES[ar] ?? STATUS_ALIASES[s] ?? null;
}

/** Unit wording per kind and the coarse RFQ unit it implies (derived from the published catalog, 2026-12-09). */
export const UNIT_KINDS = ['bedroom-set', 'kids-set', 'dressing-room', 'corner-sofa', 'sofa', 'chaise', 'sofa-set', 'dining-set', 'display-cabinet'];
export const COARSE_UNIT = {
  'bedroom-set': 'set', 'kids-set': 'set', 'display-cabinet': 'set', 'dining-set': 'set', 'sofa-set': 'set',
  'corner-sofa': 'piece', sofa: 'piece', 'dressing-room': 'piece', chaise: 'piece',
};

export const KNOWN_CODE_PREFIXES = ['BR', 'KB', 'DG', 'CO', 'LR', 'CC', 'DR'];

const ILLUSTRATIVE_SUFFIX = {
  en: ' Illustrative design — final pieces, materials, finishes and dimensions are confirmed during quotation.',
  ar: ' تصميم توضيحي — تُؤكَّد القطع والخامات والتشطيبات والمقاسات النهائية عند إعداد عرض السعر.',
};
/** Text that already carries the quotation disclaimer (standard suffix or the older archived wording). */
const DISCLAIMER = { en: /confirmed during quotation/i, ar: /إعداد عرض السعر/ };
export { ILLUSTRATIVE_SUFFIX, DISCLAIMER };

export function loadLabels(root) {
  const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
  const categories = read('src/data/catalog/categories.json');
  const ar = read('messages/ar.json');
  const en = read('messages/en.json');
  const unitKind = Object.fromEntries(UNIT_KINDS.map((k) => [k, { ar: ar.detail.unitKinds[k]?.one ?? k, en: en.detail.unitKinds[k]?.one ?? k }]));
  return {
    categories: categories.map((c) => ({ id: c.id, ar: c.name.ar, en: c.name.en, slug: c.slug, unitKind: c.unitKind })),
    unitKind,
  };
}

const norm = (s) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

export function parseCategory(v, labels) {
  const s = norm(v);
  if (!s) return '';
  const c = labels.categories.find((x) => [x.id, x.ar, x.en, x.slug].some((k) => norm(k) === s));
  return c ? c.id : null;
}

export function parseUnitKind(v, labels) {
  const s = norm(v);
  if (!s) return '';
  const k = UNIT_KINDS.find((id) => norm(id) === s || norm(labels.unitKind[id].ar) === s || norm(labels.unitKind[id].en) === s);
  return k ?? null;
}

export function parseBool(v, dflt = false) {
  if (v === true || v === false) return v;
  const s = norm(v);
  if (!s) return dflt;
  if (['true', 'yes', 'نعم', '1', '✓', 'x'].includes(s)) return true;
  if (['false', 'no', 'لا', '0'].includes(s)) return false;
  return dflt;
}

/** Normalises an owner-typed product code ("br 7", "Br-07", "BR_07") to "BR-07"; null when invalid. */
export function normalizeCode(v) {
  const s = String(v ?? '').trim().replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  const m = /^([A-Za-z]{2})\s*[-_\s]?\s*(\d{1,3})$/.exec(s);
  if (!m) return null;
  return `${m[1].toUpperCase()}-${m[2].padStart(2, '0')}`;
}

/** Finds a product code at the start of a Drive folder name ("BR-20 سرير جوز" → "BR-20"). */
export function codeFromFolderName(name) {
  const s = String(name ?? '').trim().replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  const m = /^([A-Za-z]{2})\s*[-_\s]\s*(\d{1,3})(?![\d])/.exec(s) ?? /^([A-Za-z]{2})(\d{1,3})(?![\d])/.exec(s);
  if (!m) return null;
  const prefix = m[1].toUpperCase();
  if (!KNOWN_CODE_PREFIXES.includes(prefix)) return null;
  return `${prefix}-${m[2].padStart(2, '0')}`;
}

export const idFromCode = (code) => `pv-${code.toLowerCase()}`;
export const codeFromId = (id) => id.replace(/^pv-/, '').toUpperCase();
export const publicCode = (code) => `PV-${code}`;

/** Sheet row (array of cell values) → keyed object; strings trimmed. */
export function rowToObject(cells) {
  const o = {};
  for (const [i, c] of COLUMNS.entries()) {
    const v = cells[i];
    o[c.key] = typeof v === 'string' ? v.replace(/\r\n/g, '\n').trim() : v ?? '';
  }
  return o;
}

export function headerMatches(headerRow) {
  return COLUMNS.every((c, i) => String(headerRow?.[i] ?? '').trim() === c.header);
}
