/**
 * Provenance-aware catalog assertions (catalog automation, 2026-12).
 *
 * The approved catalog state (URLs, counts, categories, galleries) is pinned by tests. Since the owner can now
 * change products through the catalog sheet, a deviation from the approved state is accepted ONLY when the record
 * carries sync provenance for exactly that field (`sync.fields`, written by scripts/catalog-sync). Any other change
 * still fails, so the tests guard against accidental edits as strictly as before.
 */
import baseline from '../../data/catalog-sync/url-baseline.json';
import type { Product } from '@/lib/catalog/types';

type Field = 'created' | 'status' | 'categoryId' | 'gallery' | 'unitKind' | 'name' | 'description' | 'pieces' | 'materials' | 'colors' | 'sort';

/** True when the catalog sheet sync created the record or changed `field` on it. */
export const touched = (p: Product | undefined, field: Field) => !!p?.sync && (p.sync.fields.includes(field) || p.sync.fields.includes('created'));

/** Ids with the given status in the launch baseline (data/catalog-sync/url-baseline.json). */
export function baselineIds(status: 'active' | 'archived' | 'draft' | 'merged', categorySlug?: string): string[] {
  const out = new Set<string>();
  for (const u of baseline.urls) {
    if (u.status !== status || !u.path.startsWith('/en/')) continue;
    if (categorySlug && !u.path.startsWith(`/en/collections/${categorySlug}/`)) continue;
    out.add(u.id);
  }
  return [...out];
}

/**
 * `actual` must equal the approved `expected` set, except members whose `field` the sheet sync changed
 * (they may leave) and members the sheet sync created or changed (they may join).
 */
export function expectSetWithProvenance(actual: string[], expected: string[], byId: (id: string) => Product | undefined, fields: Field[], expect: (v: unknown, msg?: string) => { toBe: (x: unknown) => void }) {
  const a = new Set(actual);
  const e = new Set(expected);
  const ok = (id: string) => fields.some((f) => touched(byId(id), f));
  for (const id of e) if (!a.has(id)) expect(ok(id), `${id} left the approved set without sync provenance`).toBe(true);
  for (const id of a) if (!e.has(id)) expect(ok(id), `${id} joined the approved set without sync provenance`).toBe(true);
}
