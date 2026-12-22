import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, gotoReady, PRODUCT, switchLanguage } from './helpers';

const PAGES = ['', '/collections', '/collections/bedrooms', '/collections/bedrooms/soft-arc-bedroom-set', '/about', '/sourcing-export', '/shipping-payment', '/custom-manufacturing', '/contact', '/inquiry', '/privacy'];

test.describe('responsive layout', () => {
  for (const lang of ['en', 'ar']) {
    for (const p of PAGES) {
      test(`no horizontal overflow: /${lang}${p || ''}`, async ({ page }) => {
        await gotoReady(page, `/${lang}${p}`);
        await expectNoHorizontalScroll(page);
      });
    }
  }

  test('mobile: hamburger opens the menu, links navigate, Escape closes and returns focus', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'mobile project only');
    await gotoReady(page, '/en');
    await expect(page.getByRole('navigation', { name: 'Main navigation' }).first()).toBeHidden();
    const btn = page.getByRole('button', { name: 'Menu' });
    await expect(btn).toHaveAttribute('aria-expanded', 'false');
    await btn.click();
    await expect(page.locator('#mobile-menu')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Close menu' })).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(page.locator('#mobile-menu')).toBeHidden();
    await expect(btn).toBeFocused();
    await btn.click();
    await page.locator('#mobile-menu').getByRole('link', { name: /^Collections/ }).click();
    await expect(page).toHaveURL(/\/en\/collections$/);
    await expect(page.locator('#mobile-menu')).toBeHidden(); // menu closes on navigation
  });

  test('mobile: the language selector sits in the top bar, outside the menu, and keeps the page', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'mobile project only');
    await gotoReady(page, '/en/about');
    const trigger = page.locator('header [data-testid="lang-menu"]');
    await expect(trigger).toBeVisible();
    const box = (await trigger.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(43.5);
    await trigger.click();
    await expect(page.locator('#lang-list')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#lang-list')).toBeHidden();
    await expect(trigger).toBeFocused();
    await switchLanguage(page);
    await expect(page).toHaveURL(/\/ar\/about$/);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('#lang-list')).toBeHidden(); // closes on navigation
  });

  for (const width of [320, 375, 390, 430, 768, 1024, 1140, 1440]) {
    test(`header fits at ${width}px in both languages, with items on the inquiry list`, async ({ page, isMobile }) => {
      test.skip(isMobile, 'sets its own viewport');
      await page.addInitScript(() => localStorage.setItem('alnasr.inquiry.v1', JSON.stringify([{ id: 'pv-br-01', qty: 2, note: '' }])));
      await page.setViewportSize({ width, height: 800 });
      for (const lang of ['en', 'ar']) {
        await gotoReady(page, `/${lang}`);
        await expectNoHorizontalScroll(page);
        const boxes = await page.locator('header a:visible, header button:visible').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; }));
        for (const [i, x] of boxes.entries()) {
          expect(x.l, `${lang} control ${i} left edge`).toBeGreaterThanOrEqual(-0.5);
          expect(x.r, `${lang} control ${i} right edge`).toBeLessThanOrEqual(width + 0.5);
          expect(x.b, `${lang} control ${i} stays in the bar`).toBeLessThanOrEqual(82);
          for (const y of boxes.slice(i + 1)) expect(x.r <= y.l + 0.5 || y.r <= x.l + 0.5, `${lang}: header controls overlap`).toBe(true);
        }
      }
    });
  }

  test('desktop: full navigation and Request a Quote CTA are visible; no hamburger', async ({ page, isMobile }) => {
    test.skip(isMobile, 'desktop project only');
    await gotoReady(page, '/en');
    await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
    await expect(page.locator('header').getByRole('link', { name: 'Request a Quote' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Menu' })).toBeHidden();
  });

  test('touch targets in the header are at least 44px', async ({ page }) => {
    await gotoReady(page, '/en');
    const boxes = await page.locator('header a:visible, header button:visible').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { h: r.height, t: (e.textContent || '').trim().slice(0, 20) }; }));
    for (const b of boxes) if (b.t !== 'AL NASR FURNITURE' && b.t !== 'AL NASRFURNITURE') expect(b.h, b.t).toBeGreaterThanOrEqual(43.5);
  });

  test('product page on a narrow screen keeps gallery and purchase panel usable', async ({ page }) => {
    await gotoReady(page, PRODUCT);
    await expect(page.getByRole('button', { name: 'Add to Inquiry' })).toBeVisible();
    const img = page.locator('main button[aria-label^="View larger image"] img');
    const box = await img.boundingBox();
    expect(box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  });
});
