import type { Page } from '@playwright/test';

import { attributeOf } from './attributes.ts';
import { acceptedCoverImage } from './cover-image.ts';
import { expect } from './fixtures.ts';

/** 既定画像や取得できないURLで通さず、シードしたジャケットの実体と照合する。 */
export const expectJacketPreview = async (page: Page): Promise<void> => {
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
    'content',
    'summary_large_image',
  );
  await expect(page.locator('meta[name^="twitter:player"]')).toHaveCount(0);
  const image = await attributeOf(page.locator('meta[property="og:image"]'), 'content');
  await expect(page.locator('meta[name="twitter:image"]')).toHaveAttribute('content', image);
  const canonical = await attributeOf(page.locator('link[rel="canonical"]'), 'href');
  const url = new URL(image);
  expect(url.origin).toBe(new URL(canonical).origin);
  const response = await page.request.get(url.pathname);
  expect(response.ok()).toBe(true);
  expect(await response.body()).toEqual(acceptedCoverImage.buffer);
};

/** 投稿先や端末には送らず、上下の各操作がブラウザに渡す値を検査する。 */
export const expectPageShare = async (
  page: Page,
  path: string,
  title: string,
  supported: boolean,
): Promise<void> => {
  await page.addInitScript((enabled) => {
    const record = (value: unknown): Promise<void> => {
      document.body.setAttribute('data-result', JSON.stringify(value));
      return Promise.resolve();
    };
    /* eslint-disable-next-line functional/immutable-data -- この試験のページだけ端末APIを差し替える。 */
    Object.defineProperties(navigator, {
      clipboard: { value: { writeText: record } },
      share: { value: enabled ? record : undefined },
      canShare: { value: () => enabled },
    });
  }, supported);
  await page.goto(path + '?from=test#section');
  const url = await attributeOf(page.locator('link[rel="canonical"]'), 'href');
  expect(new URL(url).pathname.replace(/\/$/u, '')).toBe(path);
  const groups = page.getByRole('group', { name: 'このページをシェア' });
  await expect(groups).toHaveCount(2);
  await expect(page.locator('article h1 + [data-share]')).toBeVisible();
  await expect(page.locator('article header:has(> h1) ~ [data-share]:last-child')).toBeVisible();

  const check = async (index: number): Promise<void> => {
    const group = groups.nth(index);
    const intent = async (name: string): Promise<URL> =>
      new URL(await attributeOf(group.getByRole('link', { name }), 'href'));
    const x = await intent('Xでシェア');
    expect(x.origin + x.pathname).toBe('https://x.com/intent/tweet');
    expect(x.searchParams.get('text')).toBe(title);
    expect(x.searchParams.get('url')).toBe(url);
    const bluesky = await intent('Blueskyでシェア');
    expect(bluesky.origin + bluesky.pathname).toBe('https://bsky.app/intent/compose');
    expect(bluesky.searchParams.get('text')).toBe(title + '\n' + url);

    const body = page.locator('body');
    await body.evaluate((element) => {
      element.removeAttribute('data-result');
    });
    await group.getByRole('button', { name: 'リンクをコピー' }).click();
    await expect(body).toHaveAttribute('data-result', JSON.stringify(url));
    const native = group.getByRole('button', { name: 'その他の共有' });
    await expect(native).toHaveCount(supported ? 1 : 0);
    await (supported
      ? native
          .click()
          .then(() => expect(body).toHaveAttribute('data-result', JSON.stringify({ title, url })))
      : Promise.resolve());
  };
  await check(0);
  await check(1);
};
