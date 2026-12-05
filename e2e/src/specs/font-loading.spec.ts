import { EventEmitter, once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';

import type { Page } from '@playwright/test';

import { siteContent } from '../support/build-fixtures.ts';
import { stack } from '../support/config.ts';
import { capture, captureWhileCovered } from '../support/evidence.ts';
import { expect, test } from '../support/fixtures.ts';

/**
 * 書体が届くまでの覆い（#361）。
 *
 * <p>
 * 公開サイトは書体を外部から読み込む（#341）。届いた瞬間に字面が入れ替わるのを見せないため、それまで
 * 地の色で覆う。ここで見るのは**覆いが出ること**と、**届かなくても内容へ辿り着けること**の両方で、
 * 後者が崩れると画面が永久に塞がる。
 * </p>
 *
 * <p>
 * 覆いが長引いたときは印を出す。地の色だけの画面は壊れた画面と見分けが付かないため。印そのものも、
 * 出る時機（遅らせること）とあわせて見る。
 * </p>
 */

/** 書体の定義（stylesheet）の取得元 */
const FONT_STYLESHEET = '**://fonts.googleapis.com/**';

/**
 * 書体の実体（フォントファイル）の取得元。
 *
 * 定義の到着後に、この実体を待つ経路も独立して検査する。
 */
const FONT_FILE = '**://fonts.gstatic.com/**';

/** 覆いの要素。実装が持つクラスで指す（見た目そのものを検査するため） */
const COVER = '.font-loading-cover';

/**
 * 印が出るまでの間を、画面から読む。
 *
 * 数をここへ写すと、片方だけ変えたときに検査が意味を失う。出所は `public.css` の
 * `--font-loading-hint-delay` ひとつにする。
 */
const hintDelayMsOf = async (page: Page): Promise<number> => {
  const declared = await page
    .locator(COVER)
    .evaluate((cover) =>
      getComputedStyle(cover).getPropertyValue('--font-loading-hint-delay').trim(),
    );

  /*
   * 単位は両方を読む。CSS は最小化されて配られるため、`600ms` と書いても `.6s` で届く。`ms` を先に
   * 見るのは、`s` で終わる文字列に `ms` も含まれるため。
   */
  return declared.endsWith('ms')
    ? Number.parseFloat(declared)
    : declared.endsWith('s')
      ? Number.parseFloat(declared) * MS_IN_SECOND
      : Promise.reject(new Error(`印の遅延を時間として読めません: ${declared}`));
};

const MS_IN_SECOND = 1_000;

/** 印の濃さ。印そのものは擬似要素のため、要素としては指せない */
const hintOpacityOf = async (page: Page): Promise<number> =>
  page
    .locator(COVER)
    .evaluate((cover) => Number.parseFloat(getComputedStyle(cover, '::after').opacity));

/** 印が出る前に見に行く時点。遅延のどれだけ手前で見るか */
const BEFORE_HINT_RATIO = 0.5;

/** 応答を返さない取得元。要求は保留のまま残り、覆いが外れる契機は画面側の上限だけになる */
const stall = (): Promise<never> => new Promise(() => undefined);

/**
 * 届く側を見るときの遅れ。
 *
 * 覆いが出ている状態を観測できるだけの間を置き、画面側の上限（3秒）には遠く届かない長さにする。
 */
const SLOW_FONT_MS = 1_000;

/**
 * 取得元へ届かないと分かってから内容が出るまでに許す時間。
 *
 * 画面側の上限（3秒）より**短く**する。上限まで待って外れたのでは、失敗を見て外す経路が死んでいても
 * この検査を通ってしまう。
 */
const BEFORE_CAP_MS = 2_000;

/**
 * 上限を越えさせるために進める時間。
 *
 * 画面側の上限（3秒）より**長く**する。上限そのものの値は画面の中に閉じていて読めないため、外から
 * 越えたと言える大きさを置く。上限を少し延ばしても通り、**取り去ると通らない**。
 */
const BEYOND_CAP_MS = 10_000;

test.describe('書体が届くまでの覆い', () => {
  test('届くまでは覆い、長引けば印を出す', async ({ page }) => {
    /* 観測中に実時間の上限で覆いが外れないよう、JSの時計を移動前に止める。 */
    await page.clock.install({ time: 0 });
    await page.clock.pauseAt(MS_IN_SECOND);
    await page.route(FONT_FILE, stall);

    /*
     * 読み込みの完了を待たずに返す。既定（`load`）で待つと、保留にした取得元をそのまま待ち続ける。
     */
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    /* 覆いが出ている。下の内容は透けない */
    await expect(page.locator(COVER)).toBeVisible();

    /*
     * 印は最初から出ているわけではない。すぐ外れる読み込みで印だけが目に残るのを避けるため遅らせる。
     * CSSの時計はJSの時計とは別なので、実際のアニメーションを止めて経過時刻を指定する。
     * DOM取得やCIの処理待ちを遅延時間に加算しない。濃さやkeyframe、遅延の値は変更しない。
     */
    const hintDelayMs = await hintDelayMsOf(page);
    expect(hintDelayMs).toBeGreaterThan(0);
    const appear = await page
      .locator(COVER)
      .evaluateHandle(
        (cover) =>
          cover
            .getAnimations({ subtree: true })
            .find(
              (animation) =>
                animation instanceof CSSAnimation &&
                animation.animationName === 'font-loading-hint-appear',
            ) ?? Promise.reject(new Error('印を表示するCSSアニメーションがありません')),
      );
    const timing = await appear.evaluate((animation) => {
      animation.pause();
      return animation.effect?.getTiming();
    });
    expect(timing?.delay).toBe(hintDelayMs);
    expect(Number(timing?.duration)).toBeGreaterThan(0);
    await appear.evaluate((animation, time) => {
      animation.currentTime = time;
    }, hintDelayMs * BEFORE_HINT_RATIO);
    expect(await hintOpacityOf(page)).toBe(0);

    /*
     * 長引けば印が出る。地の色だけの画面は壊れた画面と見分けが付かず、そのまま離脱する理由になる。
     * 証跡はこの状態で撮る。
     */
    await appear.evaluate(
      (animation, time) => {
        animation.currentTime = time;
      },
      hintDelayMs + Number(timing?.duration),
    );
    expect(await hintOpacityOf(page)).toBeGreaterThan(0);
    await captureWhileCovered(page, '01a-font-loading-cover');
    await expect(page.locator(COVER)).toBeVisible();

    await page.unroute(FONT_FILE);
  });

  test('応答が返らなくても、上限で覆いを外して内容を見せる', async ({ page }) => {
    /*
     * 時計を差し替えて進める。実時間で上限を待つと、上限を延ばしたぶんだけ実行が延びる。
     * 取得を保留にしたままなので、覆いが外れる契機は画面側の上限しか残らない。
     */
    await page.clock.install();
    await page.route(FONT_FILE, stall);

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator(COVER)).toBeVisible();

    await page.clock.fastForward(BEYOND_CAP_MS);

    /*
     * **上限が無いとここで止まる。** 応答が返らない回線からでも内容へ辿り着けることが #361 の
     * 安全側の核で、失敗系の2件（取得が失敗したと分かる経路）では代わりにならない。
     */
    await expect(page.locator(COVER)).toBeHidden();
    await expect(page.getByRole('heading', { level: 1, name: siteContent.name })).toBeVisible();

    await page.unroute(FONT_FILE);
  });

  test('書体の定義が無応答でも、描画を止めず上限で内容を見せる', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.clock.install();
    await page.route(FONT_STYLESHEET, stall);

    /* CSS自体を待つ。描画を止めるstylesheetのままならDOMContentLoadedにも到達しない。 */
    await page.goto('/', { waitUntil: 'domcontentloaded', timeout: BEFORE_CAP_MS });
    await expect(page.locator(COVER)).toBeVisible();
    await page.clock.fastForward(BEYOND_CAP_MS);
    await expect(page.locator(COVER)).toBeHidden();
    await expect(page.getByRole('heading', { level: 1, name: siteContent.name })).toBeVisible();
    await capture(page, '01c-font-stylesheet-stalled');

    await page.unroute(FONT_STYLESHEET);
  });

  test('上限後に定義が届けば、覆いを戻さず書体を使う', async ({ page }) => {
    const pending = new EventEmitter();
    const released = once(pending, 'release');
    await page.clock.install();
    await page.route(FONT_STYLESHEET, async (route) => {
      await released;
      await route.fallback();
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator(COVER)).toBeVisible();
    await page.clock.fastForward(BEYOND_CAP_MS);
    await expect(page.locator(COVER)).toBeHidden();

    pending.emit('release');
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const faces = await document.fonts.load('1em "Klee One"', 'ABあいう');
          return faces.length > 0 && faces.every((face) => face.status === 'loaded');
        }),
      )
      .toBe(true);
    await expect(page.locator(COVER)).toBeHidden();
    await expect(page.getByRole('heading', { level: 1, name: siteContent.name })).toBeVisible();
  });

  test('届けば外し、内容を見せる', async ({ page }) => {
    await page.route(FONT_FILE, async (route) => {
      await delay(SLOW_FONT_MS);
      await route.fallback();
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });

    /* 覆われた状態から外れるまでを続けて見る。最初から外れていたのでは、覆いが出たことにならない */
    await expect(page.locator(COVER)).toBeVisible();
    await expect(page.locator(COVER)).toBeHidden({ timeout: BEFORE_CAP_MS });
    /* 上限や取得失敗で外れただけでは成功にしない。実ファイルをブラウザが読み込んだことも確認する。 */
    expect(
      await page.evaluate(async () => {
        const faces = await document.fonts.load('1em "Klee One"', 'ABあいう');
        return faces.length > 0 && faces.every((face) => face.status === 'loaded');
      }),
    ).toBe(true);
    await expect(page.getByRole('heading', { level: 1, name: siteContent.name })).toBeVisible();
    await capture(page, '01b-font-loading-uncovered');

    await page.unroute(FONT_FILE);
  });

  test('書体の実体が届かないと分かれば、待たずに内容を見せる', async ({ page }) => {
    /* 応答を差し替えるのではなくネットワークの側で塞ぐ */
    await page.route(FONT_FILE, (route) => route.abort());

    await page.goto('/', { waitUntil: 'domcontentloaded' });

    /*
     * 取得に失敗しても覆いは外れる。外れないと、取得元へ届かない回線から内容へ一切辿り着けなくなる。
     */
    await expect(page.locator(COVER)).toBeHidden({ timeout: BEFORE_CAP_MS });
    await expect(page.getByRole('heading', { level: 1, name: siteContent.name })).toBeVisible();

    await page.unroute(FONT_FILE);
  });

  ['即時', 'DOMContentLoaded後'].forEach((arrival) => {
    test(`書体の定義が404（${arrival}）なら、有効化も再要求もせず読み込みを終える`, async ({
      page,
    }) => {
      const pending = new EventEmitter();
      const released = once(pending, 'release');
      const requests: string[] = [];
      await page.route(FONT_STYLESHEET, async (route) => {
        requests.push(route.request().url());
        await (arrival === '即時' ? Promise.resolve() : released);
        await (requests.length === 1
          ? route.fulfill({ status: 404, contentType: 'text/css', body: '' })
          : stall());
      });

      await page.goto('/', { waitUntil: 'domcontentloaded' });
      pending.emit('release');
      await page.waitForLoadState('load', { timeout: BEFORE_CAP_MS });
      await expect(page.locator(COVER)).toBeHidden({ timeout: BEFORE_CAP_MS });
      await expect(page.getByRole('heading', { level: 1, name: siteContent.name })).toBeVisible();
      await expect(page.locator('link[data-font-stylesheet]')).toHaveAttribute('media', 'not all');
      expect(requests).toHaveLength(1);
      await page.unroute(FONT_STYLESHEET);
    });
  });

  test('書体の定義が届かないと分かれば、待たずに内容を見せる', async ({ page }) => {
    /* 実体を要求する前の段階で失敗する経路。stylesheet が届かなければ書体の面そのものが登録されない */
    await page.route(FONT_STYLESHEET, (route) => route.abort());

    await page.goto('/', { waitUntil: 'domcontentloaded' });

    await expect(page.locator(COVER)).toBeHidden({ timeout: BEFORE_CAP_MS });
    await expect(page.getByRole('heading', { level: 1, name: siteContent.name })).toBeVisible();

    await page.unroute(FONT_STYLESHEET);
  });
});

test.describe('書体を読み込まない画面', () => {
  test('管理画面は覆いを持たない', async ({ page }) => {
    /*
     * 管理画面は OS の標準に委ねる（#341）。覆う対象が無いため、覆いの要素そのものを持たない——
     * 持たせると、書体を読み込まない画面が理由なく塞がる。
     */
    await page.goto(stack.adminBaseUrl);

    await expect(page.locator(COVER)).toHaveCount(0);
  });
});

test.describe('JavaScriptが動かない公開画面', () => {
  test.use({ javaScriptEnabled: false });

  test('書体の定義が無応答でも、覆わず内容を表示する', async ({ page }) => {
    await page.route(FONT_STYLESHEET, stall);
    await page.goto('/', { waitUntil: 'domcontentloaded', timeout: BEFORE_CAP_MS });
    await expect(page.locator(COVER)).toBeHidden();
    await expect(page.getByRole('heading', { level: 1, name: siteContent.name })).toBeVisible();
    await page.unroute(FONT_STYLESHEET);
  });
});
