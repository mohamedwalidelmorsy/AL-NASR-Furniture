/**
 * Creates / repairs the owner workbook layout (idempotent): tabs, RTL, frozen header, column widths, dropdowns,
 * checkboxes, status colours, protected system columns, instructions and dashboard tabs.
 * Prepopulates the products tab from the live catalog only when it has no product rows yet.
 */
import { COLUMNS, FIRST_SYSTEM_COL, LAST_COL, SHEET, STATUS, colIndex, q } from './sheet-schema.mjs';
import { INSTRUCTIONS } from './instructions.mjs';

const MAX_ROWS = 1000;
const rgb = (hex) => ({ red: parseInt(hex.slice(1, 3), 16) / 255, green: parseInt(hex.slice(3, 5), 16) / 255, blue: parseInt(hex.slice(5, 7), 16) / 255 });
const TAG = 'catalog-sync:';

export async function setupSheet(client, sheetId, { labels, serviceAccount, prepopulateRows, log = () => {} }) {
  let meta = await client.getSpreadsheet(sheetId);
  const byTitle = () => new Map(meta.sheets.map((s) => [s.properties.title, s.properties]));
  const pre = [];
  const titles = byTitle();
  if (!titles.has(SHEET.products)) {
    const first = meta.sheets[0].properties;
    if (meta.sheets.length === 1 && /^(Sheet1|ورقة1|Feuille 1|Hoja 1)$/.test(first.title)) pre.push({ updateSheetProperties: { properties: { sheetId: first.sheetId, title: SHEET.products }, fields: 'title' } });
    else pre.push({ addSheet: { properties: { title: SHEET.products, index: 0 } } });
  }
  for (const [i, t] of [SHEET.dashboard, SHEET.instructions, SHEET.system].entries()) if (!titles.has(t)) pre.push({ addSheet: { properties: { title: t, index: i + 1 } } });
  pre.push({ updateSpreadsheetProperties: { properties: { timeZone: 'Africa/Cairo' }, fields: 'timeZone' } });
  await client.batchUpdate(sheetId, pre);
  meta = await client.getSpreadsheet(sheetId);
  const props = byTitle();
  const P = props.get(SHEET.products).sheetId, D = props.get(SHEET.dashboard).sheetId, I = props.get(SHEET.instructions).sheetId, S = props.get(SHEET.system).sheetId;

  // Remove what an earlier setup added (protections + conditional formats) so re-runs never duplicate them.
  const full = await client.getSpreadsheet(sheetId);
  const reqs = [];
  for (const s of full.sheets) for (const pr of s.protectedRanges ?? []) if ((pr.description ?? '').startsWith(TAG)) reqs.push({ deleteProtectedRange: { protectedRangeId: pr.protectedRangeId } });
  const cfCount = (await client.getSpreadsheet(sheetId, 'sheets(properties.sheetId,conditionalFormats)')).sheets?.find((x) => x.properties.sheetId === P)?.conditionalFormats?.length ?? 0;
  for (let i = cfCount - 1; i >= 0; i--) reqs.push({ deleteConditionalFormatRule: { sheetId: P, index: i } });

  const range = (sheet, r0, r1, c0, c1) => ({ sheetId: sheet, startRowIndex: r0, endRowIndex: r1, startColumnIndex: c0, endColumnIndex: c1 });
  const N = COLUMNS.length;
  reqs.push(
    { updateSheetProperties: { properties: { sheetId: P, rightToLeft: true, gridProperties: { frozenRowCount: 1, frozenColumnCount: 1, rowCount: MAX_ROWS, columnCount: N }, tabColorStyle: { rgbColor: rgb('#584838') } }, fields: 'rightToLeft,gridProperties.frozenRowCount,gridProperties.frozenColumnCount,gridProperties.rowCount,gridProperties.columnCount,tabColorStyle' } },
    { updateSheetProperties: { properties: { sheetId: D, rightToLeft: true, gridProperties: { frozenRowCount: 1 }, tabColorStyle: { rgbColor: rgb('#2E7D32') } }, fields: 'rightToLeft,gridProperties.frozenRowCount,tabColorStyle' } },
    { updateSheetProperties: { properties: { sheetId: I, rightToLeft: true, tabColorStyle: { rgbColor: rgb('#1565C0') } }, fields: 'rightToLeft,tabColorStyle' } },
    { updateSheetProperties: { properties: { sheetId: S, hidden: true }, fields: 'hidden' } },
    ...COLUMNS.map((c, i) => ({ updateDimensionProperties: { range: { sheetId: P, dimension: 'COLUMNS', startIndex: i, endIndex: i + 1 }, properties: { pixelSize: c.width }, fields: 'pixelSize' } })),
    { updateDimensionProperties: { range: { sheetId: I, dimension: 'COLUMNS', startIndex: 0, endIndex: 1 }, properties: { pixelSize: 900 }, fields: 'pixelSize' } },
    { updateDimensionProperties: { range: { sheetId: D, dimension: 'COLUMNS', startIndex: 0, endIndex: 1 }, properties: { pixelSize: 300 }, fields: 'pixelSize' } },
    { updateDimensionProperties: { range: { sheetId: D, dimension: 'COLUMNS', startIndex: 1, endIndex: 2 }, properties: { pixelSize: 600 }, fields: 'pixelSize' } },
    // header
    { repeatCell: { range: range(P, 0, 1, 0, N), cell: { userEnteredFormat: { backgroundColorStyle: { rgbColor: rgb('#584838') }, textFormat: { bold: true, foregroundColorStyle: { rgbColor: rgb('#FFFFFF') } }, wrapStrategy: 'WRAP', verticalAlignment: 'MIDDLE', horizontalAlignment: 'CENTER' } }, fields: 'userEnteredFormat(backgroundColorStyle,textFormat,wrapStrategy,verticalAlignment,horizontalAlignment)' } },
    { repeatCell: { range: range(P, 0, 1, FIRST_SYSTEM_COL, N), cell: { userEnteredFormat: { backgroundColorStyle: { rgbColor: rgb('#6B6B6B') } } }, fields: 'userEnteredFormat.backgroundColorStyle' } },
    // body
    { repeatCell: { range: range(P, 1, MAX_ROWS, 0, FIRST_SYSTEM_COL), cell: { userEnteredFormat: { backgroundColorStyle: { rgbColor: rgb('#FFFFFF') }, wrapStrategy: 'WRAP', verticalAlignment: 'TOP' } }, fields: 'userEnteredFormat(backgroundColorStyle,wrapStrategy,verticalAlignment)' } },
    { repeatCell: { range: range(P, 1, MAX_ROWS, FIRST_SYSTEM_COL, N), cell: { userEnteredFormat: { backgroundColorStyle: { rgbColor: rgb('#EFEDE9') }, textFormat: { foregroundColorStyle: { rgbColor: rgb('#4F4943') } }, wrapStrategy: 'WRAP', verticalAlignment: 'TOP' } }, fields: 'userEnteredFormat(backgroundColorStyle,textFormat,wrapStrategy,verticalAlignment)' } },
    { repeatCell: { range: range(P, 1, MAX_ROWS, colIndex.code, colIndex.code + 1), cell: { userEnteredFormat: { textFormat: { bold: true }, numberFormat: { type: 'TEXT' } } }, fields: 'userEnteredFormat(textFormat,numberFormat)' } },
    // data validation
    ...validation(P, labels),
    // status colours
    ...statusColours(P),
    // protections: header row, system columns, dashboard, system tab, instructions
    protect(range(P, 0, 1, 0, N), 'header row (the sync checks these titles)', serviceAccount),
    protect(range(P, 1, MAX_ROWS, FIRST_SYSTEM_COL, N), 'system columns (written by the sync)', serviceAccount),
    protect({ sheetId: D }, 'dashboard', serviceAccount),
    protect({ sheetId: S }, 'system tab', serviceAccount),
    protect({ sheetId: I }, 'instructions', serviceAccount),
  );
  await client.batchUpdate(sheetId, reqs);

  // header + instructions + system keys
  const data = [
    { range: `${q(SHEET.products)}!A1:${LAST_COL}1`, values: [COLUMNS.map((c) => c.header)] },
    { range: `${q(SHEET.instructions)}!A1:A${INSTRUCTIONS.length}`, values: INSTRUCTIONS.map((l) => [l]) },
    { range: `${q(SHEET.system)}!A1:A5`, values: [['lock_holder'], ['lock_expires'], ['schema'], ['last_sync_write'], ['deploy_failures']] },
    { range: `${q(SHEET.system)}!B3`, values: [['catalog-sync/v1']] },
  ];
  await client.updateValues(sheetId, data);
  await client.batchUpdate(sheetId, [
    { repeatCell: { range: range(I, 0, INSTRUCTIONS.length, 0, 1), cell: { userEnteredFormat: { wrapStrategy: 'WRAP', verticalAlignment: 'TOP', textFormat: { fontSize: 11 } } }, fields: 'userEnteredFormat(wrapStrategy,verticalAlignment,textFormat)' } },
    ...INSTRUCTIONS.flatMap((l, i) => (/^(#|▪)/.test(l) ? [{ repeatCell: { range: range(I, i, i + 1, 0, 1), cell: { userEnteredFormat: { textFormat: { bold: true, fontSize: l.startsWith('#') ? 14 : 11 }, backgroundColorStyle: { rgbColor: rgb(l.startsWith('#') ? '#E9E4DC' : '#FFFFFF') } } }, fields: 'userEnteredFormat(textFormat,backgroundColorStyle)' } }] : [])),
  ]);

  // prepopulate
  let prepopulated = 0;
  if (prepopulateRows?.length) {
    const [existing] = await client.getValues(sheetId, [`${q(SHEET.products)}!A2:A${MAX_ROWS}`]);
    if (existing.some((r) => String(r[0] ?? '').trim())) log('setup.prepopulate.skipped', { reason: 'products tab already has rows' });
    else {
      await client.updateValues(sheetId, [{ range: `${q(SHEET.products)}!A2:${LAST_COL}${prepopulateRows.length + 1}`, values: prepopulateRows }]);
      prepopulated = prepopulateRows.length;
    }
  }
  return { productsSheetId: P, prepopulated };
}

function validation(P, labels) {
  const list = (col, values, strict = true) => ({
    setDataValidation: {
      range: { sheetId: P, startRowIndex: 1, endRowIndex: MAX_ROWS, startColumnIndex: col, endColumnIndex: col + 1 },
      rule: { condition: { type: 'ONE_OF_LIST', values: values.map((v) => ({ userEnteredValue: v })) }, strict, showCustomUi: true },
    },
  });
  const bool = (col) => ({ setDataValidation: { range: { sheetId: P, startRowIndex: 1, endRowIndex: MAX_ROWS, startColumnIndex: col, endColumnIndex: col + 1 }, rule: { condition: { type: 'BOOLEAN' }, strict: true } } });
  return [
    list(colIndex.category, labels.categories.map((c) => c.ar)),
    list(colIndex.unitKind, Object.values(labels.unitKind).map((u) => u.ar)),
    list(colIndex.status, Object.values(STATUS)),
    { setDataValidation: { range: { sheetId: P, startRowIndex: 1, endRowIndex: MAX_ROWS, startColumnIndex: colIndex.order, endColumnIndex: colIndex.order + 1 }, rule: { condition: { type: 'NUMBER_GREATER_THAN_EQ', values: [{ userEnteredValue: '0' }] }, strict: true, inputMessage: 'رقم: الأصغر يظهر الأول' } } },
    { setDataValidation: { range: { sheetId: P, startRowIndex: 1, endRowIndex: MAX_ROWS, startColumnIndex: colIndex.code, endColumnIndex: colIndex.code + 1 }, rule: { condition: { type: 'CUSTOM_FORMULA', values: [{ userEnteredValue: '=OR(A2="",REGEXMATCH(TO_TEXT(A2),"^(BR|KB|DG|CO|LR|CC|DR|br|kb|dg|co|lr|cc|dr)[-_ ]?[0-9]{1,3}$"))' }] }, strict: false, inputMessage: 'زي BR-20 — نفس الكود اللي في أول اسم فولدر الصور' } } },
    bool(colIndex.featured),
    bool(colIndex.illustrative),
  ];
}

function statusColours(P) {
  const col = colIndex.status;
  const rule = (prefix, bg, fg = '#252525') => ({
    addConditionalFormatRule: {
      index: 0,
      rule: {
        ranges: [{ sheetId: P, startRowIndex: 1, endRowIndex: MAX_ROWS, startColumnIndex: col, endColumnIndex: col + 1 }],
        booleanRule: { condition: { type: 'TEXT_STARTS_WITH', values: [{ userEnteredValue: prefix }] }, format: { backgroundColorStyle: { rgbColor: rgb(bg) }, textFormat: { foregroundColorStyle: { rgbColor: rgb(fg) }, bold: true } } },
      },
    },
  });
  const v = colIndex.validation;
  const vrule = (prefix, bg) => ({ addConditionalFormatRule: { index: 0, rule: { ranges: [{ sheetId: P, startRowIndex: 1, endRowIndex: MAX_ROWS, startColumnIndex: v, endColumnIndex: v + 1 }], booleanRule: { condition: { type: 'TEXT_STARTS_WITH', values: [{ userEnteredValue: prefix }] }, format: { backgroundColorStyle: { rgbColor: rgb(bg) } } } } } });
  return [
    rule('DRAFT', '#ECEFF1'), rule('READY_TO_PUBLISH', '#FFF3C4'), rule('PUBLISHED', '#D7F0DB', '#1B5E20'),
    rule('UNPUBLISHED', '#E0E0E0', '#616161'), rule('ARCHIVED', '#EADCCB', '#5D4037'), rule('ERROR', '#FAD4D4', '#B71C1C'),
    vrule('❌', '#FAD4D4'), vrule('⚠️', '#FFF3C4'), vrule('✅', '#D7F0DB'), vrule('⏳', '#E3F2FD'),
  ];
}

function protect(range, what, serviceAccount) {
  return { addProtectedRange: { protectedRange: { range, description: `${TAG} ${what}`, warningOnly: false, editors: { users: [serviceAccount] } } } };
}
