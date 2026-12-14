import type { AdminArticleDetail, ApiResult } from '$lib/api/client';
import { render, screen } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** 管理APIとの継ぎ目だけを差し替え、保存中と失敗後の入力状態を確かめる。 */
const {
  getArticle,
  changeArticleDistribution,
  removeArticleTag,
  updateArticle,
  createArticle,
  listArticleTags,
  listSiteContents,
} = vi.hoisted(() => ({
  getArticle: vi.fn(),
  changeArticleDistribution: vi.fn(),
  removeArticleTag: vi.fn(),
  updateArticle: vi.fn(),
  createArticle: vi.fn(),
  listArticleTags: vi.fn<typeof import('$lib/api/client').listArticleTags>(),
  listSiteContents: vi.fn<typeof import('$lib/api/client').listSiteContents>(),
}));

vi.mock('$lib/api/client', () => ({
  getArticle,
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
  DISTRIBUTION_STATUS: { DRAFT: '草案' },
  getDistribution: vi
    .fn()
    .mockResolvedValue({ kind: 'ok', value: { name: '通販', status: 'DRAFT' } }),
  distributionFailureText: () => '通信結果を取得できません。',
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
