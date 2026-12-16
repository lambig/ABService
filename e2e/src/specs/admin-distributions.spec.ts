import type { Locator, Page } from '@playwright/test';

import { deleteAlbum } from '../support/admin-api.ts';
import { stack } from '../support/config.ts';
import { captureWhole } from '../support/evidence.ts';
import { expect, test } from '../support/fixtures.ts';
import { deleteScratchAlbums, seedScratchAlbumDetail } from '../support/scratch-albums.ts';
import { workerTag } from '../support/worker.ts';

const linesOf = (page: Page): Locator => page.locator('[data-distribution-line]');
const lineOf = (page: Page, title: string): Locator =>
  linesOf(page).filter({ has: page.getByRole('heading', { name: title, exact: true }) });

const addLine = async (page: Page, title: string, amount: string): Promise<void> => {
  await page.getByLabel('作品名', { exact: true }).fill(title);
  await page.getByRole('button', { name: '作品を探す', exact: true }).click();
  await page
    .locator('[data-album-candidate]')
    .filter({ hasText: title })
    .getByRole('button', { name: 'この作品を選ぶ', exact: true })
    .click();
  await page.getByLabel('頒価（最小単位の整数）', { exact: true }).fill(amount);
  await page.getByLabel('入手方法', { exact: true }).fill('通販で申込');
  await page.getByRole('button', { name: '明細を追加', exact: true }).click();
  await expect(lineOf(page, title)).toBeVisible();
};

/**
 * 機会は取消後も履歴として残す契約。件数・ページ位置を前提にせず、作成したIDだけを操作する。
 * 作品は各workerのscratchだけを使い、共有の公開データを変更しない。
 */
test.afterEach(deleteScratchAlbums);

test('催事と記事なしで頒布を登録し、確定後の個別訂正と参照失効を経て取消できる', async ({
  page,
}) => {
  const first = await seedScratchAlbumDetail('頒布A');
  const second = await seedScratchAlbumDetail('頒布B');
  const name = `E2E ${workerTag()} 通販 ${String(Date.now())}`;

  await page.goto(`${stack.adminBaseUrl}/distributions`);
  await page.getByLabel('管理APIの鍵').fill(stack.adminApiKey);
  await page.getByRole('button', { name: '開く', exact: true }).click();
  await page.getByRole('link', { name: '頒布機会を登録', exact: true }).click();
  await page.getByLabel('頒布機会名', { exact: true }).fill(name);
  await page.getByLabel('経路', { exact: true }).fill('通販');
  await page.getByLabel('頒布者', { exact: true }).fill('E2E サークル');
  await page.getByLabel('地域', { exact: true }).fill('国内');
  await page.getByLabel('開始日', { exact: true }).fill('2027-01-01');
  await page.getByLabel('終了日', { exact: true }).fill('2027-01-31');
  await page.getByRole('button', { name: '草案を登録', exact: true }).click();
  await expect(page).toHaveURL(/distributionId=/u);

  await addLine(page, first.title, '500');
  await addLine(page, second.title, '0');
  await page.getByRole('button', { name: '確定する', exact: true }).click();
  await expect(page.getByText('状態: 確定', { exact: true })).toBeVisible();
  const firstLineId = await lineOf(page, first.title).getAttribute('data-distribution-line');
  const secondLineId = await lineOf(page, second.title).getAttribute('data-distribution-line');

  await lineOf(page, first.title).getByRole('button', { name: '明細を編集', exact: true }).click();
  await page.getByLabel('頒価（最小単位の整数）', { exact: true }).fill('700');
  await page.getByRole('button', { name: '明細を保存', exact: true }).click();
  await expect(lineOf(page, first.title)).toContainText('700');
  await page.reload();
  await expect(lineOf(page, first.title)).toHaveAttribute(
    'data-distribution-line',
    firstLineId ?? '',
  );
  await expect(lineOf(page, second.title)).toHaveAttribute(
    'data-distribution-line',
    secondLineId ?? '',
  );
  await expect(lineOf(page, first.title)).toContainText('700');
  await expect(lineOf(page, second.title)).toContainText('無料');
  await expect(page.getByLabel('開始日', { exact: true })).toHaveValue('2027-01-01');
  await expect(page.getByLabel('終了日', { exact: true })).toHaveValue('2027-01-31');
  await captureWhole(page, '201-distribution-confirmed-correction');

  /* 実APIで作品を削除し、失効と条件保持が管理画面の再取得まで届くことを見る。 */
  await deleteAlbum(first.albumId);
  await page.reload();
  const lost = linesOf(page).filter({ hasText: `旧作品ID: ${first.albumId}` });
  await expect(lost).toContainText('700');
  await expect(lost).toContainText('通販で申込');
  await expect(lost).toContainText('この明細はお品書きへ出力できません。');
  await expect(lost).toHaveAttribute('data-distribution-line', firstLineId ?? '');
  await expect(page.getByText('状態: 確定', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: '取消する', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: '取消する', exact: true }).click();
  await expect(page.getByText('状態: 取消済み', { exact: true })).toBeVisible();
  await page.reload();
  await expect(linesOf(page)).toHaveCount(2);
  await expect(lost).toContainText('700');
  await expect(lineOf(page, second.title)).toContainText('無料');
  await expect(page.getByLabel('頒布機会名', { exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: '明細を編集', exact: true })).toHaveCount(0);
  await captureWhole(page, '202-distribution-cancelled-reference-lost');
});

