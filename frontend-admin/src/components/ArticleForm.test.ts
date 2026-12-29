import type { AdminArticleDetail, ApiResult } from '$lib/api/client';
import { render, screen } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** 管理APIとの継ぎ目だけを差し替え、保存中と失敗後の入力状態を確かめる。 */
const {
  getArticle,
  listAlbums,
  changeArticleMenu,
  selectArticleDays,
  changeArticleDistribution,
  removeArticleTag,
  updateArticle,
  createArticle,
  listArticleTags,
  listSiteContents,
} = vi.hoisted(() => ({
  getArticle: vi.fn(),
  listAlbums: vi.fn(),
  changeArticleMenu: vi.fn(),
  selectArticleDays: vi.fn(),
  changeArticleDistribution: vi.fn(),
  removeArticleTag: vi.fn(),
  updateArticle: vi.fn(),
  createArticle: vi.fn(),
  listArticleTags: vi.fn<typeof import('$lib/api/client').listArticleTags>(),
  listSiteContents: vi.fn<typeof import('$lib/api/client').listSiteContents>(),
}));

vi.mock('$lib/api/client', () => ({
  getArticle,
  listAlbums,
  changeArticleMenu,
  selectArticleDays,
  changeArticleDistribution,
  removeArticleTag,
  updateArticle,
  createArticle,
  listArticleTags,
  listSiteContents,
  addArticleTag: vi.fn(),
  getAlbum: vi.fn(),
  searchAlbums: vi.fn(),
  setArticleAlbum: vi.fn(),
  removeArticleAlbum: vi.fn(),
}));

vi.mock('$lib/api/sessions', async (original) => ({
  ...(await original<typeof import('$lib/api/sessions')>()),
  exchangeSession: vi.fn().mockResolvedValue({
    kind: 'ok',
    value: { token: 'abs_session_mock', expiresAt: new Date(Date.now() + 1_800_000).toISOString() },
  }),
}));

vi.mock('$lib/api/distributions', () => ({
  DISTRIBUTION_STATUS: { DRAFT: '草案', CONFIRMED: '確定' },
  getDistribution: vi
    .fn()
    .mockResolvedValue({ kind: 'ok', value: { name: '通販', status: 'DRAFT' } }),
  distributionFailureText: () => '通信結果を取得できません。',
}));

vi.mock('$lib/api/events', () => ({
  EVENT_STATUS: { CONFIRMED: '配置確定' },
  getEvent: vi.fn().mockResolvedValue({
    kind: 'ok',
    value: {
      name: '春の音市',
      days: ['14', '15', '16'].map((id) => ({
        id,
        date: '2027-03-' + id,
        listingRequested: id !== '16',
        status: 'CONFIRMED',
        spaceNumber: 'A-' + id,
      })),
    },
  }),
}));

const { default: ArticleForm } = await import('./ArticleForm.svelte');

const ARTICLE_ID = '01a0233d-d25a-7c3b-924f-236ee154fecc';
const detail = {
  articleId: ARTICLE_ID,
  articleType: 'NOTE',
  revision: 3,
  title: '記事',
  body: '本文',
  bodyFormat: 'PLAIN_TEXT',
  introShort: '紹介文',
  publishedAt: null,
  updatedAtBusiness: null,
  publicFlag: false,
  distributionIds: [],
  events: [],
  eventDetails: [],
  menuAlbums: [],
  tags: [],
} satisfies AdminArticleDetail;

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  window.history.replaceState({}, '', `/?articleId=${ARTICLE_ID}`);
  sessionStorage.setItem(
    'abservice.admin.session',
    JSON.stringify({
      token: 'abs_session_test',
      expiresAt: new Date(Date.now() + 1_800_000).toISOString(),
    }),
  );
  getArticle.mockResolvedValue({ kind: 'ok', value: detail });
  listArticleTags.mockResolvedValue({ kind: 'ok', value: [] });
  listSiteContents.mockResolvedValue({ kind: 'ok', value: [] });
});

