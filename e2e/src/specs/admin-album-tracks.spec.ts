import { revokeBrowserSession } from '../support/admin-sessions.ts';
import type { Locator, Page } from '@playwright/test';

import { openAllSections } from '../support/album-editor.ts';
import { captureFocused, captureWhole } from '../support/evidence.ts';
import { expect, test } from '../support/fixtures.ts';
import {
  deleteScratchAlbums,
  seedScratchAlbum,
  seedScratchAlbumWithUntitledTrack,
} from '../support/scratch-albums.ts';
import { stack } from '../support/config.ts';

/**
 * 管理画面の曲目（トラックとチューン構成）の編集（#122 / #391）のジャーニー。
 *
 * <p>
 * 追加・取り外し・並べ替え・行の書き換えはどれも<b>入力の操作</b>で、作品の保存に乗って初めて反映される。
 * 作品の子を書く経路は集約ルートに1つしかないため、押した時点では何も送られない。ここで見るのは、
 * 保存するまで作品が変わらないこと、そして保存が作品と曲目を一緒に届けることである。
 * </p>
 *
 * <p>
 * 番号は入力の項目ではない。並びは配列の位置がそのまま表し、画面に出る番号もその位置から描く。
 * </p>
 *
 * <p>
 * トラックもチューンも一度に開くのは1行だけで、畳んだ行は出る形（公開サイトと同じ読み方）で並ぶ。
 * 全部を開くと縦に長すぎて、編集している場所を見失う。
 * </p>
 *
 * <p>
 * 検証は実APIが返したものを見る（#164）。行の位置つきのエラー（`tracks[0].tunes[0].linkUrl`）が、その行の
 * 欄の下に出ることまで確かめる——位置を捨てると、どの行が不正なのか読み手に分からない。
 * </p>
 *
 * 文言は画面の実装が持つため、シナリオ側に置く。
 */

/** 鍵の入力欄と、鍵を送る操作 */
const API_KEY_LABEL = '管理APIの鍵';
const OPEN_LABEL = '開く';

/** 一覧に置く導線 */
const EDIT_LABEL = '編集する';

/** 作品の入力欄 */
const ALBUM_TITLE_LABEL = 'タイトル';
const ORIGINAL_WORK_NOTE_LABEL = '原作の出典（例:「○○」より各曲）';

/** 曲目のまとまりの操作 */
const ADD_TRACK_LABEL = 'トラックを追加する';
const REMOVE_TRACK_LABEL = '外す';
const UP_LABEL = '上へ';
const TRACKS_ABSENT_TEXT = '曲目はありません。';

/** トラックの入力欄 */
const TRACK_TITLE_LABEL = 'トラック名（省くとチューン名から組まれます）';

/** チューンのまとまりの操作 */
const ADD_TUNE_LABEL = 'チューンを足す';

/**
 * 行を指す文言。
 *
 * 何番目かを名に持つ（画面がそう出している）。行を指してから欄を引くのではなく名で指すのは、
 * **名だけでどの行かが読めること**を見るためである。
 */
const openTrackLabel = (order: number): string => `${String(order)}曲目を開く`;
const tuneTitleLabel = (order: number): string => `${String(order)}チューン目の曲名`;
const tuneComposerLabel = (order: number): string => `${String(order)}チューン目の作曲`;
const tuneLinkLabel = (order: number): string => `${String(order)}チューン目のリンクURL`;
const removeTuneLabel = (order: number): string => `${String(order)}チューン目を外す`;
const openTuneLabel = (order: number): string => `${String(order)}チューン目を開く`;

/** 保存の操作と、未保存を知らせる文言 */
const SAVE_LABEL = '保存する';
const UNSAVED_TEXT = '保存していない変更があります。';

/** 受け付けられないリンク。行の位置つきのエラーが返ることを見るために使う */
const REJECTED_LINK = 'not-a-url';

/** 鍵を入れて一覧が出た状態にする */
const openAdmin = async (page: Page): Promise<void> => {
  await page.goto(stack.adminBaseUrl);
  await page.getByLabel(API_KEY_LABEL).fill(stack.adminApiKey);
  await page.getByRole('button', { name: OPEN_LABEL }).click();
  await expect(page.getByRole('table')).toBeVisible();
};

/**
 * 一覧から対象の編集を開き、区画をすべて開く。
 *
 * 区画は既定で畳まれている（#122）。ここで見るのは曲目の行の振る舞いのため、先にまとめて開く——
 * 区画の畳み方そのものは `admin-album-sections.spec.ts` が見る。
 */
