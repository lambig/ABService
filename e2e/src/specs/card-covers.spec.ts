import type { Page } from '@playwright/test';

import { stack } from '../support/config.ts';
import { expect, test } from '../support/fixtures.ts';

const images = (page: Page) => page.locator('img[src^="/assets/_public/card-v1/"]');
const imageTransfers = (page: Page) =>
  page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .filter(
        (entry): entry is PerformanceResourceTiming =>
          entry instanceof PerformanceResourceTiming &&
          entry.initiatorType === 'img' &&
          entry.name.includes('/assets/_public/card-v1/'),
      )
      .map((entry) => ({
        url: entry.name,
        body: entry.encodedBodySize,
        transfer: entry.transferSize,
      })),
  );

/** The browser may prefer a larger candidate already cached by the featured card. */
const reusedCovers = async (page: Page, cached: ReadonlySet<string>) => {
  const cover = images(page).first();
  await expect(cover).toHaveJSProperty('naturalWidth', 96);
  await expect(cover).toHaveCSS('width', '96px');
  const current = await cover.evaluate((element: HTMLImageElement) => element.currentSrc);
  expect(cached.has(current)).toBe(true);
  const entries = await imageTransfers(page);
  expect(entries.some((entry) => entry.url === current)).toBe(true);
  expect(entries.every((entry) => cached.has(entry.url) && entry.transfer === 0)).toBe(true);
  return entries;
};

for (const density of [1, 2, 3]) {
  test(`featured and regular covers select DPR ${String(density)} and reuse cached images across pages`, async ({
    browser,
  }, testInfo) => {
    /* Page routing disables browser caching, so the shared font/network routing fixture cannot prove reuse. */
    const context = await browser.newContext({
      baseURL: stack.siteBaseUrl,
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: density,
    });
    try {
      const page = await context.newPage();
      const responsePromise = page.waitForResponse((response) =>
        response.url().includes('/assets/_public/card-v1/'),
      );
      await page.goto('/', { waitUntil: 'domcontentloaded' });
      const large = page.locator('[data-featured] img');
      await expect(large).toHaveJSProperty('naturalWidth', density === 1 ? 192 : 144);
      const featured = await large.evaluate((element: HTMLImageElement) => element.currentSrc);
      expect(featured).toMatch(density === 1 ? /\/192\.webp$/u : /\/288\.webp$/u);
      const regular = page.locator(
        'main a:not([data-featured]) img[src^="/assets/_public/card-v1/"]',
      );
      await expect(regular).toHaveJSProperty('naturalWidth', 96);
      const selected = await regular.evaluate((element: HTMLImageElement) => element.currentSrc);
      expect(selected).toMatch(
        new RegExp(`/card-v1/[a-f0-9]{64}/${String(density * 96)}\\.webp$`, 'u'),
      );
      const response = await responsePromise;
      expect(response.headers()['cache-control']).toBe('public,max-age=31536000,immutable');
      expect(response.headers()['content-type']).toBe('image/webp');
      const cold = await imageTransfers(page);
      expect(cold.length).toBeGreaterThan(0);
      const cached = new Set([featured, selected]);
      expect(new Set(cold.map((entry) => entry.url))).toEqual(cached);
      expect(cold.some((entry) => entry.transfer > 0)).toBe(true);

      await page.locator('a[href="/articles"]').first().click();
      const articles = await reusedCovers(page, cached);

      await page.locator('a[href="/albums"]').first().click();
      const albums = await reusedCovers(page, cached);
      await testInfo.attach('card-cover-transfers', {
        body: Buffer.from(JSON.stringify({ density, cold, articles, albums }, null, 2)),
        contentType: 'application/json',
      });
    } finally {
      await context.close();
    }
  });
}
