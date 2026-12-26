import type { Locator, Page } from '@playwright/test';

import { deleteAlbum, renameArticleOutsideTheScreen } from '../support/admin-api.ts';
import { deleteScratchAlbums, seedScratchAlbumDetail } from '../support/scratch-albums.ts';
import { revokeBrowserSession } from '../support/admin-sessions.ts';
import { albumArticle, showcase } from '../support/build-fixtures.ts';
import { stack } from '../support/config.ts';
import { capture, captureFocused, captureWhole, clickWithEvidence } from '../support/evidence.ts';
import { expect, test } from '../support/fixtures.ts';
import {
  deleteScratchArticles,
  scratchTitlePrefix,
  seedScratchArticle,
} from '../support/scratch-articles.ts';

/**
 * 管理画面の記事の新規作成・編集（#309）のジャーニー。
 *
 * 作品の編集と違い、保存しても画面を離れない。保存のたびに保存後の世代を持ち直して、そのまま続けて
 * 直せることを見る。
 *
 * 文言は画面の実装が持つため、シナリオ側に置く。
 */

/** 画面の所在 */
const ARTICLE_LIST_URL = `${stack.adminBaseUrl}/articles`;
const NEW_ARTICLE_URL = `${stack.adminBaseUrl}/articles/new`;
const EDIT_ARTICLE_URL = `${stack.adminBaseUrl}/articles/edit`;

/** 鍵の入力欄のラベルと、鍵を送る操作 */
const API_KEY_LABEL = '管理APIの鍵';
const OPEN_LABEL = '開く';

/** 受け付けられない鍵 */
const WRONG_API_KEY = 'e2e-wrong-key';

/** 入力欄のラベル。`本文` は `本文の形式` の一部に当たるため、完全一致で指す */
const TYPE_LABEL = '種別';
const TITLE_LABEL = 'タイトル';
const INTRO_SHORT_LABEL = 'ショート紹介文';
const BODY_LABEL = '本文';
const BODY_FORMAT_LABEL = '本文の形式';

/** 保存の操作と、その結果 */
const CREATE_LABEL = '作成する';
const SAVE_LABEL = '保存する';
const SAVED_NOTICE = '保存しました。';

/** 一覧に置く操作 */
const EDIT_LABEL = '編集する';
const NEW_ARTICLE_LABEL = '記事を追加する';

/** 鍵を入れ直しても入力を抱えていることを伝える文言 */
const PENDING_NOTICE = '入力した内容は保持しています。鍵を入れ直すと、続けて保存できます。';

/** 競合したときの見出しと復帰の操作 */
const CONFLICT_HEADING = '編集を始めた後に、別の操作がこの記事を保存しています';
const RELOAD_LABEL = '最新を読み込む';

/** タグの区画。付け外しは本文の保存と別の経路のため、操作も文言も分かれている */
const TAG_SELECT_LABEL = '付けるタグ';
const TAG_ADD_LABEL = '付ける';
const TAG_REMOVE_LABEL = '外す';
const NO_TAGS_TEXT = 'タグは付いていません。';
const TAGS_NEED_ARTICLE_TEXT = '記事を作成すると、タグを付けられます。';

/** 付いているタグの一覧 */
const attachedTagsOf = (page: Page): Locator => page.locator('[data-tags="attached"]');

/** タグの候補だけを断らせる経路。記事の読み込み（`/api/v1/admin/articles/*`）とは分ける */
const ARTICLE_TAGS_API = `${stack.backendBaseUrl}/api/v1/admin/article-tags`;

/** 参照する作品の区画。タグと同じく、本文の保存とは別の操作 */
const ALBUM_SEARCH_BY_LABEL = '探す項目';
const ALBUM_SEARCH_KEYWORD_LABEL = '探す語';
const ALBUM_SEARCH_LABEL = '探す';
const ALBUM_LINK_LABEL = '参照する';
const ALBUM_UNLINK_LABEL = '参照を外す';
const NO_ALBUM_TEXT = '作品を参照していません。';
const ALBUM_NEEDS_ARTICLE_TEXT = '記事を作成すると、作品を参照できます。';

/** 種別を変えると参照が落ちることの確認 */
const ALBUM_DROP_TITLE = 'この記事は作品を参照しています';
const ALBUM_DROP_CONFIRM_LABEL = 'このまま保存する';
const CANCEL_LABEL = 'やめる';

/** 参照している作品と、探した候補 */
const linkedAlbumOf = (page: Page): Locator => page.locator('[data-album="linked"]');
const albumCandidatesOf = (page: Page): Locator => page.locator('[data-album="candidates"]');

const chooseNewWork = async (page: Page): Promise<void> => {
  await page.getByLabel(TYPE_LABEL).selectOption('EVENT');
  await page.getByLabel('新譜・新刊あり', { exact: true }).check();
};

/** 新譜・新刊ありで保存してから作品の参照を編集する。 */
const openAlbumArticle = async (page: Page, articleId: string): Promise<void> => {
  await page.goto(`${EDIT_ARTICLE_URL}?articleId=${articleId}`);
  await page.getByLabel(API_KEY_LABEL).fill(stack.adminApiKey);
  await page.getByRole('button', { name: OPEN_LABEL }).click();

  await chooseNewWork(page);
  await page.getByRole('button', { name: SAVE_LABEL }).click();
  await expect(page.getByText(SAVED_NOTICE)).toBeVisible();
};