const openEdit = async (page: Page, title: string): Promise<void> => {
  await page
    .getByRole('row')
    .filter({ hasText: title })
    .getByRole('link', { name: EDIT_LABEL })
    .click();
  await openAllSections(page);
  await expect(page.getByLabel(ALBUM_TITLE_LABEL)).toHaveValue(title);
};

const openAlbumFor = async (page: Page, purpose: string): Promise<string> => {
  const title = await seedScratchAlbum(purpose);

  await openAdmin(page);
  await openEdit(page, title);

  return title;
};

/** 曲目の一覧と、その行 */
const trackList = (page: Page): Locator => page.locator('[data-tracks]');

/** 直接の子だけを数える。畳んだ行の中にチューンの行が入れ子で並ぶため */
const trackRows = (page: Page): Locator => trackList(page).locator(':scope > li');

/** 畳んだ行に出ているチューンの並び */
const shownTunes = (row: Locator): Locator => row.locator('[data-track-tunes] > li');

/** 開いている行の入力と、その中のチューンの行 */
const editor = (page: Page): Locator => page.locator('[data-track-editor]');
const tuneRows = (page: Page): Locator => editor(page).locator('[data-tune]');

/** 畳んだチューンの行に出ている文言 */
const tuneSummaries = (page: Page): Locator => editor(page).locator('[data-tune-summary]');

/** トラックを1つ足して、その行の名を入れる。足した行はそのまま開く（画面がそう組んでいる） */
const addTrack = async (page: Page, title: string): Promise<void> => {
  await page.getByRole('button', { name: ADD_TRACK_LABEL }).click();
  await page.getByLabel(TRACK_TITLE_LABEL).fill(title);
};

/** チューンの行を1つ足して、その行の曲名を入れる。足した行はそのまま開く */
const addTune = async (page: Page, index: number, title: string): Promise<void> => {
  await page.getByRole('button', { name: ADD_TUNE_LABEL }).click();
  await page.getByLabel(tuneTitleLabel(index + 1)).fill(title);
};

test.afterEach(deleteScratchAlbums);

