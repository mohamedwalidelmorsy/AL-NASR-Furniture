import map from '@/data/catalog/model-numbers.json';

/**
 * Public model numbers. `model-numbers.json` maps an internal product id to the number printed in the company
 * catalogue (AN-…). Add an entry only when the pairing is confirmed; a product without one shows its internal
 * code. Internal ids and codes never change: they stay the keys used by URLs, the RFQ payload, stored inquiry
 * lists and the Drive/Sheet automation.
 */
const MODEL_NUMBERS: Readonly<Record<string, string>> = map;

export const modelNumber = (p: { id: string; code: string }) => MODEL_NUMBERS[p.id] ?? p.code;