/** 本文のプレビュー。形式によって描き方が変わるため、区画を分けて指す */
const markdownPreviewOf = (page: Page): Locator =>
  page
    .frameLocator('iframe[title="公開記事のプレビュー"]')
    .locator('[data-article-body] .prose-body');
const plainPreviewOf = (page: Page): Locator =>
  page
    .frameLocator('iframe[title="公開記事のプレビュー"]')
    .locator('[data-article-body] p.whitespace-pre-wrap');

/** 記法を確かめるための本文。投入した値をそのまま期待値に使う */
const MARKDOWN_BODY = {
  heading: 'プレビューの見出し',
  bullets: ['ひとつめ', 'ふたつめ'],
  emphasis: '強調',
} as const;

const markdownBodyText = [
  `## ${MARKDOWN_BODY.heading}`,
  '',
  `- ${MARKDOWN_BODY.bullets[0]}`,
  `- ${MARKDOWN_BODY.bullets[1]}`,
  '',
  `**${MARKDOWN_BODY.emphasis}**`,
  '',
].join('\n');

/** 管理向けの記事詳細。読み込みだけを断らせるために、保存の経路と分ける */
const ARTICLE_DETAIL_API = `${stack.backendBaseUrl}/api/v1/admin/articles/*`;

/** 欄を位置で指す。エラーは欄の中に出る */
const fieldOf = (page: Page, path: string): Locator => page.locator(`[data-field="${path}"]`);

/** タイトルで一覧の行を指す */
const rowOf = (page: Page, title: string): Locator =>
  page.getByRole('row').filter({ hasText: title });

/**
 * 作成の後に経路へ入る対象。
 *
 * 作成できた時点で、画面はその記事の編集を指す。画面の外からその記事を動かすシナリオが対象を知る
 * 手立ては経路しかない（作成の応答はシナリオから見えない）。
 */
const createdArticleId = (page: Page): string => {
  const articleId = new URL(page.url()).searchParams.get('articleId');

  return (
    articleId ??
    (() => {
      throw new Error(`作成した後の経路に articleId がありません: ${page.url()}`);
    })()
  );
};

/** 鍵を入れて、その画面が開いた状態にする */
const openWithKey = async (page: Page, url: string): Promise<void> => {
  await page.goto(url);
  await page.getByLabel(API_KEY_LABEL).fill(stack.adminApiKey);
  await page.getByRole('button', { name: OPEN_LABEL }).click();
};

/* 検査の中で作った記事を残さない。残ると次回の組み立てに混ざり、公開サイトの母集団の前提を壊す */
test.afterEach(deleteScratchArticles);

test('頒布機会の参照は本文と別に反映し、競合時は入力と参照を保つ', async ({ page }) => {
  const article = await seedScratchArticle('頒布参照');
  const name = `通販 ${article.articleId}`;
  await openWithKey(page, `${stack.adminBaseUrl}/distributions`);
  await page.getByRole('link', { name: '頒布機会を登録', exact: true }).click();
  await page.getByLabel('頒布機会名', { exact: true }).fill(name);
  await page.getByLabel('経路', { exact: true }).fill('通販');
  await page.getByRole('button', { name: '草案を登録', exact: true }).click();
  await expect(page).toHaveURL(/distributionId=/u);

  await page.goto(`${EDIT_ARTICLE_URL}?articleId=${article.articleId}`);
  const title = page.getByLabel(TITLE_LABEL);
  const linked = page.getByRole('list', { name: '参照中の頒布機会' });
  const remove = linked.getByRole('button', { name: '参照を外す' });
  const alternate = `${article.title} 別の操作`;
  await title.fill('入力中');
  await page.getByRole('button', { name: '頒布機会を探す' }).click();
  await page
    .getByRole('list', { name: '頒布機会の候補' })
    .getByRole('listitem')
    .filter({ hasText: name })
    .getByRole('button', { name: 'この記事で参照する' })
    .click();
  await expect(linked).toContainText(name);
  await expect(title).toHaveValue('入力中');
  await page.reload();
  await expect(title).toHaveValue(article.title);
  await page.getByRole('button', { name: '退避した入力を復元する' }).click();
  await expect(title).toHaveValue('入力中');
  await expect(linked).toContainText(name);
  await title.fill('未保存');
  await renameArticleOutsideTheScreen(article.articleId, alternate);
  await remove.click();
  await expect(page.getByText(CONFLICT_HEADING)).toBeVisible();
  await expect(title).toHaveValue('未保存');
  await expect(linked).toContainText(name);
  await page.getByRole('button', { name: RELOAD_LABEL }).click();
  await expect(title).toHaveValue(alternate);
  await remove.click();
  await expect(remove).toHaveCount(0);
  await title.fill(article.title);
  await page.getByRole('button', { name: SAVE_LABEL }).click();
  await expect(page.getByText(SAVED_NOTICE)).toBeVisible();
  await page.reload();
  await expect(title).toHaveValue(article.title);
  await expect(linked.getByRole('listitem')).toHaveCount(0);
});