test.describe('管理画面の曲目', () => {
  test('トラックを足すと、保存する前から曲目に並ぶ', async ({ page }) => {
    await openAlbumFor(page, '曲目追加');

    await expect(page.getByText(TRACKS_ABSENT_TEXT)).toBeVisible();

    await addTrack(page, 'E2E 1曲目');

    await expect(trackRows(page)).toHaveCount(1);
    await expect(trackRows(page).first()).toContainText('E2E 1曲目');

    /* 足しただけで画面の外に書きかけが生まれる。下端の知らせがそれを伝える */
    await expect(page.getByText(UNSAVED_TEXT)).toBeVisible();

    await captureFocused(page, trackList(page), '39r-admin-track-added');
  });

  test('トラック名を省いた行は、名が組まれることだけを示す', async ({ page }) => {
    await openAlbumFor(page, '曲目名なし');

    await addTrack(page, '');
    await addTune(page, 0, 'E2E 名なしのチューン');

    /*
     * 名の組み方（区切り）はバックエンドの設定が持つ（#360）。画面が繋ぐと、区切りを変えたときに
     * 2箇所を直すことになるため、材料であるチューンの行を並べるに留める。
     */
    await expect(trackRows(page).first()).toContainText('（チューン名から組まれます）');
    await expect(shownTunes(trackRows(page).first()).first()).toContainText('E2E 名なしのチューン');
  });

  test('チューン構成つきで保存し、開き直すと同じ行が入っている', async ({ page }) => {
    const title = await openAlbumFor(page, '曲目構成');
    const renamed = `${title} 保存済み`;

    await page.getByLabel(ALBUM_TITLE_LABEL).fill(renamed);
    await addTrack(page, 'E2E 組曲');
    await addTune(page, 0, 'E2E 前半');
    await addTune(page, 1, 'E2E 後半');

    /* 2行目を足した時点で1行目は畳まれている。触るには開き直す */
    await page.getByRole('button', { name: openTuneLabel(1) }).click();
    await page.getByLabel(tuneComposerLabel(1)).fill('E2E 作曲者');

    /* 開いた行の入力の姿。畳んだ分だけ縦幅が縮む（#369 のため全体で撮る） */
    await captureWhole(page, '39s-admin-track-editor');

    await page.getByRole('button', { name: SAVE_LABEL }).click();

    /* 保存が通れば一覧へ戻る。作品と曲目は同じ1回の保存で届く */
    await expect(page.getByRole('table')).toBeVisible();

    await openEdit(page, renamed);
    await expect(trackRows(page)).toHaveCount(1);

    /*
     * 畳んだ形は公開サイトと同じ読み方で出す。ここで構成が見えないと、開くまで何が入っているのかが
     * 分からない。
     */
    await expect(shownTunes(trackRows(page).first())).toHaveCount(2);
    await expect(shownTunes(trackRows(page).first()).first()).toContainText(
      'E2E 前半（作曲: E2E 作曲者）',
    );
    await expect(shownTunes(trackRows(page).first()).last()).toContainText('E2E 後半');

    /*
     * 畳んだ形そのものが見どころで、曲目の区画は画面の下の方にある。素の capture では、通っていても
     * 何も写らない証跡になる（#369）。
     */
    await captureFocused(page, trackList(page), '39n-admin-track-reopened');

    await page.getByRole('button', { name: openTrackLabel(1) }).click();
    await expect(tuneRows(page)).toHaveCount(2);

    /* 開き直すまでは、チューンのどの行も畳んだ形で並ぶ */
    await expect(page.getByLabel(tuneTitleLabel(1))).toHaveCount(0);
    await expect(tuneSummaries(page).first()).toContainText('E2E 前半（作曲: E2E 作曲者）');

    await page.getByRole('button', { name: openTuneLabel(1) }).click();
    await expect(page.getByLabel(tuneTitleLabel(1))).toHaveValue('E2E 前半');
    await expect(page.getByLabel(tuneComposerLabel(1))).toHaveValue('E2E 作曲者');

    await captureWhole(page, '39w-admin-track-tune-open');

    await page.getByRole('button', { name: openTuneLabel(2) }).click();
    await expect(page.getByLabel(tuneTitleLabel(2))).toHaveValue('E2E 後半');

    /* 開くのは1行だけ。前の行は畳まれる */
    await expect(page.getByLabel(tuneTitleLabel(1))).toHaveCount(0);

    await captureWhole(page, '39x-admin-track-tune-switched');
  });

  test('畳んでも書きかけは消えない', async ({ page }) => {
    await openAlbumFor(page, '曲目畳み');

    await addTrack(page, 'E2E 畳む曲');
    await addTune(page, 0, 'E2E 書きかけ');

    /*
     * KEEP-WHILE-COLLAPSED: 入力は作品の下書きが持ち、行が持つのは見え方だけである（#391）。畳んで
     * 開き直したときに消えていれば、行が入力を抱えていることになる。
     */
    await page.getByRole('button', { name: '1曲目を畳む' }).click();
    await expect(editor(page)).toHaveCount(0);

    /* 畳んだトラックの姿。印の向きが開閉を表す */
    await captureFocused(page, trackList(page), '39y-admin-track-collapsed');

    await page.getByRole('button', { name: openTrackLabel(1) }).click();
    await expect(page.getByLabel(TRACK_TITLE_LABEL)).toHaveValue('E2E 畳む曲');
    await expect(tuneSummaries(page).first()).toContainText('E2E 書きかけ');
  });

  test('チューンの行を外して保存すると、その行は消える（更新は全項目置換）', async ({ page }) => {
    const title = await openAlbumFor(page, '曲目行外し');
    const renamed = `${title} 保存済み`;

    await page.getByLabel(ALBUM_TITLE_LABEL).fill(renamed);
    await addTrack(page, 'E2E 2行');
    await addTune(page, 0, 'E2E 残す');
    await addTune(page, 1, 'E2E 消す');

    await page.getByRole('button', { name: removeTuneLabel(2) }).click();
    await expect(tuneRows(page)).toHaveCount(1);

    await page.getByRole('button', { name: SAVE_LABEL }).click();
    await expect(page.getByRole('table')).toBeVisible();

    await openEdit(page, renamed);
    await expect(shownTunes(trackRows(page).first())).toHaveCount(1);
    await expect(shownTunes(trackRows(page).first()).first()).toContainText('E2E 残す');
  });

  test('行の誤りは、その行の欄の下に出る', async ({ page }) => {
    await openAlbumFor(page, '曲目行の誤り');

    await addTrack(page, 'E2E 誤り');
    await addTune(page, 0, 'E2E 1行目');
    await page.getByLabel(tuneLinkLabel(1)).fill(REJECTED_LINK);

    /* 2行目を足すと1行目は畳まれる。誤りは、畳まれた行の中にある状態で送る */
    await addTune(page, 1, 'E2E 2行目');
    await expect(page.getByLabel(tuneLinkLabel(1))).toHaveCount(0);

    await page.getByRole('button', { name: SAVE_LABEL }).click();

    /*
     * 位置は実APIが `tracks[0].tunes[0].linkUrl` として返す。**1行目の下に出ていること**まで見ないと、
     * どの行が不正なのかを画面が伝えられているとは言えない。畳まれたままでは理由が読めないため、
     * 断られた行は開く。
     */
    await expect(
      tuneRows(page).first().locator('[data-field="tracks[0].tunes[0].linkUrl"]'),
    ).toContainText(/.+/u);
    await expect(tuneRows(page).last().getByRole('alert')).toHaveCount(0);

    /* 断られたのだから、画面は入力に留まる */
    await expect(page.getByLabel(ALBUM_TITLE_LABEL)).toBeVisible();

    await captureWhole(page, '39t-admin-track-tune-error');
  });

  /*
   * FIX-WITHOUT-SAVING-IN-BETWEEN: 誤りは次の保存まで残る。最初の誤りの行を常に開いたままにすると、
   * 2件目を直すのに「1件目を直す→保存→2件目が開く」と1件ずつ保存を挟むことになる。人が選んだ行を
   * 先にし、畳んだ誤りの行には印を残す。
   */
  test('複数の行が断られても、保存を挟まずに順に直せる', async ({ page }) => {
    await openAlbumFor(page, '曲目の複数誤り');

    await addTrack(page, 'E2E 1曲目');
    await addTune(page, 0, 'E2E 1曲目のチューン');
    await page.getByLabel(tuneLinkLabel(1)).fill(REJECTED_LINK);

    await addTrack(page, 'E2E 2曲目');
    await addTune(page, 0, 'E2E 2曲目のチューン');
    await page.getByLabel(tuneLinkLabel(1)).fill(REJECTED_LINK);

    /* 保存の前から2曲目を開いている（利用者はふつうこの状態で保存する） */
    await page.getByRole('button', { name: SAVE_LABEL }).click();

    /* 断られた時点で選択は捨てられ、最初の誤りの行が見える */
    await expect(trackRows(page).first().getByRole('alert').first()).toBeVisible();

    /* 1曲目を直しても入力欄は消えない（誤りは残るので、開いた行は動かない） */
    await page.getByLabel(tuneLinkLabel(1)).fill('https://thesession.org/tunes/1');
    await expect(page.getByLabel(tuneLinkLabel(1))).toHaveValue('https://thesession.org/tunes/1');

    /* 保存を挟まずに2曲目を開ける */
    await page.getByRole('button', { name: openTrackLabel(2) }).click();
    await expect(page.getByLabel(tuneLinkLabel(1))).toHaveValue(REJECTED_LINK);

    /* 移った後も、1曲目には誤りの印が残る */
    await expect(trackRows(page).first()).toContainText('誤りがあります');

    await captureFocused(page, trackList(page), '39t2-admin-track-second-error');
  });

  test('外すと曲目から消える', async ({ page }) => {
    await openAlbumFor(page, '曲目取り外し');

    await addTrack(page, 'E2E 消す曲');
    await expect(trackRows(page)).toHaveCount(1);

    /* 「Nチューン目を外す」とは別の操作である。緩く指すと、開いている行の中の操作に当たる */
    await trackRows(page)
      .first()
      .getByRole('button', { name: REMOVE_TRACK_LABEL, exact: true })
      .click();
    await expect(page.getByText(TRACKS_ABSENT_TEXT)).toBeVisible();
  });

  test('並べ替えると、行の位置と番号が入れ替わる', async ({ page }) => {
    await openAlbumFor(page, '曲目並べ替え');

    await addTrack(page, 'E2E 1番目');
    await addTrack(page, 'E2E 2番目');
    await expect(trackRows(page)).toHaveCount(2);

    /* 足した行は末尾に付くため、入れる順がそのまま並びになる */
    await expect(trackRows(page).first()).toContainText('E2E 1番目');

    await trackRows(page).last().getByRole('button', { name: UP_LABEL }).click();
    await expect(trackRows(page).first()).toContainText('E2E 2番目');

    /* 番号は配列の位置から描くため、入れ替えても 1..n のまま飛ばない */
    await expect(trackRows(page).first()).toContainText('1');
    await expect(trackRows(page).last()).toContainText('2');

    await captureFocused(page, trackList(page), '39u-admin-track-reordered');
  });

  test('保存しないまま開き直して退避を破棄すると、足した行は残っていない', async ({ page }) => {
    const title = await openAlbumFor(page, '曲目未保存');

    await addTrack(page, 'E2E 送らない曲');
    await expect(trackRows(page)).toHaveCount(1);

    /*
     * UNSAVED-IS-NOT-SENT: 押した時点で送る経路を持たないため、保存しなければ作品は変わらない。
     * タブ内の復旧データを破棄しても、サーバーから読み込んだ作品に未保存の行はない。
     */
    await page.reload();
    await expect(page.getByRole('button', { name: '退避した入力を復元する' })).toBeVisible();
    await expect(page.getByRole('button', { name: '作品を開く' })).toBeDisabled();
    await page.getByRole('button', { name: '退避データを破棄する' }).click();
    await openAllSections(page);
    await expect(page.getByLabel(ALBUM_TITLE_LABEL)).toHaveValue(title);
    await expect(page.getByText(TRACKS_ABSENT_TEXT)).toBeVisible();
    await expect(page.getByText(UNSAVED_TEXT)).toHaveCount(0);
  });

  /*
   * RAW-TITLE-ROUND-TRIP: 省いたトラックの名はチューン名を繋いだもので、それは**出すときの名であって
   * 入力ではない**（#360）。読んで書き戻すと、作品の別項目を保存しただけで省略が明示タイトルへ変わり、
   * 以後チューン名に追従しなくなる。曲目は作品の保存に全項目置換で乗るため、曲目を開いたかどうかとも
   * 無関係に起きる。
   */
  test('トラック名を省いた行は、作品の別項目を保存しても省略のまま残る', async ({ page }) => {
    const title = await seedScratchAlbumWithUntitledTrack('曲目名の往復', ['E2E 前半', 'E2E 後半']);
    const renamed = `${title} 保存済み`;

    await openAdmin(page);
    await openEdit(page, title);

    /* 読み込んだ時点で、省略されていることが画面から読める */
    await expect(trackRows(page).first()).toContainText('（チューン名から組まれます）');
    await page.getByRole('button', { name: openTrackLabel(1) }).click();
    await expect(page.getByLabel(TRACK_TITLE_LABEL)).toHaveValue('');
    await page.getByRole('button', { name: '1曲目を畳む' }).click();

    /* 曲目には触らず、作品の欄だけを変えて保存する */
    await page.getByLabel(ALBUM_TITLE_LABEL).fill(renamed);
    await page.getByRole('button', { name: SAVE_LABEL }).click();
    await expect(page.getByRole('table')).toBeVisible();

    await openEdit(page, renamed);
    await expect(trackRows(page).first()).toContainText('（チューン名から組まれます）');

    await page.getByRole('button', { name: openTrackLabel(1) }).click();
    await expect(page.getByLabel(TRACK_TITLE_LABEL)).toHaveValue('');

    await captureFocused(page, trackList(page), '39z-admin-track-untitled-kept');
  });

  test('チューン名を変えると、トラックの名もそれに追従する', async ({ page }) => {
    const title = await seedScratchAlbumWithUntitledTrack('曲目名の追従', ['E2E 旧チューン']);
    const renamed = `${title} 保存済み`;

    await openAdmin(page);
    await openEdit(page, title);

    await page.getByLabel(ALBUM_TITLE_LABEL).fill(renamed);
    await page.getByRole('button', { name: openTrackLabel(1) }).click();
    await page.getByRole('button', { name: openTuneLabel(1) }).click();
    await page.getByLabel(tuneTitleLabel(1)).fill('E2E 新チューン');

    await page.getByRole('button', { name: SAVE_LABEL }).click();
    await expect(page.getByRole('table')).toBeVisible();

    await openEdit(page, renamed);

    /* 名の材料が入れ替わっていること。名そのものの組み立てはバックエンドが持つ */
    await expect(trackRows(page).first()).toContainText('（チューン名から組まれます）');
    await expect(shownTunes(trackRows(page).first()).first()).toContainText('E2E 新チューン');
  });

  test('原作の出典は曲目の直後にあり、同じ保存で届く', async ({ page }) => {
    const title = await openAlbumFor(page, '曲目と出典');
    const renamed = `${title} 保存済み`;

    await page.getByLabel(ALBUM_TITLE_LABEL).fill(renamed);
    await addTrack(page, 'E2E 出典つきの曲');

    /*
     * 「「○○」より各曲」は曲目そのものを指す一文である（#365）。フォームの囲みの外にあるが、`form`
     * 属性で同じ保存へ乗る——1回の保存で届くことまで見ないと、外に出したことが効いているか分からない。
     */
    await page.getByLabel(ORIGINAL_WORK_NOTE_LABEL).fill('「E2E原作」より各曲');

    await page.getByRole('button', { name: SAVE_LABEL }).click();
    await expect(page.getByRole('table')).toBeVisible();

    await openEdit(page, renamed);
    await expect(page.getByLabel(ORIGINAL_WORK_NOTE_LABEL)).toHaveValue('「E2E原作」より各曲');
    await expect(trackRows(page)).toHaveCount(1);

    await captureWhole(page, '39v-admin-track-original-work-note');
  });
});