test('参加日なしの開催回を委託に関連付け、再表示後に解除する', async ({ page }) => {
  const name = `E2E ${workerTag()} 委託先 ${String(Date.now())}`;
  await page.goto(`${stack.adminBaseUrl}/events`);
  await page.getByLabel('管理APIの鍵').fill(stack.adminApiKey);
  await page.getByRole('button', { name: '開く', exact: true }).click();
  await page.getByRole('link', { name: '開催回を登録', exact: true }).click();
  await page.getByLabel('開催回名', { exact: true }).fill(name);
  await page.getByRole('button', { name: '開催回を登録', exact: true }).click();
  await expect(page).toHaveURL(/eventId=/u);
  await page.goto(`${stack.adminBaseUrl}/distributions`);
  await page.getByRole('link', { name: '頒布機会を登録', exact: true }).click();
  await page.getByLabel('頒布機会名', { exact: true }).fill('委託販売');
  await page.getByLabel('経路', { exact: true }).fill('委託');
  await page.getByRole('button', { name: '草案を登録', exact: true }).click();
  const section = page.getByRole('region', { name: '関連する開催回' });
  await expect(section).toContainText('開催回の指定なし');
  await section.getByRole('button', { name: '開催回を選ぶ' }).click();
  await section
    .getByRole('listitem')
    .filter({ hasText: name })
    .getByRole('button', { name: 'この開催回を選ぶ' })
    .click();
  await page.getByRole('dialog').getByRole('button', { name: '関連付ける', exact: true }).click();
  await expect(section.getByRole('button', { name: '関連付けを解除' })).toBeVisible();
  await page.reload();
  await expect(section).toContainText(name);
  await captureWhole(page, '204-distribution-event');
  await section.getByRole('button', { name: '関連付けを解除' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '解除する', exact: true }).click();
  await expect(section).toContainText('開催回の指定なし');
  await page.reload();
  await expect(section).toContainText('開催回の指定なし');
  await expect(page.getByLabel('経路', { exact: true })).toHaveValue('委託');
});