test.describe('管理画面の記事の編集', () => {
  test('一覧から編集を開くと、登録されている値が入っている', async ({ page }) => {
    const article = await seedScratchArticle('編集');

    await openWithKey(page, ARTICLE_LIST_URL);
    await clickWithEvidence(
      page,
      rowOf(page, article.title).getByRole('link', { name: EDIT_LABEL }),
      '44-admin-article-edit-open',
    );

    await expect(page.getByLabel(TITLE_LABEL)).toHaveValue(article.title);
    await expect(page.getByLabel(INTRO_SHORT_LABEL)).toHaveValue(article.introShort);
    await expect(page.getByLabel(BODY_LABEL, { exact: true })).toHaveValue(article.body);
    await expect(page.getByLabel(TYPE_LABEL)).toHaveValue('NOTE');
    await expect(page.getByLabel(BODY_FORMAT_LABEL)).toHaveValue('PLAIN_TEXT');

    /* 確かめているのはタイトルから本文の形式までで、1画面に収まらない（#369） */
    await captureWhole(page, '45-admin-article-edit-loaded');
  });

  test('検証エラーは、応答が返した位置のとおりに各欄へ出る', async ({ page }) => {
    const article = await seedScratchArticle('検証エラー');

    await page.goto(`${EDIT_ARTICLE_URL}?articleId=${article.articleId}`);
    await page.getByLabel(API_KEY_LABEL).fill(stack.adminApiKey);
    await page.getByRole('button', { name: OPEN_LABEL }).click();

    /* 必須の判定はバックエンドが持つ。画面は同じ規則を持たず、返った位置へ出すだけ */
    await page.getByLabel(TITLE_LABEL).fill('');
    await page.getByRole('button', { name: SAVE_LABEL }).click();

    await expect(fieldOf(page, 'title').getByRole('alert')).toBeVisible();
    await captureFocused(page, fieldOf(page, 'title'), '46-admin-article-field-errors');

    /* 入力は失わない。直す先が入力にあるため、消さずに残す */
    await expect(page.getByLabel(INTRO_SHORT_LABEL)).toHaveValue(article.introShort);
  });

  test('保存しても画面に留まり、続けて直せる', async ({ page }) => {
    const article = await seedScratchArticle('保存して留まる');
    const renamed = `${article.title} 改題`;

    await page.goto(`${EDIT_ARTICLE_URL}?articleId=${article.articleId}`);
    await page.getByLabel(API_KEY_LABEL).fill(stack.adminApiKey);
    await page.getByRole('button', { name: OPEN_LABEL }).click();

    await page.getByLabel(TITLE_LABEL).fill(renamed);
    await clickWithEvidence(
      page,
      page.getByRole('button', { name: SAVE_LABEL }),
      '47-admin-article-save',
    );

    await expect(page.getByText(SAVED_NOTICE)).toBeVisible();
    await expect(page.getByLabel(TITLE_LABEL)).toHaveValue(renamed);

    /* 保存の知らせと、画面に留まって直せる入力の両方が見どころ（#369） */
    await captureWhole(page, '48-admin-article-saved');

    /*
     * 続けてもう一度保存できる。保存後の世代を持ち直していなければ、2回目は競合として断られる（#287）。
     */
    await page.getByLabel(BODY_LABEL, { exact: true }).fill('二度目の本文。');
    await page.getByRole('button', { name: SAVE_LABEL }).click();

    await expect(page.getByText(SAVED_NOTICE)).toBeVisible();

    /* 保存されたことは一覧で見る（画面が持っている値ではなく、引き直した内容で確かめる） */
    await page.goto(ARTICLE_LIST_URL);
    await expect(rowOf(page, renamed)).toBeVisible();
  });

  test('編集中に別の操作が保存していたら、入力を保ったまま競合を伝える', async ({ page }) => {
    const article = await seedScratchArticle('競合');

    await page.goto(`${EDIT_ARTICLE_URL}?articleId=${article.articleId}`);
    await page.getByLabel(API_KEY_LABEL).fill(stack.adminApiKey);
    await page.getByRole('button', { name: OPEN_LABEL }).click();
    await expect(page.getByLabel(TITLE_LABEL)).toHaveValue(article.title);

    /* 画面を開いたまま、別の経路が保存する。これで画面が持つ世代は古くなる */
    await renameArticleOutsideTheScreen(article.articleId, `${article.title} 別の保存`);

    await page.getByLabel(TITLE_LABEL).fill(`${article.title} こちらの編集`);
    await page.getByRole('button', { name: SAVE_LABEL }).click();

    await expect(page.getByText(CONFLICT_HEADING)).toBeVisible();
    await expect(page.getByLabel(TITLE_LABEL)).toHaveValue(`${article.title} こちらの編集`);

    /* 競合の伝え方と、保たれた入力の両方が見どころ（#369） */
    await captureWhole(page, '51-admin-article-conflicted');

    /* 読み直すと、保存されている内容へ置き換わる（古い値を自動で再送しない） */
    await page.getByRole('button', { name: RELOAD_LABEL }).click();
    await expect(page.getByLabel(TITLE_LABEL)).toHaveValue(`${article.title} 別の保存`);
  });

  test('対象を指定せずに編集を開くと、対象が無いと言う', async ({ page }) => {
    await openWithKey(page, EDIT_ARTICLE_URL);

    await expect(page.getByRole('alert')).toContainText('編集する記事が指定されていません。');
  });
});

