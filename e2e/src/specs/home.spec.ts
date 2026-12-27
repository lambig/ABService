import {
  albumArticle,
  coverlessArticle,
  imageArticle,
  pagination,
  plainArticle,
  quietArticle,
  siteContent,
} from '../support/build-fixtures.ts';
import { expect, test } from '../support/fixtures.ts';

/**
 * トップ（#123）のジャーニー。
 *
 * サイト名と紹介文はリポジトリに持たず、管理画面から登録した文言を引く（#230）。ここで確かめるのは
 * 「登録した文言が出ること」で、文言そのものはフィクスチャが持つ。
 */

/** トップに並べる記事の件数。画面の実装が持つ（#197） */
const HOME_ARTICLE_COUNT = 5;

/**
 * トップに並ぶはずのタイトル。
 *
 * 記事の並びは公開日の降順で、最後に公開した作品紹介・ノートが先頭へ来る。続きは詰め物が番号の大きい方
 * から埋め、5件で打ち切られる。
 */
const leadingTitles = [
  albumArticle.title,
  plainArticle.title,
  quietArticle.title,
  coverlessArticle.title,
  imageArticle.title,
];

const homeArticleTitles = [
  ...leadingTitles,
  ...Array.from({ length: HOME_ARTICLE_COUNT - leadingTitles.length }, (_unused, index) =>
    pagination.titleOf(pagination.filler - index),
  ),
];

test.describe('トップ', () => {
  test('サイト名と紹介文が出る', async ({ page }) => {
    await page.goto('/');

    await expect(page).toHaveTitle(siteContent.name);

    /* ページ固有の名前を持たないため、サイト名がこのページの見出しになる */
    await expect(page.getByRole('heading', { level: 1, name: siteContent.name })).toBeVisible();

    await expect(
      page.getByRole('heading', { level: 2, name: siteContent.introduction.heading }),
    ).toBeVisible();
    await expect(page.getByText(siteContent.introduction.lead)).toBeVisible();
  });

  test('記事が公開日の降順で5件だけ並ぶ', async ({ page }) => {
    await page.goto('/');

    /*
     * 記事のカードは「記事」の区画にぶら下がるため h3。件数・順序・打ち切り位置を1つの期待値で見る。
     */
    const titles = await page.getByRole('heading', { level: 3 }).allInnerTexts();

    expect(titles).toEqual(homeArticleTitles);
    const card = page.getByRole('link').filter({ hasText: albumArticle.title });
    await expect(card.locator('time[datetime]')).toBeVisible();
    await expect(page.locator('main [data-featured]')).toHaveCount(1);
    await expect(card).toHaveAttribute('data-featured');
    const cover = card.locator('img');
    const intro = card.getByText(albumArticle.introShort, { exact: true });
    await expect(intro).toBeVisible();
    for (const [width, expectedSize] of [
      [1280, 936],
      [1024, 808],
      [1023, 512],
      [390, 358],
    ] as const) {
      await page.setViewportSize({ width, height: 844 });
      const box = await card.evaluate((element) => ({
        outerWidth: element.getBoundingClientRect().width,
        width: element.clientWidth,
        height: element.clientHeight,
        scrollWidth: element.scrollWidth,
        scrollHeight: element.scrollHeight,
      }));
      expect(box.outerWidth).toBe(expectedSize);
      expect(box.height).toBe(box.width);
      expect(box.scrollWidth).toBe(box.width);
      expect(box.scrollHeight).toBe(box.height);
      const image = await cover.evaluate((element) => {
        const { width: size, height, bottom } = element.getBoundingClientRect();
        return { width: size, height, bottom };
      });
      const coverSize = width >= 1024 ? 512 : 288;
      await expect(cover).toHaveJSProperty('naturalWidth', coverSize);
      expect(image.height).toBe(image.width);
      expect(image.width).toBeGreaterThanOrEqual(width === 390 ? 129 : coverSize);
      expect(image.width).toBeLessThanOrEqual(coverSize);
      expect(image.bottom).toBeLessThanOrEqual(
        await card.locator('h3').evaluate((element) => element.getBoundingClientRect().top),
      );
    }
    const older = page.getByRole('link').filter({ hasText: quietArticle.title });
    await expect(older.locator('img')).toHaveCSS('width', '96px');
    await expect(card.getByText('Article – Event', { exact: true })).toBeVisible();
  });
});