test('既存の曲目から同名異曲を選び、並べ替えと再保存を経て解除できる', async ({
  page,
  request,
}) => {
  const name = 'Link ' + String(Date.now());
  const url = stack.backendBaseUrl + '/api/v1/tunes';
  const headers = { Authorization: 'Bearer ' + stack.adminApiKey };
  const create = async (composer: string): Promise<string> => {
    const response = await request.post(url, {
      headers,
      data: {
        title: name,
        tuneKind: 'TRAD',
        defaultComposerCredit: composer,
        newSynonyms: ['別の呼び名'],
      },
    });
    expect(response.status()).toBe(201);
    return ((await response.json()) as { tuneId: string }).tuneId;
  };
  const first = await create('作者甲');
  const second = await create('作者乙');
  try {
    const title = await openAlbumFor(page, '同名異曲');
    const button = (label: string) => page.getByRole('button', { name: label, exact: true });
    const save = async (): Promise<void> => {
      await button(SAVE_LABEL).click();
      await expect(page.getByRole('table')).toBeVisible();
      await openEdit(page, title);
    };
    await addTrack(page, '曲目一');
    await addTune(page, 0, '元の記述');
    await page.getByLabel(/1チューン目の出典演奏/).fill('参照した演奏');
    await addTune(page, 1, '再登場');
    await addTune(page, 2, '未同定');
    await addTrack(page, '曲目二');
    await save();
    await button(openTrackLabel(1)).click();
    const search = async (term: string): Promise<void> => {
      await page.getByLabel('正式名で検索').fill(term);
      await button('候補を検索').click();
    };
    const choose = async (): Promise<void> => {
      await search(name.toLowerCase());
      await expect(button('この曲を選ぶ')).toHaveCount(2);
      await page
        .locator('[data-tune] li')
        .filter({ hasText: second })
        .getByRole('button', { name: 'この曲を選ぶ' })
        .click();
    };
    await button(openTuneLabel(1)).click();
    await search(name + ' absent');
    await expect(editor(page).getByText('0件', { exact: true })).toBeVisible();
    await choose();
    await page.getByLabel('表示する曲名').selectOption({ label: '別名 · 別の呼び名' });
    await expect(page.getByLabel(tuneTitleLabel(1))).toHaveCount(0);
    await captureFocused(page, page.getByLabel('表示する曲名'), '183-selected-synonym');
    await button(openTuneLabel(2)).click();
    await choose();
    await save();
    const expected = [
      '別の呼び名（作曲: 作者乙 / 出典演奏: 参照した演奏）',
      name + '（作曲: 作者乙）',
      '未同定',
    ];
    await expect(shownTunes(trackRows(page).first())).toHaveText(expected);
    await button(openTrackLabel(1)).click();
    await button(openTuneLabel(3)).click();
    await revokeBrowserSession(page);
    await button('候補を検索').click();
    await page.getByLabel(API_KEY_LABEL).fill(stack.adminApiKey);
    await button(OPEN_LABEL).click();
    await expect(shownTunes(trackRows(page).first())).toHaveText(expected);
    await page.goto(stack.adminBaseUrl + '/tunes');
    await page.getByRole('searchbox').fill(name);
    await button('検索').click();
    await page
      .getByRole('listitem')
      .filter({ hasText: second })
      .getByRole('button', { name: '使用箇所' })
      .click();
    await expect(page.getByText('2か所（非公開の作品を含む）')).toBeVisible();
    await revokeBrowserSession(page);
    await button('再確認').click();
    await page.getByLabel(API_KEY_LABEL).fill(stack.adminApiKey);
    await button(OPEN_LABEL).click();
    await expect(page.getByText('2か所（非公開の作品を含む）')).toBeVisible();
    await expect(page.getByText('1曲目 · 1チューン目 · 別名')).toBeVisible();
    await expect(page.getByText('1曲目 · 2チューン目 · 正式名')).toBeVisible();
    await captureFocused(page, page.getByText('1曲目 · 1チューン目 · 別名'), '750-usage');
    await page
      .getByRole('link', { name: title + 'を編集' })
      .first()
      .click();
    await openAllSections(page);
    await expect(button('退避した入力を復元する')).toHaveCount(0);
    await page.getByLabel(ORIGINAL_WORK_NOTE_LABEL).fill('追記');
    await trackRows(page).last().getByRole('button', { name: UP_LABEL }).click();
    await save();
    await expect(shownTunes(trackRows(page).last())).toHaveText(expected);
    await button(openTrackLabel(2)).click();
    await button(openTuneLabel(1)).click();
    await button('紐付けを解除').click();
    await expect(page.getByLabel(tuneTitleLabel(1))).toHaveValue('元の記述');
    await save();
    await expect(shownTunes(trackRows(page).last())).toHaveText([
      '元の記述（出典演奏: 参照した演奏）',
      ...expected.slice(1),
    ]);
  } finally {
    await deleteScratchAlbums();
    for (const id of [first, second]) {
      expect((await request.delete(url + '/' + id + '?revision=0', { headers })).status()).toBe(
        204,
      );
    }
  }
});