test.describe('管理画面の記事の追加', () => {
  test('必須を入れて作成すると、そのまま続けて編集できる', async ({ page }) => {
    const title = `${scratchTitlePrefix()} 画面から追加 ${String(Date.now())}`;

    await openWithKey(page, ARTICLE_LIST_URL);
    await clickWithEvidence(
      page,
      page.getByRole('link', { name: NEW_ARTICLE_LABEL }),
      '52-admin-article-new-open',
    );

    await page.getByLabel(TITLE_LABEL).fill(title);
    await page.getByLabel(INTRO_SHORT_LABEL).fill('画面から追加した記事のショート紹介文。');
    await clickWithEvidence(
      page,
      page.getByRole('button', { name: CREATE_LABEL }),
      '53-admin-article-create',
    );

    await expect(page.getByText(SAVED_NOTICE)).toBeVisible();

    /* 作成の後は更新になる。文言も、経路もその記事のものへ変わる */
    await expect(page.getByRole('button', { name: SAVE_LABEL })).toBeVisible();
    await expect(page).toHaveURL(/articleId=/u);

    /* 作成の後が更新になっていることは、知らせと操作の文言の両方で見る（#369） */
    await captureWhole(page, '54-admin-article-created');

    /* 続けて直して保存できる（作成の後に世代を持ち直している） */
    await page.getByLabel(BODY_LABEL, { exact: true }).fill('作成の直後に書いた本文。');
    await page.getByRole('button', { name: SAVE_LABEL }).click();
    await expect(page.getByText(SAVED_NOTICE)).toBeVisible();

    await page.goto(ARTICLE_LIST_URL);
    await expect(rowOf(page, title)).toBeVisible();
  });

  test('鍵が断られても入力は残り、入れ直せば続けて作成できる', async ({ page }) => {
    const title = `${scratchTitlePrefix()} 鍵を入れ直して追加 ${String(Date.now())}`;

    /* 認証後にサーバーで失効しても、保存前に書いた入力を再認証へ引き継ぐ。 */
    await page.goto(NEW_ARTICLE_URL);
    await page.getByLabel(API_KEY_LABEL).fill(stack.adminApiKey);
    await page.getByRole('button', { name: OPEN_LABEL }).click();

    await page.getByLabel(TITLE_LABEL).fill(title);
    await page.getByLabel(BODY_LABEL, { exact: true }).fill('鍵を入れ直しても残る本文。');
    await revokeBrowserSession(page);
    await page.getByRole('button', { name: CREATE_LABEL }).click();

    await expect(page.getByLabel(API_KEY_LABEL)).toBeVisible();
    await expect(page.getByText(PENDING_NOTICE)).toBeVisible();

    await page.getByLabel(API_KEY_LABEL).fill(stack.adminApiKey);
    await page.getByRole('button', { name: OPEN_LABEL }).click();

    /* 書いた内容がそのまま戻る（読み直しも初期化もしない） */
    await expect(page.getByLabel(TITLE_LABEL)).toHaveValue(title);
    await expect(page.getByLabel(BODY_LABEL, { exact: true })).toHaveValue(
      '鍵を入れ直しても残る本文。',
    );

    await page.getByRole('button', { name: CREATE_LABEL }).click();
    await expect(page.getByText(SAVED_NOTICE)).toBeVisible();
  });

  test('必須を入れずに作成すると、その欄にエラーが出る', async ({ page }) => {
    await openWithKey(page, NEW_ARTICLE_URL);

    await page.getByRole('button', { name: CREATE_LABEL }).click();

    await expect(fieldOf(page, 'title').getByRole('alert')).toBeVisible();
  });

  test('作成した後に競合しても、読み直す先は作った記事である', async ({ page }) => {
    const title = `${scratchTitlePrefix()} 作成後の競合 ${String(Date.now())}`;

    await openWithKey(page, NEW_ARTICLE_URL);
    await page.getByLabel(TITLE_LABEL).fill(title);
    await page.getByRole('button', { name: CREATE_LABEL }).click();
    await expect(page.getByText(SAVED_NOTICE)).toBeVisible();

    /* 作成の後も同じ画面に留まっている。この状態で、別の経路がその記事を保存する */
    await renameArticleOutsideTheScreen(createdArticleId(page), `${title} 別の保存`);

    await page.getByLabel(TITLE_LABEL).fill(`${title} こちらの編集`);
    await page.getByRole('button', { name: SAVE_LABEL }).click();
    await expect(page.getByText(CONFLICT_HEADING)).toBeVisible();

    await clickWithEvidence(
      page,
      page.getByRole('button', { name: RELOAD_LABEL }),
      '55-admin-article-created-conflict-reload',
    );

    /*
     * 読み直す先は作った記事で、新規作成の画面ではない。空の新規作成へ戻すと、そのまま保存した人が
     * 同じ内容の記事をもう1件作ることになる。
     */
    await expect(page.getByLabel(TITLE_LABEL)).toHaveValue(`${title} 別の保存`);
    await expect(page.getByRole('button', { name: SAVE_LABEL })).toBeVisible();
  });

  test('読み直しが鍵で止まっても、入れ直せば作った記事が読み込まれる', async ({ page }) => {
    const title = `${scratchTitlePrefix()} 読み直しの再認証 ${String(Date.now())}`;

    await openWithKey(page, NEW_ARTICLE_URL);
    await page.getByLabel(TITLE_LABEL).fill(title);
    await page.getByRole('button', { name: CREATE_LABEL }).click();
    await expect(page.getByText(SAVED_NOTICE)).toBeVisible();

    await renameArticleOutsideTheScreen(createdArticleId(page), `${title} 別の保存`);

    await page.getByLabel(TITLE_LABEL).fill(`${title} こちらの編集`);
    await page.getByRole('button', { name: SAVE_LABEL }).click();
    await expect(page.getByText(CONFLICT_HEADING)).toBeVisible();

    /*
     * 読み直しだけを断らせる。鍵だけを受け付けられないものへ差し替えて送り、応答はバックエンドに
     * 返させる（#164 の「APIのモックはしない」）。
     */
    await page.route(ARTICLE_DETAIL_API, (route) =>
      route.continue({
        headers: { ...route.request().headers(), authorization: `Bearer ${WRONG_API_KEY}` },
      }),
    );
    await page.getByRole('button', { name: RELOAD_LABEL }).click();

    await expect(page.getByLabel(API_KEY_LABEL)).toBeVisible();
    await page.unroute(ARTICLE_DETAIL_API);

    /*
     * 断られたのは読み込みで、画面の開き方ではない。鍵を入れ直したら、続きはその記事の読み直しになる
     * （新規作成として開いた画面でも、空の入力へ戻さない）。
     */
    await page.getByLabel(API_KEY_LABEL).fill(stack.adminApiKey);
    await clickWithEvidence(
      page,
      page.getByRole('button', { name: OPEN_LABEL }),
      '56-admin-article-reload-reauth',
    );

    await expect(page.getByLabel(TITLE_LABEL)).toHaveValue(`${title} 別の保存`);
    await expect(page.getByRole('button', { name: SAVE_LABEL })).toBeVisible();
  });
});