describe('記事の保存と入力状態', () => {
  it('新譜紹介のない記事で掲載を切り替え、本文の編集中も保存後の世代を引き継ぐ', async () => {
    const event = { ...detail, articleType: 'EVENT' };
    const album = { albumId: 'one', title: '旧作', published: true };
    getArticle.mockResolvedValueOnce({ kind: 'ok', value: event });
    listAlbums.mockResolvedValueOnce({
      kind: 'ok',
      value: {
        items: [
          { ...album, publishedAt: '2026-01-01' },
          { albumId: 'two', title: '未公開', publishedAt: null },
        ],
        page: 0,
        totalPages: 1,
      },
    });
    render(ArticleForm, { mode: 'edit' });
    await userEvent.type(await screen.findByLabelText('タイトル'), '改');
    await userEvent.click(screen.getByRole('button', { name: 'お品書きの作品を選ぶ' }));
    const add = await screen.findByRole('button', { name: '旧作をお品書きに追加' });
    expect(screen.queryByText('未公開')).toBeNull();
    changeArticleMenu.mockResolvedValueOnce({
      kind: 'ok',
      value: { articleId: ARTICLE_ID, revision: 4 },
    });
    getArticle.mockResolvedValueOnce({
      kind: 'ok',
      value: { ...event, revision: 4, menuAlbums: [album] },
    });
    await userEvent.click(add);
    expect(changeArticleMenu).toHaveBeenCalledWith(expect.anything(), ARTICLE_ID, 'one', 3, 'PUT');
    const remove = await screen.findByRole('button', { name: '旧作をお品書きから外す' });
    changeArticleMenu.mockResolvedValueOnce({
      kind: 'ok',
      value: { articleId: ARTICLE_ID, revision: 5 },
    });
    getArticle.mockResolvedValueOnce({ kind: 'ok', value: { ...event, revision: 5 } });
    await userEvent.click(remove);
    expect(changeArticleMenu).toHaveBeenLastCalledWith(
      expect.anything(),
      ARTICLE_ID,
      'one',
      4,
      'DELETE',
    );
    await screen.findByText('掲載作品はありません。');
    updateArticle.mockResolvedValueOnce({ kind: 'ok', value: { revision: 6 } });
    await userEvent.click(screen.getByRole('button', { name: '保存する' }));
    expect(updateArticle).toHaveBeenCalledWith(
      expect.anything(),
      ARTICLE_ID,
      expect.objectContaining({ title: '記事改', articleType: 'EVENT' }),
      5,
    );
  });
  it.each([
    { name: '空の更新応答', value: null },
    { name: '更新後の認証切れ', value: { articleId: ARTICLE_ID, revision: 4 } },
  ])('お品書きの$nameでは入力を保持し、読み直すまで次の保存を止める', async ({ value }) => {
    const event = {
      ...detail,
      articleType: 'EVENT',
      menuAlbums: [{ albumId: 'one', title: '旧作', published: true }],
    };
    getArticle.mockResolvedValueOnce({ kind: 'ok', value: event });
    changeArticleMenu.mockResolvedValueOnce({ kind: 'ok', value });
    render(ArticleForm, { mode: 'edit' });
    await userEvent.type(await screen.findByLabelText('タイトル'), '改');
    const authorize = async (): Promise<void> => {
      await screen.findByText(/入力した内容は保持しています。鍵を入れ直し、未保存の入力を控えて/);
      expect(screen.queryByText(/続けて保存できます/)).toBeNull();
      await userEvent.type(await screen.findByLabelText('管理APIの鍵'), 'dummy');
      await userEvent.click(screen.getByRole('button', { name: '開く' }));
    };
    getArticle.mockResolvedValueOnce(
      value === null
        ? { kind: 'ok', value: { ...event, revision: 4, menuAlbums: [] } }
        : { kind: 'unauthorized', status: 401 },
    );
    await userEvent.click(screen.getByRole('button', { name: '旧作をお品書きから外す' }));
    await (value === null ? undefined : authorize());
    await screen.findByText('参照の変更結果を確認できません');
    await screen.findByDisplayValue('記事改');
    expect(screen.getByRole('button', { name: '保存する' })).toHaveProperty('disabled', true);
    getArticle.mockResolvedValue({ kind: 'ok', value: { ...event, revision: 4, menuAlbums: [] } });
    await userEvent.click(screen.getByRole('button', { name: '最新を読み込む' }));
    await screen.findByText('掲載作品はありません。');
    expect(screen.getByRole('button', { name: '保存する' })).toHaveProperty('disabled', false);
  });
  it('イベント参加の新譜・新刊は見出しに依存せず、保存済みの指定を維持できる', async () => {
    getArticle.mockResolvedValueOnce({
      kind: 'ok',
      value: { ...detail, articleType: 'ALBUM', albumReferences: [] },
    });
    updateArticle.mockResolvedValueOnce({ kind: 'ok', value: { revision: 4 } });
    render(ArticleForm, { mode: 'edit' });
    const type = await screen.findByLabelText('種別');
    expect(type).toHaveProperty('value', 'EVENT');
    expect(screen.queryByRole('option', { name: '作品紹介' })).toBeNull();
    expect(screen.getByLabelText('新譜・新刊あり')).toHaveProperty('checked', true);
    await userEvent.type(screen.getByLabelText('タイトル'), '改');
    await userEvent.click(screen.getByRole('button', { name: '保存する' }));
    expect(updateArticle).toHaveBeenCalledWith(
      expect.anything(),
      ARTICLE_ID,
      expect.objectContaining({ articleType: 'ALBUM', title: '記事改' }),
      3,
    );
  });
  it('通常のイベント参加から新譜・新刊ありに切り替え、保存後に作品を選べる', async () => {
    getArticle.mockResolvedValueOnce({
      kind: 'ok',
      value: { ...detail, articleType: 'EVENT', title: '新刊' },
    });
    updateArticle.mockResolvedValueOnce({ kind: 'ok', value: { revision: 4 } });
    render(ArticleForm, { mode: 'edit' });
    const toggle = await screen.findByLabelText('新譜・新刊あり');
    expect(toggle).toHaveProperty('checked', false);
    await userEvent.click(toggle);
    expect(screen.queryByLabelText('探す語')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: '保存する' }));
    await screen.findByLabelText('探す語');
    await userEvent.click(toggle);
    updateArticle.mockResolvedValueOnce({ kind: 'ok', value: { revision: 5 } });
    await userEvent.click(screen.getByRole('button', { name: '保存する' }));
    expect(updateArticle).toHaveBeenLastCalledWith(
      expect.anything(),
      ARTICLE_ID,
      expect.objectContaining({ articleType: 'EVENT' }),
      4,
    );
  });
  const occasion = {
    id: 'sale',
    revision: 1,
    name: '春',
    status: 'CONFIRMED' as const,
    channel: '催事',
    distributor: '楽団',
    region: '',
    startsOn: null,
    endsOn: null,
    eventId: 'spring',
    eventName: '春の音市',
    lines: [],
  };

  it('頒布機会の取得失敗時には選択済みの日程を解除できない', async () => {
    const { getDistribution } = await import('$lib/api/distributions');
    vi.mocked(getDistribution).mockResolvedValueOnce({
      kind: 'failed',
      reason: 'timeout',
      message: 'timeout',
    });
    getArticle.mockResolvedValueOnce({
      kind: 'ok',
      value: {
        ...detail,
        distributionIds: ['sale'],
        events: [{ distributionId: 'sale', dayId: '15', visible: true }],
      },
    });
    render(ArticleForm, { mode: 'edit' });
    await screen.findByText('頒布機会を再取得');
    expect(screen.queryByText('掲載日程（1日選択）')).toBeNull();
    expect(screen.queryByText('掲載日程を保存')).toBeNull();
    expect(selectArticleDays).not.toHaveBeenCalled();
  });
  it('初回の選択状態が欠けていれば編集を開始しない', async () => {
    getArticle.mockResolvedValueOnce({ kind: 'ok', value: { ...detail, events: undefined } });
    render(ArticleForm, { mode: 'edit' });
    await screen.findByText(/記事の掲載日程を確認できません/);
    expect(screen.queryByText('保存する')).toBeNull();
  });
  it('別の版では日程の警告を保ち、編集中の見出しとプレビューを残す', async () => {
    getArticle
      .mockResolvedValueOnce({ kind: 'ok', value: detail })
      .mockResolvedValueOnce({ kind: 'ok', value: { ...detail, revision: 4 } });
    render(ArticleForm, { mode: 'edit' });
    const title = await screen.findByLabelText('タイトル');
    await userEvent.type(title, '入力中');
    await userEvent.click(await screen.findByText('関連情報を更新'));
    await screen.findByText(/記事の版が変わった/);
    await screen.findByTitle('公開記事のプレビュー');
    expect(title).toHaveProperty('value', '記事入力中');
    getArticle.mockResolvedValueOnce({ kind: 'ok', value: { ...detail, revision: 4 } });
    await userEvent.selectOptions(screen.getByLabelText('種別'), 'EVENT');
    await userEvent.click(screen.getByLabelText('新譜・新刊あり'));
    await screen.findByText(/記事の版が変わった/);
    expect(getArticle).toHaveBeenCalledTimes(3);
    await screen.findByTitle('公開記事のプレビュー');
    await userEvent.click(await screen.findByText('関連情報を更新'));
    await screen.findByTitle('公開記事のプレビュー');
    expect(screen.queryByText(/掲載日の選択を確認できない/)).toBeNull();
    expect(title).toHaveProperty('value', '記事入力中');
  });
  it('同じ版の関連情報から選択が消えた場合も選択済みの日を維持する', async () => {
    const { getDistribution } = await import('$lib/api/distributions');
    vi.mocked(getDistribution).mockResolvedValueOnce({ kind: 'ok', value: occasion });
    const linked = { ...detail, distributionIds: ['sale'] };
    const selected = {
      ...linked,
      events: [{ distributionId: 'sale', dayId: '14', visible: true }],
    };
    getArticle
      .mockResolvedValueOnce({ kind: 'ok', value: selected })
      .mockResolvedValueOnce({ kind: 'ok', value: linked })
      .mockResolvedValueOnce({
        kind: 'ok',
        value: { ...selected, events: [{ distributionId: 'sale', dayId: '14', visible: false }] },
      });
    render(ArticleForm, { mode: 'edit' });
    await userEvent.click(await screen.findByText('関連情報を更新'));
    await screen.findByText(/掲載日の選択を確認できない/);
    await userEvent.click(await screen.findByText('掲載日程（1日選択）'));
    expect(await screen.findByLabelText(/A-14/)).toHaveProperty('checked', true);
    await userEvent.click(await screen.findByText('関連情報を更新'));
    await screen.findByTitle('公開記事のプレビュー');
    expect(screen.queryByText(/掲載日の選択を確認できない/)).toBeNull();
  });
  it('日程保存時に他の頒布機会の選択が消えたら保存を止める', async () => {
    const { getDistribution } = await import('$lib/api/distributions');
    vi.mocked(getDistribution)
      .mockResolvedValueOnce({ kind: 'ok', value: occasion })
      .mockResolvedValueOnce({ kind: 'ok', value: { ...occasion, id: 'other' } });
    const linked = { ...detail, distributionIds: ['sale', 'other'] };
    getArticle
      .mockResolvedValueOnce({
        kind: 'ok',
        value: { ...linked, events: [{ distributionId: 'other', dayId: '14', visible: false }] },
      })
      .mockResolvedValueOnce({
        kind: 'ok',
        value: {
          ...linked,
          revision: 4,
          events: [{ distributionId: 'sale', dayId: '15', visible: true }],
        },
      });
    selectArticleDays.mockResolvedValueOnce({
      kind: 'ok',
      value: { articleId: ARTICLE_ID, distributionIds: linked.distributionIds, revision: 4 },
    });
    render(ArticleForm, { mode: 'edit' });
    await userEvent.click(await screen.findByText('掲載日程（0日選択）'));
    await userEvent.click(await screen.findByLabelText(/A-15/));
    await userEvent.click(screen.getByText('掲載日程を保存'));
    await screen.findByText('参照の変更結果を確認できません');
    expect(screen.getByRole('button', { name: '保存する' })).toHaveProperty('disabled', true);
  });
  it.each(['2027-13-14', '2027-02-29', '2027-04-31'])(
    '存在しない日付 %s を描画しない',
    async (date) => {
      getArticle.mockResolvedValueOnce({
        kind: 'ok',
        value: {
          ...detail,
          eventDetails: [
            {
              name: '春',
              country: null,
              region: null,
              locality: null,
              days: [{ date, spaceNumber: null }],
            },
          ],
        },
      });
      render(ArticleForm, { mode: 'edit' });
      await screen.findByText(/記事の掲載日程を確認できません/);
    },
  );
  it.each([
    { menuAlbums: [null] },
    { menuAlbums: undefined },
    { events: [null] },
    { eventDetails: [{ name: '春', days: [null] }] },
  ])('掲載日の読み戻しに欠損があれば再取得まで保存を止める', async (broken) => {
    const { getDistribution } = await import('$lib/api/distributions');
    vi.mocked(getDistribution).mockResolvedValueOnce({ kind: 'ok', value: occasion });
    const linked = { ...detail, distributionIds: ['sale'] };
    getArticle.mockResolvedValueOnce({ kind: 'ok', value: linked }).mockResolvedValueOnce({
      kind: 'ok',
      value: {
        ...linked,
        revision: 4,
        events: [{ distributionId: 'sale', dayId: '15', visible: true }],
        ...broken,
      },
    });
    selectArticleDays.mockResolvedValueOnce({
      kind: 'ok',
      value: { articleId: ARTICLE_ID, distributionIds: ['sale'], revision: 4 },
    });
    render(ArticleForm, { mode: 'edit' });
    await userEvent.click(await screen.findByText('掲載日程（0日選択）'));
    await userEvent.click(await screen.findByLabelText(/A-15/));
    await userEvent.click(screen.getByText('掲載日程を保存'));
    await screen.findByText('参照の変更結果を確認できません');
    expect(screen.getByRole('button', { name: '保存する' })).toHaveProperty('disabled', true);
  });
  it('掲載希望のある全日を選び、一部を外して保存し、読み直した編集世代を照合する', async () => {
    const { getDistribution } = await import('$lib/api/distributions');
    vi.mocked(getDistribution).mockResolvedValueOnce({ kind: 'ok', value: occasion });
    const linked = { ...detail, distributionIds: ['sale'] };
    getArticle.mockResolvedValueOnce({ kind: 'ok', value: linked }).mockResolvedValueOnce({
      kind: 'ok',
      value: {
        ...linked,
        revision: 4,
        events: [{ distributionId: 'sale', dayId: '15', visible: true }],
      },
    });
    selectArticleDays.mockResolvedValueOnce({
      kind: 'ok',
      value: { articleId: ARTICLE_ID, distributionIds: ['sale'], revision: 4 },
    });
    render(ArticleForm, { mode: 'edit' });
    await userEvent.click(await screen.findByText('掲載日程（0日選択）'));
    await userEvent.click(await screen.findByText('全日を選択'));
    expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(2);
    await userEvent.click(screen.getByLabelText(/A-14/));
    await userEvent.click(screen.getByText('掲載日程を保存'));
    expect(await screen.findByText('掲載日程（1日選択）')).toBeTruthy();
    expect(selectArticleDays).toHaveBeenCalledWith(expect.anything(), ARTICLE_ID, 'sale', 3, [
      '15',
    ]);
  });

  it.each(['network', 'timeout', 'invalid-response'])(
    '機会の解除結果が不明なら再取得まで保存を止める（%s）',
    async (reason) => {
      getArticle.mockResolvedValueOnce({
        kind: 'ok',
        value: { ...detail, distributionIds: ['test-id'] },
      });
      changeArticleDistribution.mockResolvedValueOnce({
        kind: 'failed',
        reason,
        message: '通信エラー',
      });
      render(ArticleForm, { mode: 'edit' });
      const title = await screen.findByLabelText('タイトル');
      await userEvent.type(title, '改');
      const remove = await screen.findByRole('button', { name: '参照を外す' });
      await userEvent.click(remove);
      await screen.findByText('参照の変更結果を確認できません');
      expect(title).toHaveProperty('value', '記事改');
      expect(remove).toHaveProperty('disabled', true);
      expect(screen.getByRole('button', { name: '頒布機会を探す' })).toHaveProperty(
        'disabled',
        true,
      );
      const save = screen.getByRole('button', { name: '保存する' });
      expect(save).toHaveProperty('disabled', true);
      await userEvent.click(save);
      expect(updateArticle).not.toHaveBeenCalled();
      getArticle.mockResolvedValueOnce({
        kind: 'ok',
        value: { ...detail, title: '取得し直した記事', revision: 4 },
      });
      await userEvent.click(screen.getByRole('button', { name: '最新を読み込む' }));
      await screen.findByDisplayValue('取得し直した記事');
      expect(screen.queryByRole('button', { name: '参照を外す' })).toBeNull();
      expect(screen.getByRole('button', { name: '保存する' })).toHaveProperty('disabled', false);
    },
  );

  it('解除結果が不明ならタグ操作後の再認証をまたいで入力と保存制限を保つ', async () => {
    getArticle.mockResolvedValueOnce({
      kind: 'ok',
      value: {
        ...detail,
        tags: [{ tagId: 'tag-test', name: '試験' }],
        distributionIds: ['test-id'],
      },
    });
    changeArticleDistribution.mockResolvedValueOnce({
      kind: 'failed',
      reason: 'network',
      message: '通信エラー',
    });
    removeArticleTag.mockResolvedValueOnce({ kind: 'unauthorized', status: 401 });
    render(ArticleForm, { mode: 'edit' });
    await userEvent.type(await screen.findByLabelText('タイトル'), '改');
    await userEvent.click(screen.getByRole('button', { name: '参照を外す' }));
    await screen.findByText('参照の変更結果を確認できません');
    await userEvent.click(screen.getByRole('button', { name: '外す' }));
    await userEvent.type(await screen.findByLabelText('管理APIの鍵'), 'dummy');
    await userEvent.click(screen.getByRole('button', { name: '開く' }));
    await screen.findByDisplayValue('記事改');
    expect(getArticle).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: '保存する' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: '参照を外す' })).toHaveProperty('disabled', true);
    await userEvent.click(screen.getByRole('button', { name: '最新を読み込む' }));
    expect(await screen.findByLabelText('タイトル')).toHaveProperty('value', '記事');
    expect(screen.queryByRole('button', { name: '参照を外す' })).toBeNull();
    expect(screen.getByRole('button', { name: '保存する' })).toHaveProperty('disabled', false);
  });

  it.each(['timeout', 'success'])(
    '解除の応答前にタグ操作で再認証したら旧応答後も読み直しを求める（%s）',
    async (outcome) => {
      getArticle.mockResolvedValueOnce({
        kind: 'ok',
        value: {
          ...detail,
          tags: [{ tagId: 'tag-test', name: '試験' }],
          distributionIds: ['test-id'],
        },
      });
      const pending = Promise.withResolvers<ApiResult<unknown>>();
      changeArticleDistribution.mockReturnValueOnce(pending.promise);
      removeArticleTag.mockResolvedValueOnce({ kind: 'unauthorized', status: 401 });
      render(ArticleForm, { mode: 'edit' });
      await userEvent.type(await screen.findByLabelText('タイトル'), '改');
      await userEvent.click(screen.getByRole('button', { name: '参照を外す' }));
      await userEvent.click(screen.getByRole('button', { name: '外す' }));
      await userEvent.type(await screen.findByLabelText('管理APIの鍵'), 'dummy');
      await userEvent.click(screen.getByRole('button', { name: '開く' }));
      await screen.findByDisplayValue('記事改');
      expect(getArticle).toHaveBeenCalledTimes(1);
      pending.resolve(
        outcome === 'timeout'
          ? { kind: 'failed', reason: 'timeout', message: 'タイムアウト' }
          : { kind: 'ok', value: { articleId: ARTICLE_ID, revision: 4, distributionIds: [] } },
      );
      await pending.promise;
      await screen.findByText('参照の変更結果を確認できません');
      expect(screen.getByRole('button', { name: '保存する' })).toHaveProperty('disabled', true);
      expect(screen.getByRole('button', { name: '参照を外す' })).toHaveProperty('disabled', true);
      await userEvent.click(screen.getByRole('button', { name: '最新を読み込む' }));
      expect(await screen.findByLabelText('タイトル')).toHaveProperty('value', '記事');
      expect(screen.queryByRole('button', { name: '参照を外す' })).toBeNull();
      expect(screen.getByRole('button', { name: '保存する' })).toHaveProperty('disabled', false);
    },
  );

  it('保存中は入力と二重送信を防ぎ、通信失敗後は入力を保って編集を再開できる', async () => {
    const pending = Promise.withResolvers<ApiResult<unknown>>();
    updateArticle.mockReturnValueOnce(pending.promise);
    render(ArticleForm, { mode: 'edit' });
    const title = await screen.findByLabelText('タイトル');
    const body = screen.getByLabelText('本文', { exact: true });
    const intro = screen.getByLabelText('ショート紹介文');
    const type = screen.getByLabelText('種別');
    const format = screen.getByLabelText('本文の形式');
    await userEvent.type(title, '改');
    await userEvent.type(body, 'を編集');
    await userEvent.type(intro, 'を編集');
    await userEvent.selectOptions(type, 'NEWS');
    await userEvent.selectOptions(format, 'MARKDOWN');
    await userEvent.click(screen.getByRole('button', { name: '保存する' }));

    [title, body, intro, type, format].forEach((field) => {
      expect(field.matches(':disabled')).toBe(true);
    });
    const saving = screen.getByRole('button', { name: '保存しています…' });
    expect(saving).toHaveProperty('disabled', true);
    await userEvent.click(saving);
    expect(updateArticle).toHaveBeenCalledTimes(1);

    pending.resolve({ kind: 'failed', reason: 'network', message: '通信できませんでした。' });
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      '通信できませんでした。',
    );
    expect(title).toHaveProperty('value', '記事改');
    expect(body).toHaveProperty('value', '本文を編集');
    expect(intro).toHaveProperty('value', '紹介文を編集');
    expect(type).toHaveProperty('value', 'NEWS');
    expect(format).toHaveProperty('value', 'MARKDOWN');
    [title, body, intro, type, format].forEach((field) => {
      expect(field.matches(':disabled')).toBe(false);
    });
    expect(screen.getByRole('button', { name: '保存する' })).toHaveProperty('disabled', false);
    await userEvent.type(title, '続');
    expect(title).toHaveProperty('value', '記事改続');
    expect(updateArticle).toHaveBeenCalledTimes(1);
    expect(createArticle).not.toHaveBeenCalled();
  });
});