test('候補検索の失効から入力を保って復帰し、元の曲名を直して訂正後の別名で復元する', async ({
  page,
  request,
}) => {
  const name = 'Restore ' + String(Date.now());
  const url = stack.backendBaseUrl + '/api/v1/tunes';
  const headers = { Authorization: 'Bearer ' + stack.adminApiKey };
  const fields = { title: name, tuneKind: 'TRAD' };
  const created = await request.post(url, {
    headers,
    data: { ...fields, newSynonyms: ['旧表記'] },
  });
  expect(created.status()).toBe(201);
  const { tuneId } = (await created.json()) as { tuneId: string };
  const path = url + '/' + tuneId;
  const button = (label: string) => page.getByRole('button', { name: label, exact: true });
  const choose = async () => {
    await page.getByLabel('正式名で検索').fill(name);
    await button('候補を検索').click();
    await button('この曲を選ぶ').click();
  };
  try {
    const title = await openAlbumFor(page, '候補の復旧');
    await addTrack(page, '入力を維持');
    await addTune(page, 0, '字'.repeat(256));
    await revokeBrowserSession(page);
    await button('候補を検索').click();
    await page.getByLabel(API_KEY_LABEL).fill(stack.adminApiKey);
    await button(OPEN_LABEL).click();
    await button(openTrackLabel(1)).click();
    await button(openTuneLabel(1)).click();
    await expect(page.getByLabel(tuneTitleLabel(1))).toHaveValue('字'.repeat(256));
    await choose();
    await button(SAVE_LABEL).click();
    await expect(page.getByText(/紐付け前の曲名に誤り/)).toBeVisible();
    await button('紐付けを解除').click();
    await page.getByLabel(tuneTitleLabel(1)).fill('元の記述');
    await choose();
    await page.getByLabel('表示する曲名').selectOption({ label: '別名 · 旧表記' });
    const detail = await request.get(path, { headers });
    const { synonyms } = (await detail.json()) as { synonyms: Record<string, string> };
    const updated = await request.put(path, {
      headers,
      data: {
        ...fields,
        expectedRevision: 0,
        defaultComposerCredit: '新しい名義',
        synonyms: Object.fromEntries(Object.keys(synonyms).map((id) => [id, '新表記'])),
      },
    });
    expect(updated.status()).toBe(200);
    await page.reload();
    await button('退避した入力を復元する').click();
    await openAllSections(page);
    const check = async () => {
      await expect(shownTunes(trackRows(page).first())).toHaveText(['新表記（作曲: 新しい名義）']);
    };
    await check();
    await button(SAVE_LABEL).click();
    await expect(page.getByRole('table')).toBeVisible();
    await openEdit(page, title);
    await check();
  } finally {
    await deleteScratchAlbums();
    const detail = await request.get(path, { headers });
    const { revision } = (await detail.json()) as { revision: number };
    expect(
      (await request.delete(path + '?revision=' + String(revision), { headers })).status(),
    ).toBe(204);
  }
});