/** 紙面に収まるかを実際のブラウザーで測り、印刷呼出し時点の内容を取り出す。 */
test('お品書きは掲載対象を調整し、元情報の変更を再確認してから印刷する', async ({ page }) => {
  const intro = {
    articleId: 'shared',
    revision: 1,
    title: '共通の紹介',
    introShort: '試聴できます',
  };
  const lines = Array.from({ length: 21 }, (_, i) => ({
    id: String(i),
    albumId: String(i),
    albumRevision: 1,
    caption: '風に踊る旋律',
    classifications: [
      { kind: 'TRAD', source: null },
      { kind: 'ARRANGEMENT', source: '連作A' },
    ],
    title: `作品${String(i)}`,
    amount: 500,
    currencyCode: 'JPY',
    fractionDigits: 0,
    acquisitionMethod: '会場',
    coverImageUrl: '/assets/menu-test.svg',
    coverSha256: 'sample',
    intros: [
      intro,
      { ...intro, articleId: 'no-heading', title: '\u00a0', introShort: '試験用の短文' },
    ],
  }));
  const data = {
    id: 'example',
    revision: 1,
    name: '頒布機会',
    distributor: '試験サークル',
    status: 'CONFIRMED',
    eventId: 'event',
    eventName: '作品展',
    eventRevision: 1,
    days: [{ id: 'day', occursOn: '2027-05-02', spaceNumber: 'A01' }],
    lines,
  };
  const api = '**/api/v1/admin/distributions/example/menu';
  await page.route(api, (route) => route.fulfill({ json: data }));
  await page.route('**/assets/menu-test.svg', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="170"><rect width="120" height="170" fill="navy"/></svg>',
    }),
  );
  await page.addInitScript(() => {
    window.print = () => {
      document.body.dataset['printed'] =
        document.querySelector('article.printing')?.textContent ?? 'missing';
    };
  });
  await page.goto(`${stack.adminBaseUrl}/distributions/menu?distributionId=example`);
  await page.getByLabel('管理APIの鍵').fill(stack.adminApiKey);
  await page.getByRole('button', { name: '開く', exact: true }).click();
  const paper = page.getByRole('article', { name: 'お品書きの紙面' });
  const print = page.getByRole('button', { name: '印刷・PDF保存' });
  await expect(page.getByText(/A4縦1枚に収まりません/u)).toBeVisible();
  await expect(print).toBeDisabled();
  await expect(paper).not.toContainText(intro.introShort);
  await expect(paper.getByText('風に踊る旋律')).toHaveCount(21);
  await expect(paper.getByText('連作A 編曲')).toHaveCount(21);
  const include = page.getByLabel('掲載', { exact: true });
  await include.nth(20).uncheck();
  await expect(print).toBeEnabled();
  await expect(paper.locator('img')).toHaveCount(20);
  const columns = async (): Promise<number> =>
    paper
      .locator('.catalog')
      .evaluate((grid) => getComputedStyle(grid).gridTemplateColumns.split(' ').length);
  expect(await columns()).toBe(4);
  const fresh = page.getByLabel('新作', { exact: true }).nth(1);
  const sameWork = page.getByRole('combobox', { name: '紹介文' }).nth(1);
  await fresh.check();
  await sameWork.selectOption('shared');
  const featured = paper.locator('.work').nth(1);
  await expect(featured).toContainText(intro.introShort);
  const coverBox = await featured.locator('img').boundingBox();
  const badgeBox = await featured.getByText('新作', { exact: true }).boundingBox();
  expect(coverBox && badgeBox && coverBox.x + coverBox.width <= badgeBox.x).toBe(true);
  await expect(print).toBeEnabled();
  await sameWork.selectOption('');
  await expect(featured).not.toContainText('風に踊る旋律');
  await expect(featured).not.toContainText(intro.introShort);
  for (const i of [19, 18, 17, 16, 15]) await include.nth(i).uncheck();
  await expect(print).toBeEnabled();
  await expect(paper.locator('img')).toHaveCount(15);
  expect(await columns()).toBe(3);
  const source = page.getByRole('combobox', { name: '紹介文' }).first();
  await source.selectOption({ label: '見出しなし 試験用の短文' });
  await expect(paper).toContainText('試験用の短文');
  await expect(paper).not.toContainText('見出しなし');
  await source.selectOption('shared');
  await page.getByRole('button', { name: '上へ', exact: true }).nth(1).click();
  await expect(paper.getByRole('heading').nth(1)).toHaveText('作品1');
  await expect(paper.locator('.work').first().getByText('新作', { exact: true })).toBeVisible();
  await expect(paper.getByText(intro.introShort)).toHaveCount(1);
  await page.route(api, (route) =>
    route.fulfill({
      json: {
        ...data,
        revision: 2,
        lines: lines.map((line) => ({ ...line, amount: 800, intros: [] })),
      },
    }),
  );
  await print.click();
  await expect(page.getByRole('alert')).toContainText('元情報が変わりました');
  const body = page.locator('body');
  expect(await body.getAttribute('data-printed')).toBeNull();
  await expect(paper).not.toContainText(intro.introShort);
  await expect(paper.getByText('¥800')).toHaveCount(15);
  await print.click();
  await expect(body).toHaveAttribute('data-printed', (await paper.textContent()) ?? 'missing');
  const stalled = '**/assets/menu-stalled.svg';
  await page.route(stalled, () => undefined);
  const changed = lines.map((line, index) =>
    index === 2 ? { ...line, coverImageUrl: '/assets/menu-stalled.svg' } : line,
  );
  await page.route(api, (route) =>
    route.fulfill({ json: { ...data, revision: 3, lines: changed } }),
  );
  const refresh = page.getByRole('button', { name: '再取得', exact: true });
  const waiting = page.waitForRequest(stalled);
  await refresh.click();
  await waiting;
  await body.evaluate((element) => {
    delete element.dataset['printed'];
  });
  await print.click();
  await page.getByRole('button', { name: '印刷を中止' }).click();
  await expect(page.getByRole('alert')).toContainText('印刷を中止しました');
  await expect(refresh).toBeEnabled();
  await expect(page.getByLabel('新作', { exact: true }).first()).toBeChecked();
  expect(await body.getAttribute('data-printed')).toBeNull();
  await page.getByLabel('掲載', { exact: true }).nth(2).uncheck();
  await expect(paper.getByRole('heading').nth(1)).toHaveText('作品1');
  await expect(paper.locator('.work').first().getByText('新作', { exact: true })).toBeVisible();
  await print.click();
  await expect(body).toHaveAttribute('data-printed', (await paper.textContent()) ?? 'missing');
  await page.unroute(stalled);
  await page.route(api, (route) => route.fulfill({ json: data }));
  await page.reload();
  await expect(page.getByText(/A4縦1枚に収まりません/u)).toBeVisible();
  await expect(paper).not.toContainText('新作');
});

