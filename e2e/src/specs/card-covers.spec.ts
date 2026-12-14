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

for (const density of [1, 2, 3]) {
  test(`card covers select only DPR ${String(density)} and reuse the same URL across pages`, async ({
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
      await expect(images(page).first()).toHaveJSProperty('naturalWidth', 96);
      const selected = await images(page)
        .first()
        .evaluate((element: HTMLImageElement) => element.currentSrc);
      expect(selected).toMatch(
        new RegExp(`/card-v1/[a-f0-9]{64}/${String(density * 96)}\\.webp$`, 'u'),
      );
      const response = await responsePromise;
      expect(response.headers()['cache-control']).toBe('public,max-age=31536000,immutable');
      expect(response.headers()['content-type']).toBe('image/webp');
      const cold = await imageTransfers(page);
      expect(cold.length).toBeGreaterThan(0);
      expect(cold.every((entry) => entry.url.endsWith(`/${String(density * 96)}.webp`))).toBe(true);
      expect(cold.some((entry) => entry.transfer > 0)).toBe(true);

      await page.locator('a[href="/articles"]').first().click();
      await expect(images(page).first()).toHaveJSProperty('currentSrc', selected);
      await expect(images(page).first()).toHaveJSProperty('naturalWidth', 96);
      const articles = await imageTransfers(page);
      expect(articles.length).toBeGreaterThan(0);
      expect(articles.every((entry) => entry.url === selected && entry.transfer === 0)).toBe(true);

      await page.locator('a[href="/albums"]').first().click();
      await expect(images(page).first()).toHaveJSProperty('currentSrc', selected);
      await expect(images(page).first()).toHaveJSProperty('naturalWidth', 96);
      const albums = await imageTransfers(page);
      expect(albums.length).toBeGreaterThan(0);
      expect(albums.every((entry) => entry.url === selected && entry.transfer === 0)).toBe(true);
      await testInfo.attach('card-cover-transfers', {
        body: Buffer.from(JSON.stringify({ density, cold, articles, albums }, null, 2)),
        contentType: 'application/json',
      });
    } finally {
      await context.close();
    }
  });
}