/**
 * 本文のプレビュー（#309 / DECISIONS 24）。
 *
 * 描画は公開サイトと同じ共有の関数を通る。ここで見ているのは、その関数が管理画面でも同じ結果を出すこと
 * と、形式によって解釈を変えないことである。保存はしないため、記事は作られない。
 */
/**
 * 記事のタグ（#309 / #120）。
 *
 * 付け外しは本文の保存とは別の経路で、押した時点で反映される。既にある名前から選ぶだけで、同名かどうかの
 * 判定はバックエンドが持つ（DECISIONS 23）。
 */
test.describe('管理画面の記事のタグ', () => {
  test('既存のタグを選んで付け、外せる', async ({ page }) => {
    const article = await seedScratchArticle('タグ');

    await page.goto(`${EDIT_ARTICLE_URL}?articleId=${article.articleId}`);
    await page.getByLabel(API_KEY_LABEL).fill(stack.adminApiKey);
    await page.getByRole('button', { name: OPEN_LABEL }).click();

    await expect(page.getByText(NO_TAGS_TEXT)).toBeVisible();

    /* 候補はシードした記事が持つタグ。名前で選び、画面は同名の判定をしない */
    await page.getByLabel(TAG_SELECT_LABEL).selectOption(albumArticle.tags[0]);
    await clickWithEvidence(
      page,
      page.getByRole('button', { name: TAG_ADD_LABEL }),
      '60-admin-article-tag-add',
    );

    await expect(attachedTagsOf(page)).toContainText(albumArticle.tags[0]);
    await expect(page.frameLocator('iframe').locator('[data-article-header]')).toContainText(
      albumArticle.tags[0],
    );
    await captureFocused(page, attachedTagsOf(page), '61-admin-article-tag-attached');

    /*
     * タグを付けた後も、読み直さずに本体を保存できる。ここで使う世代は記事を開いたとき（タグを付ける前）
     * のもの。タグの付け外しが記事の世代を進める契約なら、ここが競合として断られる（#311）。読み直して
     * から保存すると、読み直しの時点の世代を使うことになり、この契約を検査できない。
     */
    await page.getByLabel(TITLE_LABEL).fill(`${article.title} タグの後`);
    await page.getByRole('button', { name: SAVE_LABEL }).click();
    await expect(page.getByText(SAVED_NOTICE)).toBeVisible();

    /* 保存とタグの付け外しの両方が反映されている。読み直しても両方とも付いたまま */
    await page.reload();
    await expect(page.getByLabel(TITLE_LABEL)).toHaveValue(`${article.title} タグの後`);
    await expect(attachedTagsOf(page)).toContainText(albumArticle.tags[0]);

    await attachedTagsOf(page).getByRole('button', { name: TAG_REMOVE_LABEL }).click();
    await expect(page.getByText(NO_TAGS_TEXT)).toBeVisible();
    await expect(page.frameLocator('iframe').locator('[data-article-header]')).not.toContainText(
      albumArticle.tags[0],
    );
  });

  test('まだ作られていない記事にはタグを付けられない', async ({ page }) => {
    await openWithKey(page, NEW_ARTICLE_URL);

    /* 付ける先が無い。作成の前に選ばせると、押せない操作を出すことになる */
    await expect(page.getByText(TAGS_NEED_ARTICLE_TEXT)).toBeVisible();
    await expect(page.getByLabel(TAG_SELECT_LABEL)).toHaveCount(0);
  });

  test('候補の取得が鍵で断られたら、鍵の入力へ戻る', async ({ page }) => {
    const article = await seedScratchArticle('タグの候補が断られる');

    /*
     * 候補の取得だけを断らせる。記事そのものは読めるため、断られたのがタグの候補だけ、という状況に
     * なる。ここで区画の中に留めると、鍵の入力へ戻れないまま何度読み直しても断られる。
     */
    await page.route(ARTICLE_TAGS_API, (route) =>
      route.continue({
        headers: { ...route.request().headers(), authorization: `Bearer ${WRONG_API_KEY}` },
      }),
    );

    await page.goto(`${EDIT_ARTICLE_URL}?articleId=${article.articleId}`);
    await page.getByLabel(API_KEY_LABEL).fill(stack.adminApiKey);
    await page.getByRole('button', { name: OPEN_LABEL }).click();

    /* 鍵の入力へ戻り、編集中の内容を抱えていることも伝える */
    await expect(page.getByLabel(API_KEY_LABEL)).toBeVisible();
    await expect(page.getByText(PENDING_NOTICE)).toBeVisible();

    await page.unroute(ARTICLE_TAGS_API);
    await page.getByLabel(API_KEY_LABEL).fill(stack.adminApiKey);
    await page.getByRole('button', { name: OPEN_LABEL }).click();

    /* 入力は保ったまま、候補も新しい鍵で引き直せる */
    await expect(page.getByLabel(TITLE_LABEL)).toHaveValue(article.title);
    await expect(page.getByLabel(TAG_SELECT_LABEL)).toBeVisible();

    /* 保たれた入力と、引き直せる候補の両方が見どころ（#369） */
    await captureWhole(page, '62-admin-article-tag-reauth');
  });
});