test('別の無名曲を譜面で選び、片方にだけ名前を付ける', async ({ page, request }) => {
  const url = stack.backendBaseUrl + '/api/v1/tunes';
  const headers = { Authorization: 'Bearer ' + stack.adminApiKey };
  const create = async (melody: string): Promise<string> => {
    const response = await request.post(url, {
      headers,
      data: { unnamed: true, tuneKind: 'TRAD', scoreAbc: 'X:1\nM:4/4\nL:1/8\nK:D\n' + melody },
    });
    expect(response.status()).toBe(201);
    return ((await response.json()) as { tuneId: string }).tuneId;
  };
  const first = await create('DEFG A2 A2 |]');
  const second = await create('GFED D2 D2 |]');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  try {
    const title = await openAlbumFor(page, '無名曲');
    await addTrack(page, '');
    const pick = async (index: number, id: string) => {
      await addTune(page, index, '');
      await page.getByLabel('正式名で検索').fill('Gan Ainm');
      await button('候補を検索').click();
      const row = page.locator('[data-tune] li').filter({ hasText: id });
      await row.getByRole('button', { name: '譜面を確認' }).click();
      await expect(row.locator('.abcjs-notehead').first()).toBeVisible();
      await row.getByRole('button', { name: 'この曲を選ぶ' }).click();
    };
    await pick(0, first);
    await pick(1, second);
    await button(SAVE_LABEL).click();
    await expect(page.getByRole('table')).toBeVisible();
    await openEdit(page, title);
    const track = trackRows(page).first();
    await expect(shownTunes(track)).toHaveText(['Gan Ainm', 'Gan Ainm']);
    await captureFocused(page, track, '363-unnamed');
    await page.goto(stack.adminBaseUrl + '/tunes');
    await page
      .getByRole('listitem')
      .filter({ hasText: second })
      .getByRole('button', { name: '詳細・訂正' })
      .click();
    await expect(page.getByLabel('無名曲として登録')).toBeChecked();
    await page.getByLabel('無名曲として登録').uncheck();
    const field = page.getByLabel('曲名', { exact: true });
    await expect(field).toHaveValue('');
    await field.fill('川の歌');
    await button('保存').click();
    await expect(page.getByText('保存しました。', { exact: true })).toBeVisible();
    await page.goto(stack.adminBaseUrl);
    await openEdit(page, title);
    await expect(shownTunes(track)).toHaveText(['Gan Ainm', '川の歌']);
    await page.goto(stack.adminBaseUrl + '/tunes');
    await page
      .getByRole('listitem')
      .filter({ hasText: first })
      .getByRole('button', { name: '使用箇所' })
      .click();
    const heading = (text: string) => page.getByRole('heading', { name: text + ' の使用箇所' });
    await expect(heading('Gan Ainm')).toBeVisible();
    const path = url + '/' + first;
    const setName = async (unnamed: boolean, expectedRevision: number) => {
      const response = await request.put(path, {
        headers,
        data: {
          tuneKind: 'TRAD',
          unnamed,
          ...(unnamed ? {} : { title: '港の歌' }),
          scoreAbc: 'X:1\nM:4/4\nL:1/8\nK:D\nDEFG A2 A2 |]',
          expectedRevision,
        },
      });
      expect(response.status()).toBe(200);
    };
    await setName(false, 0);
    await button('再確認').click();
    await expect(heading('港の歌')).toBeVisible();
    await expect(page.getByText('1曲目 · 1チューン目 · 正式名')).toBeVisible();
    await setName(true, 1);
    await revokeBrowserSession(page);
    await button('再確認').click();
    await page.getByLabel(API_KEY_LABEL).fill(stack.adminApiKey);
    await button(OPEN_LABEL).click();
    await expect(heading('Gan Ainm')).toBeVisible();
    await expect(page.getByText('1曲目 · 1チューン目 · 無名曲')).toBeVisible();
  } finally {
    await deleteScratchAlbums();
    for (const id of [first, second]) {
      const tune = await request.get(url + '/' + id, { headers });
      const saved = (await tune.json()) as { revision: number };
      await request.delete(url + '/' + id + '?revision=' + String(saved.revision), { headers });
    }
  }
});
