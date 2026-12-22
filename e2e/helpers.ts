import { expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

type Rec = { id: string; categoryId: string; status?: string; alsoIn?: string[] };
const readCatalog = (f: string): Rec[] => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../src/data/catalog', f), 'utf8'));

/** Active products listed in a category (incl. cross-listings), read from the catalog data — the owner's catalog sheet can change it. */
export function listedCount(categorySlug: string): number {
  const cats: { id: string; slug: string }[] = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../src/data/catalog/categories.json'), 'utf8'));
  const id = cats.find((c) => c.slug === categorySlug)!.id;
  return [...readCatalog('products.json'), ...readCatalog('products.expansion.json')].filter((p) => (p.status ?? 'active') === 'active' && (p.categoryId === id || (p.alsoIn ?? []).includes(id))).length;
}

export const PRODUCT = '/en/collections/bedrooms/soft-arc-bedroom-set';
export const PRODUCT_AR = '/ar/collections/bedrooms/soft-arc-bedroom-set';
export const INQUIRY_KEY = 'alnasr.inquiry.v1';

export async function gotoReady(page: Page, url: string) {
  await page.goto(url, { waitUntil: 'networkidle' });
}

export const inquiryStorage = (page: Page) =>
  page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]') as { id: string; qty: number; note: string }[], INQUIRY_KEY);

/** Switches language from the header selector (the same control on every screen size). */
export async function switchLanguage(page: Page) {
  await page.locator('header [data-testid="lang-menu"]').click();
  await page.locator('header [data-testid="lang-switch"]').click();
}

export async function expectNoHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over, 'horizontal overflow (px)').toBeLessThanOrEqual(1);
}