/**
 * 記事が参照する作品（#309 / #208）。
 *
 * 参照を持てるのは `ALBUM` 種別だけ（DECISIONS 21）。付け外しはタグと同じく本文の保存とは別の経路で、
 * 押した時点で反映される。
 */
test.describe('管理画面の記事の作品参照', () => {
  test.afterEach(deleteScratchAlbums);

  test('3作品の中央を削除した後に失効した参照だけを外し、残りを紹介順で表示する', async ({
    page,
  }) => {
    const article = await seedScratchArticle('複数参照');
    const a = await seedScratchAlbumDetail('最初');
    const b = await seedScratchAlbumDetail('中央');
    const c = await seedScratchAlbumDetail('最後');
    await openAlbumArticle(page, article.articleId);
    const link = async (title: string): Promise<void> => {
      await page.getByLabel(ALBUM_SEARCH_KEYWORD_LABEL).fill(title);
      await page.getByRole('button', { name: ALBUM_SEARCH_LABEL, exact: true }).click();
      await albumCandidatesOf(page).getByRole('button', { name: ALBUM_LINK_LABEL }).click();
      await expect(linkedAlbumOf(page).filter({ hasText: title })).toBeVisible();
    };
    await link(a.title);
    await link(b.title);
    await link(c.title);
    const works = page
      .frameLocator('iframe[title="公開記事のプレビュー"]')
      .locator('[data-public-album]');
    await expect(works).toContainText([a.title, b.title, c.title]);
    const body = page.getByLabel(BODY_LABEL, { exact: true });
    await body.fill('未保存の紹介文');
    await deleteAlbum(b.albumId);
    await page.getByRole('button', { name: '関連情報を更新' }).click();
    await expect(works).toHaveCount(2);
    await expect(works).toContainText([a.title, c.title]);
    await expect(page.getByRole('alert').filter({ hasText: b.albumId })).toBeVisible();
    const previewBody = page
      .frameLocator('iframe[title="公開記事のプレビュー"]')
      .locator('[data-article-body]');
    await expect(previewBody).toContainText('未保存の紹介文');
    await body.fill('続きを編集中');
    await expect(previewBody).toContainText('続きを編集中');
    await page.getByRole('button', { name: SAVE_LABEL }).click();
    await expect(page.getByText(CONFLICT_HEADING)).toBeVisible();
    await expect(body).toHaveValue('続きを編集中');
    await page.getByRole('button', { name: RELOAD_LABEL }).click();
    const lost = linkedAlbumOf(page).filter({ hasText: '削除済み' });
    await expect(lost).toContainText(b.albumId);
    await lost.getByRole('button', { name: ALBUM_UNLINK_LABEL }).click();
    await expect(linkedAlbumOf(page)).toHaveCount(2);
    await page.reload();
    await expect(linkedAlbumOf(page)).toContainText([a.title, c.title]);
    await expect(works).toHaveCount(2);
    await expect(works).toContainText([a.title, c.title]);
    await page.getByLabel(TYPE_LABEL).selectOption('NOTE');
    await page.getByRole('button', { name: SAVE_LABEL }).click();
    await expect(page.getByText(/複数の作品を参照しています/u)).toBeVisible();
    await chooseNewWork(page);
    await page.getByLabel(TITLE_LABEL).fill(`${article.title} 未保存`);
    await renameArticleOutsideTheScreen(article.articleId, `${article.title} 別の保存`);
    await linkedAlbumOf(page)
      .filter({ hasText: a.title })
      .getByRole('button', { name: ALBUM_UNLINK_LABEL })
      .click();
    await expect(page.getByText(CONFLICT_HEADING)).toBeVisible();
    await expect(page.getByLabel(TITLE_LABEL)).toHaveValue(`${article.title} 未保存`);
    await expect(linkedAlbumOf(page)).toHaveCount(2);
    await page.getByRole('button', { name: RELOAD_LABEL }).click();
    await expect(page.getByLabel(TITLE_LABEL)).toHaveValue(`${article.title} 別の保存`);
    await expect(linkedAlbumOf(page)).toContainText([a.title, c.title]);
  });

  test('作品を検索して参照し、外せる', async ({ page }) => {
    const article = await seedScratchArticle('作品参照');

    await openAlbumArticle(page, article.articleId);
    await expect(page.getByText(NO_ALBUM_TEXT)).toBeVisible();

    /* 探すのはタイトルの部分一致。判定はバックエンドが持ち、画面は返った候補を並べるだけ */
    await page.getByLabel(ALBUM_SEARCH_KEYWORD_LABEL).fill(showcase.title);
    await page.getByRole('button', { name: ALBUM_SEARCH_LABEL, exact: true }).click();

    await clickWithEvidence(
      page,
      albumCandidatesOf(page).getByRole('button', { name: ALBUM_LINK_LABEL }).first(),
      '63-admin-article-album-link',
    );

    await expect(linkedAlbumOf(page)).toContainText(showcase.title);
    await expect(page.frameLocator('iframe').locator('[data-public-album]')).toBeVisible();
    await captureFocused(page, linkedAlbumOf(page), '64-admin-article-album-linked');

    /* 保存を挟まずに反映されている。読み直しても参照したまま */
    await page.reload();
    await expect(linkedAlbumOf(page)).toContainText(showcase.title);
    await expect(page.getByLabel(TYPE_LABEL)).toHaveValue('EVENT');
    const newWork = page.getByLabel('新譜・新刊あり', { exact: true });
    await expect(newWork).toBeChecked();
    await newWork.uncheck();
    await page.getByRole('button', { name: SAVE_LABEL }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(ALBUM_DROP_TITLE);
    await dialog.getByRole('button', { name: CANCEL_LABEL }).click();
    await newWork.check();
    await expect(linkedAlbumOf(page)).toContainText(showcase.title);

    await linkedAlbumOf(page).getByRole('button', { name: ALBUM_UNLINK_LABEL }).click();
    await expect(page.getByText(NO_ALBUM_TEXT)).toBeVisible();
    await expect(page.frameLocator('iframe').locator('[data-public-album]')).toHaveCount(0);
  });

  /**
   * revisionの後退（#323）の回帰。
   *
   * <p>
   * 参照の付け外しは記事そのものの世代を進める。GETで世代を取り直す実装だと、間に入った別の保存が
   * あっても付け外しの操作自体は成功してしまい、しかも取り直した世代をそのまま次の条件にするため、
   * 編集中のフォームが古い内容のまま次の保存を通してしまう。ここでは付け外し操作自体が古い世代を
   * 検出して断ることを固定する。
   * </p>
   *
   * <p>
   * 断られたことは、本文保存をもう一度行わなくても、その場で#287の競合UI（入力を保持し「最新を
   * 読み込む」へ導く）へ伝わる必要がある（作品参照自身の409を#287の契約へ接続する）。
   * </p>
   */
  test('編集中に別の操作が保存していたら、作品参照の操作も競合として断り、先の保存を追い越さない', async ({
    page,
  }) => {
    const article = await seedScratchArticle('作品参照の競合');

    await openAlbumArticle(page, article.articleId);

    /* 保存前の入力。競合になっても消えないことをこの後で見る */
    await page.getByLabel(TITLE_LABEL).fill(`${article.title} こちらの編集`);

    /* 画面を開いたまま、別の経路（タブA相当）が保存する。これで画面が持つ世代は古くなる */
    await renameArticleOutsideTheScreen(article.articleId, `${article.title} 別の保存`);

    /* 古い世代のまま（タブB相当）、作品参照を試みる */
    await page.getByLabel(ALBUM_SEARCH_KEYWORD_LABEL).fill(showcase.title);
    await page.getByRole('button', { name: ALBUM_SEARCH_LABEL, exact: true }).click();
    await albumCandidatesOf(page).getByRole('button', { name: ALBUM_LINK_LABEL }).first().click();

    /*
     * 作品参照の操作そのものの409が、本文保存を挟まずその場で伝わる。参照は付かず、未保存の入力も
     * そのまま残る。
     */
    await expect(page.getByText(NO_ALBUM_TEXT)).toBeVisible();
    await expect(page.getByText(CONFLICT_HEADING)).toBeVisible();
    await expect(page.getByLabel(TITLE_LABEL)).toHaveValue(`${article.title} こちらの編集`);

    /* 参照が付かないことと、保たれた入力の両方が見どころ（#369） */
    await captureWhole(page, '66-admin-article-album-conflicted');

    /* 読み直すと、タブAの保存が残っている（タブBの編集で上書きされていない） */
    await page.getByRole('button', { name: RELOAD_LABEL }).click();
    await expect(page.getByLabel(TITLE_LABEL)).toHaveValue(`${article.title} 別の保存`);
  });

  test('カタログナンバーでも探せる', async ({ page }) => {
    const article = await seedScratchArticle('カタログナンバーで探す');

    await openAlbumArticle(page, article.articleId);

    await page.getByLabel(ALBUM_SEARCH_BY_LABEL).selectOption('catalogNumber');
    await page.getByLabel(ALBUM_SEARCH_KEYWORD_LABEL).fill(showcase.catalogNumber);
    await page.getByRole('button', { name: ALBUM_SEARCH_LABEL, exact: true }).click();

    await expect(albumCandidatesOf(page)).toContainText(showcase.title);
  });

  test('種別を変えると、参照が落ちることを確かめてから保存する', async ({ page }) => {
    const article = await seedScratchArticle('参照の失効');

    await openAlbumArticle(page, article.articleId);
    await page.getByLabel(ALBUM_SEARCH_KEYWORD_LABEL).fill(showcase.title);
    await page.getByRole('button', { name: ALBUM_SEARCH_LABEL, exact: true }).click();
    await albumCandidatesOf(page).getByRole('button', { name: ALBUM_LINK_LABEL }).first().click();
    await expect(linkedAlbumOf(page)).toContainText(showcase.title);

    /* 参照を持てない種別へ変えて保存しようとすると、落ちることを先に伝える */
    await page.getByLabel(TYPE_LABEL).selectOption('NOTE');
    await page.getByRole('button', { name: SAVE_LABEL }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(ALBUM_DROP_TITLE);
    await capture(page, '65-admin-article-album-drop-confirm');

    /* やめれば保存しない。確認は保存と別の操作である */
    await dialog.getByRole('button', { name: CANCEL_LABEL }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText(SAVED_NOTICE)).toHaveCount(0);

    await page.getByRole('button', { name: SAVE_LABEL }).click();
    await dialog.getByRole('button', { name: ALBUM_DROP_CONFIRM_LABEL }).click();
    await expect(page.getByText(SAVED_NOTICE)).toBeVisible();

    /* 新譜・新刊ありに戻しても、外した参照を残っているように見せない。 */
    await chooseNewWork(page);
    await page.getByRole('button', { name: SAVE_LABEL }).click();
    await expect(page.getByText(NO_ALBUM_TEXT)).toBeVisible();
  });

  test('まだ作られていない記事には作品を参照できない', async ({ page }) => {
    await openWithKey(page, NEW_ARTICLE_URL);

    await chooseNewWork(page);

    await expect(page.getByText(ALBUM_NEEDS_ARTICLE_TEXT)).toBeVisible();
    await expect(page.getByLabel(ALBUM_SEARCH_KEYWORD_LABEL)).toHaveCount(0);
  });
});

test.describe('管理画面の本文のプレビュー', () => {
  test('Markdown は記法として描かれる', async ({ page }) => {
    await openWithKey(page, NEW_ARTICLE_URL);

    await page.getByLabel(BODY_LABEL, { exact: true }).fill(markdownBodyText);
    await page.getByLabel(BODY_FORMAT_LABEL).selectOption('MARKDOWN');

    const preview = markdownPreviewOf(page);
    await expect(preview.getByRole('heading', { name: MARKDOWN_BODY.heading })).toBeVisible();
    await expect(preview.getByRole('listitem')).toHaveText([...MARKDOWN_BODY.bullets]);
    await expect(preview.locator('strong')).toHaveText(MARKDOWN_BODY.emphasis);

    /* 証跡は、入力と描画結果が同じ画面に並んでいることが分かる位置で撮る */
    await captureFocused(page, preview, '57-admin-article-preview');
  });

  test('プレーンテキストは記法として解釈されない', async ({ page }) => {
    await openWithKey(page, NEW_ARTICLE_URL);

    /* 新規作成の初期値はプレーンテキスト。形式を変えずに、記法の見た目を含む本文を入れる */
    await page.getByLabel(BODY_LABEL, { exact: true }).fill(markdownBodyText);

    await expect(markdownPreviewOf(page)).toHaveCount(0);
    await expect(plainPreviewOf(page)).toContainText(`**${MARKDOWN_BODY.emphasis}**`);
    await expect(plainPreviewOf(page).locator('strong')).toHaveCount(0);
  });

  test('生HTMLは描かれない', async ({ page }) => {
    await openWithKey(page, NEW_ARTICLE_URL);

    /*
     * 生HTMLはパースしない（DECISIONS 24）。管理APIキーをブラウザに置ける前提が、描画側フィルタの
     * 網羅性ではなく入口を塞いでいることに依っているため、ここが崩れていないことを見る。
     */
    await page
      .getByLabel(BODY_LABEL, { exact: true })
      .fill(
        ['<script>alert(1)</script>', '', '<b>太字にはならない</b>', '', '本文', ''].join('\n'),
      );
    await page.getByLabel(BODY_FORMAT_LABEL).selectOption('MARKDOWN');

    const preview = markdownPreviewOf(page);
    await expect(preview.locator('script')).toHaveCount(0);
    await expect(preview.locator('b')).toHaveCount(0);
    await expect(preview).toContainText('本文');
  });
});
