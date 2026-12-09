/**
 * Catalog → sheet rows. Used to prepopulate the owner's workbook with the live catalog, so the very first sync
 * reads back exactly what is published (round trip = zero changes, enforced by tests).
 */
import { COLUMNS, STATUS } from './sheet-schema.mjs';
import { formatPieces, stripDisclaimer } from './model.mjs';

const STATUS_OF = { active: 'PUBLISHED', archived: 'ARCHIVED', draft: 'UNPUBLISHED' };

export function productUrl(siteUrl, categories, p, locale = 'ar') {
  const c = categories.find((x) => x.id === p.categoryId);
  return c ? `${siteUrl.replace(/\/$/, '')}/${locale}/collections/${c.slug}/${p.slug}` : '';
}

export function catalogToRows(catalog, labels, { siteUrl = 'https://alnasrfurniture.com' } = {}) {
  const catOrder = new Map(catalog.categories.map((c) => [c.id, c.sort]));
  const covers = new Set(catalog.categories.map((c) => c.coverProductId).filter(Boolean));
  const records = [...catalog.legacy, ...catalog.expansion]
    .filter((p) => p.status !== 'merged')
    .sort((a, b) => (catOrder.get(a.categoryId) ?? 99) - (catOrder.get(b.categoryId) ?? 99) || a.sort - b.sort);
  return records.map((p) => {
    const st = p.status ?? 'active';
    const v = {
      code: p.code.replace(/^PV-/, ''),
      category: labels.categories.find((c) => c.id === p.categoryId)?.ar ?? p.categoryId,
      unitKind: labels.unitKind[p.unitKind]?.ar ?? '',
      status: STATUS[STATUS_OF[st] ?? 'DRAFT'],
      nameAr: p.name.ar,
      nameEn: p.name.en,
      descAr: stripDisclaimer(p.description.ar, 'ar'),
      descEn: stripDisclaimer(p.description.en, 'en'),
      pieces: formatPieces(p.pieces),
      materialsAr: p.materials?.ar ?? '',
      materialsEn: p.materials?.en ?? '',
      colorsAr: p.colors?.ar ?? '',
      colorsEn: p.colors?.en ?? '',
      primaryImage: '',
      order: p.sort,
      featured: covers.has(p.id),
      illustrative: p.illustrative !== false,
      driveFolder: '',
      gallery: `الصور الحالية على الموقع (${p.gallery.en.length})`,
      url: st === 'draft' ? '' : productUrl(siteUrl, catalog.categories, p),
      validation: '',
      messages: '',
      lastSync: '',
    };
    return COLUMNS.map((c) => v[c.key]);
  });
}