test('作品に原作を追加し、先頭の分類とひとことをまとめて保存する', async ({ page }) => {
  const album = 'profile-test';
  const api = '**/api/v1/albums/' + album + '/profile';
  await page.route('**/api/v1/admin/albums/' + album + '/profile', (route) =>
    route.fulfill({
      json: {
        revision: 3,
        title: '分類を編集する作品',
        caption: '',
        classifications: [],
        sources: ['連作A'],
      },
    }),
  );
  await page.route(api, (route) => route.fulfill({ json: { revision: 4 } }));
  await page.route(api, (route) => route.fulfill({ status: 401 }), { times: 1 });
  await page.goto(`${stack.adminBaseUrl}/albums/profile/?albumId=${album}`);
  await page.getByLabel('管理APIの鍵').fill(stack.adminApiKey);
  await page.getByRole('button', { name: '開く', exact: true }).click();
  await page.getByLabel('ひとこと', { exact: true }).fill('二重奏です');
  const save = page.getByRole('button', { name: '保存', exact: true });
  await page.getByLabel('原作・シリーズ名').fill('連作A');
  await expect(save).toBeDisabled();
  await page.getByRole('button', { name: 'アレンジを追加' }).click();
  const trad = page.getByRole('button', { name: 'トラッドを追加' });
  await trad.click();
  await expect(trad).toBeDisabled();
  await page.getByRole('button', { name: '上へ' }).nth(1).click();
  await save.click();
  await page.getByLabel('管理APIの鍵').fill(stack.adminApiKey);
  await page.getByRole('button', { name: '開く', exact: true }).click();
  await expect(page.getByLabel('ひとこと', { exact: true })).toHaveValue('二重奏です');
  const sent = page.waitForRequest(api);
  await save.click();
  expect((await sent).postDataJSON()).toEqual({
    expectedRevision: 3,
    caption: '二重奏です',
    classifications: [{ kind: 'TRAD' }, { kind: 'ARRANGEMENT', source: '連作A' }],
  });
  await expect(page.getByText(/保存しました。開いているお品書き/u)).toBeVisible();
});
