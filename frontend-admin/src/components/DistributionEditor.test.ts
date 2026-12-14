import { act, fireEvent, render, screen, within, waitFor } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { requestJson, CONFLICTING_UPDATE_TYPE, type ApiResult } from '$lib/api/http';
import type { DistributionDetail } from '$lib/api/distributions';
import DistributionEditor from './DistributionEditor.svelte';
import { recoveryKey } from '$lib/editor/editor-recovery';

vi.mock('$lib/api/http', async (importOriginal) => ({
  ...(await importOriginal<typeof import('$lib/api/http')>()),
  requestJson: vi.fn(),
}));

const DETAIL: DistributionDetail = {
  id: 'occasion-1',
  eventId: null,
  eventName: null,
  revision: 7,
  name: '秋の頒布',
  channel: '対面',
  distributor: '制作サークル',
  region: '東京',
  startsOn: null,
  endsOn: null,
  status: 'DRAFT',
  lines: [
    {
      id: 'line-1',
      albumId: 'album-1',
      albumTitle: '作品一',
      albumPublic: true,
      price: null,
      acquisitionMethod: '会場受付',
      albumReferenceLostAt: null,
    },
  ],
};
beforeEach(() => {
  vi.resetAllMocks();
  sessionStorage.clear();
  window.history.replaceState({}, '', '/admin/distributions/edit?distributionId=occasion-1');
  sessionStorage.setItem(
    'abservice.admin.session',
    JSON.stringify({
      token: 'abs_session_test',
      expiresAt: new Date(Date.now() + 1_800_000).toISOString(),
    }),
  );
  vi.mocked(requestJson).mockResolvedValue({ kind: 'ok', value: DETAIL });
});

describe('頒布機会の編集', () => {
  it.each([
    { id: DETAIL.id, revision: 8, eventId: null, eventName: null, lines: [] },
    { ...DETAIL, revision: 8, status: 'UNKNOWN' },
    { ...DETAIL, revision: 8, lines: [null] },
    {
      ...DETAIL,
      revision: 8,
      lines: DETAIL.lines.map((line) => ({ ...line, price: { amount: 10 } })),
    },
    { ...DETAIL, revision: 8, lines: [...DETAIL.lines, ...DETAIL.lines] },
  ])('解除応答が不完全なら元の詳細を保ち、明示照会まで再送を止める (%#)', async (value) => {
    vi.mocked(requestJson)
      .mockResolvedValueOnce({
        kind: 'ok',
        value: { ...DETAIL, eventId: 'event-1', eventName: '合同展' },
      })
      .mockResolvedValueOnce({ kind: 'ok', value });
    render(DistributionEditor, { mode: 'edit' });
    await userEvent.click(await screen.findByRole('button', { name: '関連付けを解除' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: '解除する' }),
    );
    await waitFor(() => {
      expect(document.body.style.pointerEvents).not.toBe('none');
    });
    expect(screen.getByRole('region', { name: '保存結果の確認' }).textContent).toContain(
      '保存結果を確認できません',
    );
    expect(screen.queryByText('保存しました。')).toBeNull();
    expect(screen.getByLabelText('頒布機会名')).toHaveProperty('value', DETAIL.name);
    expect(screen.getByRole('region', { name: '関連する開催回' }).textContent).toContain('合同展');
    expect(screen.getByRole('region', { name: '作品明細' }).textContent).toContain('作品一');
    expect(screen.getByRole('button', { name: '開催回を選ぶ' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: '関連付けを解除' })).toHaveProperty('disabled', true);
    expect(requestJson).toHaveBeenCalledTimes(2);
    await userEvent.click(screen.getByRole('button', { name: '最新を読み込む' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: '入力を破棄して読み込む' }),
    );
    await waitFor(() => {
      expect(document.body.style.pointerEvents).not.toBe('none');
    });
    expect(screen.getByRole('button', { name: '開催回を選ぶ' })).toHaveProperty('disabled', false);
    expect(screen.getByText('開催回の指定なし')).not.toBeNull();
    expect(requestJson).toHaveBeenCalledTimes(3);
  });
  it('候補IDのない応答では関連付けの変更や解除に進まない', async () => {
    render(DistributionEditor, { mode: 'edit' });
    const choose = await screen.findByRole('button', { name: '開催回を選ぶ' });
    vi.mocked(requestJson).mockResolvedValueOnce({
      kind: 'ok',
      value: { page: 0, totalPages: 1, items: [{ name: '候補', dayCount: 0 }] },
    });
    await userEvent.click(choose);
    expect((await screen.findByRole('alert')).textContent).toContain('開催回一覧');
    expect(screen.queryByRole('button', { name: 'この開催回を選ぶ' })).toBeNull();
    expect(requestJson).toHaveBeenCalledTimes(2);
  });
  it('別ページの同名開催回をIDで関連付け、競合したら再送しない', async () => {
    render(DistributionEditor, { mode: 'edit' });
    const choose = await screen.findByRole('button', { name: '開催回を選ぶ' });
    const name = screen.getByLabelText('頒布機会名');
    await userEvent.type(name, '追記');
    expect(choose).toHaveProperty('disabled', true);
    await userEvent.clear(name);
    await userEvent.type(name, DETAIL.name);
    const item = { id: 'event-1', name: '合同展', revision: 3, dayCount: 0 };
    const page = { items: [item], page: 0, totalPages: 2, size: 1, totalElements: 2 };
    vi.mocked(requestJson)
      .mockResolvedValueOnce({ kind: 'ok', value: page })
      .mockResolvedValueOnce({
        kind: 'ok',
        value: { ...page, page: 1, items: [{ ...item, id: 'event-2' }] },
      })
      .mockResolvedValueOnce({
        kind: 'failed',
        reason: 'http',
        status: 409,
        message: '競合',
        problem: { type: CONFLICTING_UPDATE_TYPE },
      });
    await userEvent.click(choose);
    await userEvent.click(screen.getByRole('button', { name: '次の開催回一覧' }));
    await userEvent.click(screen.getByRole('button', { name: 'この開催回を選ぶ' }));
    expect(requestJson).toHaveBeenCalledTimes(3);
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('event-2');
    await userEvent.click(within(dialog).getByRole('button', { name: '関連付ける' }));
    expect(requestJson).toHaveBeenLastCalledWith(
      expect.stringContaining('/distributions/occasion-1/event/event-2'),
      expect.objectContaining({ method: 'PUT', body: JSON.stringify({ expectedRevision: 7 }) }),
    );
    expect(choose).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: 'この開催回を選ぶ' })).toHaveProperty(
      'disabled',
      true,
    );
    await waitFor(() => {
      expect(document.body.style.pointerEvents).not.toBe('none');
    });
  });

  it.each([
    ['', null],
    ['0', { amount: 0, currencyCode: 'JPY' }],
  ] as const)('頒価入力 %s は未定と無料を区別して送る', async (amount, price) => {
    render(DistributionEditor, { mode: 'edit' });
    await userEvent.click(await screen.findByRole('button', { name: '明細を編集' }));
    const input = screen.getByLabelText('頒価（最小単位の整数）');
    await userEvent.clear(input);
    await userEvent.type(input, amount === '' ? '{Tab}' : amount);
    await userEvent.click(screen.getByRole('button', { name: '明細を保存' }));
    expect(requestJson).toHaveBeenLastCalledWith(
      expect.stringContaining('/distributions/occasion-1/lines/line-1'),
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({ price, acquisitionMethod: '会場受付', expectedRevision: 7 }),
      }),
    );
  });

  it('小数や不正な金額を0に変換して保存しない', async () => {
    render(DistributionEditor, { mode: 'edit' });
    await userEvent.click(await screen.findByRole('button', { name: '明細を編集' }));
    await userEvent.type(screen.getByLabelText('頒価（最小単位の整数）'), '1.5');
    await userEvent.click(screen.getByRole('button', { name: '明細を保存' }));
    expect((await screen.findByRole('alert')).textContent).toContain('0以上の整数');
    expect(requestJson).toHaveBeenCalledTimes(1);
  });

  it('共通条件に未保存入力があれば明細・状態変更を塞ぐ', async () => {
    render(DistributionEditor, { mode: 'edit' });
    await userEvent.type(await screen.findByLabelText('頒布機会名'), '変更');
    expect(screen.getByRole('button', { name: '明細を編集' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: '取消する' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: '作品を探す' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: '共通条件を保存' })).toHaveProperty(
      'disabled',
      false,
    );
  });

  it('明細編集中は共通条件と別明細操作で入力を上書きしない', async () => {
    render(DistributionEditor, { mode: 'edit' });
    await userEvent.click(await screen.findByRole('button', { name: '明細を編集' }));
    await userEvent.type(screen.getByLabelText('入手方法'), 'で手渡し');
    expect(screen.getByLabelText('頒布機会名')).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: '共通条件を保存' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: '確定する' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: '明細を削除' })).toHaveProperty('disabled', true);
  });

  it('競合時は入力を残して再送を塞ぎ、明示した再読込みで最新へ置き換える', async () => {
    render(DistributionEditor, { mode: 'edit' });
    const name = await screen.findByLabelText('頒布機会名');
    await userEvent.type(name, 'の訂正');
    vi.mocked(requestJson).mockResolvedValueOnce({
      kind: 'failed',
      reason: 'http',
      status: 409,
      message: '競合',
      problem: { type: CONFLICTING_UPDATE_TYPE },
    });
    await userEvent.click(screen.getByRole('button', { name: '共通条件を保存' }));
    expect((await screen.findByRole('region', { name: '保存結果の確認' })).textContent).toContain(
      '入力を保持',
    );
    expect(name).toHaveProperty('value', '秋の頒布の訂正');
    expect(screen.getByRole('button', { name: '共通条件を保存' })).toHaveProperty('disabled', true);
    await userEvent.click(screen.getByRole('button', { name: '最新を読み込む' }));
    expect(requestJson).toHaveBeenCalledTimes(2);
    vi.mocked(requestJson).mockResolvedValueOnce({
      kind: 'ok',
      value: { ...DETAIL, name: '別の保存', revision: 9 },
    });
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: '入力を破棄して読み込む' }),
    );
    expect(await screen.findByLabelText('頒布機会名')).toHaveProperty('value', '別の保存');
    await waitFor(() => {
      expect(document.body.style.pointerEvents).not.toBe('none');
    });
    expect(requestJson).toHaveBeenLastCalledWith(
      expect.stringContaining('/api/v1/admin/distributions/occasion-1'),
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('業務条件の409では入力を保持し、競合の再読込みを強制しない', async () => {
    render(DistributionEditor, { mode: 'edit' });
    await screen.findByLabelText('頒布機会名');
    vi.mocked(requestJson).mockResolvedValueOnce({
      kind: 'failed',
      reason: 'http',
      status: 409,
      message: '確定できません',
      problem: {
        type: 'urn:abservice:error:BUSINESS_RULE_VIOLATION',
        detail: '頒価を決めてください。',
      },
    });
    await userEvent.click(screen.getByRole('button', { name: '確定する' }));
    expect((await screen.findByRole('alert')).textContent).toContain('頒価を決めてください。');
    expect(screen.queryByRole('region', { name: '保存結果の確認' })).toBeNull();
    expect(screen.getByRole('button', { name: '明細を編集' })).toHaveProperty('disabled', false);
  });

  it('取消済みは失効した作品の旧IDと条件を残して読取り専用にする', async () => {
    vi.mocked(requestJson).mockResolvedValueOnce({
      kind: 'ok',
      value: {
        ...DETAIL,
        status: 'CANCELLED',
        lines: [
          {
            ...DETAIL.lines[0],
            albumTitle: null,
            albumPublic: null,
            price: { amount: 0, currencyCode: 'JPY' },
            albumReferenceLostAt: '2026-12-01T00:00:00Z',
          },
        ],
      },
    });
    render(DistributionEditor, { mode: 'edit' });
    expect(await screen.findByText('状態: 取消済み')).not.toBeNull();
    expect(screen.getByText('作品参照失効 — 旧作品ID: album-1')).not.toBeNull();
    expect(screen.getByText('無料（JPY） / 会場受付')).not.toBeNull();
    expect(screen.getByLabelText('頒布機会名')).toHaveProperty('disabled', true);
    expect(screen.queryByRole('button', { name: '明細を編集' })).toBeNull();
    expect(screen.queryByRole('button', { name: '確定する' })).toBeNull();
  });

  it('結果不明の登録は一覧へ移動して新規画面で復元しても再送できない', async () => {
    window.history.replaceState({}, '', '/admin/distributions/new');
    const mounted = render(DistributionEditor, { mode: 'new' });
    await userEvent.type(screen.getByLabelText('頒布機会名'), '通販');
    await userEvent.type(screen.getByLabelText('経路'), 'オンライン');
    vi.mocked(requestJson).mockResolvedValueOnce({
      kind: 'failed',
      reason: 'network',
      message: '接続失敗',
    });
    await userEvent.click(screen.getByRole('button', { name: '草案を登録' }));
    expect(await screen.findByText('頒布一覧で登録結果を確認してください。')).not.toBeNull();
    window.dispatchEvent(new Event('pagehide'));
    mounted.unmount();
    window.history.replaceState({}, '', '/admin/distributions');
    window.history.replaceState({}, '', '/admin/distributions/new');
    render(DistributionEditor, { mode: 'new' });
    await userEvent.click(await screen.findByRole('button', { name: '退避した入力を復元する' }));
    expect(screen.getByLabelText('頒布機会名')).toHaveProperty('value', '通販');
    const register = screen.getByRole('button', { name: '草案を登録' });
    expect(register).toHaveProperty('disabled', true);
    expect(screen.getByText('頒布一覧で登録結果を確認してください。')).not.toBeNull();
    await fireEvent.submit(register);
    expect(requestJson).toHaveBeenCalledTimes(1);
  });

  it('新規登録の応答待ちで離れても復元後の再送と遅い応答による状態変更を防ぐ', async () => {
    window.history.replaceState({}, '', '/admin/distributions/new');
    const pending = Promise.withResolvers<ApiResult<DistributionDetail>>();
    vi.mocked(requestJson).mockReturnValueOnce(pending.promise);
    const mounted = render(DistributionEditor, { mode: 'new' });
    await userEvent.type(screen.getByLabelText('頒布機会名'), '送信中の草案');
    await userEvent.type(screen.getByLabelText('経路'), 'オンライン');
    await userEvent.click(screen.getByRole('button', { name: '草案を登録' }));
    expect(requestJson).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event('pagehide'));
    mounted.unmount();
    render(DistributionEditor, { mode: 'new' });
    await userEvent.click(await screen.findByRole('button', { name: '退避した入力を復元する' }));
    expect(screen.getByRole('button', { name: '草案を登録' })).toHaveProperty('disabled', true);
    await act(() => {
      pending.resolve({ kind: 'ok', value: DETAIL });
    });
    expect(window.location.pathname).toBe('/admin/distributions/new');
    expect(screen.getByRole('button', { name: '草案を登録' })).toHaveProperty('disabled', true);
    window.dispatchEvent(new Event('pagehide'));
    expect(sessionStorage.getItem(recoveryKey({ editor: 'distribution', target: null }))).toContain(
      '送信中の草案',
    );
    expect(requestJson).toHaveBeenCalledTimes(1);
  });

  it.each(['未送信', '入力拒否'] as const)('%sの新規草案は復元後も明示登録できる', async (kind) => {
    window.history.replaceState({}, '', '/admin/distributions/new');
    const mounted = render(DistributionEditor, { mode: 'new' });
    await userEvent.type(screen.getByLabelText('頒布機会名'), '復元する草案');
    await userEvent.type(screen.getByLabelText('経路'), 'オンライン');
    vi.mocked(requestJson).mockResolvedValueOnce({
      kind: 'failed',
      reason: 'http',
      status: 400,
      message: '入力拒否',
    });
    await (kind === '入力拒否'
      ? userEvent.click(screen.getByRole('button', { name: '草案を登録' }))
      : Promise.resolve());
    window.dispatchEvent(new Event('pagehide'));
    mounted.unmount();
    vi.mocked(requestJson).mockReset().mockResolvedValue({ kind: 'ok', value: DETAIL });
    render(DistributionEditor, { mode: 'new' });
    await userEvent.click(await screen.findByRole('button', { name: '退避した入力を復元する' }));
    expect(screen.getByLabelText('頒布機会名')).toHaveProperty('value', '復元する草案');
    expect(screen.getByRole('button', { name: '草案を登録' })).toHaveProperty('disabled', false);
    await userEvent.click(screen.getByRole('button', { name: '草案を登録' }));
    expect(requestJson).toHaveBeenCalledTimes(1);
    expect(requestJson).toHaveBeenLastCalledWith(
      expect.stringContaining('/api/v1/distributions'),
      expect.objectContaining({ method: 'POST' }),
    );
  });
  it.each(['new', 'edit'] as const)(
    '旧形式の%s退避は新規登録だけを確認待ちにする',
    async (mode) => {
      const target = mode === 'new' ? null : DETAIL.id;
      window.history.replaceState(
        {},
        '',
        mode === 'new'
          ? '/admin/distributions/new'
          : '/admin/distributions/edit?distributionId=occasion-1',
      );
      sessionStorage.setItem(
        recoveryKey({ editor: 'distribution', target }),
        JSON.stringify({
          version: 1,
          editor: 'distribution',
          target,
          revision: target === null ? null : DETAIL.revision,
          savedAt: new Date().toISOString(),
          values: {
            context: {
              name: '旧形式の入力',
              channel: 'オンライン',
              distributor: '',
              region: '',
              startsOn: null,
              endsOn: null,
            },
            lineEdit: null,
          },
        }),
      );
      render(DistributionEditor, { mode });
      await userEvent.click(await screen.findByRole('button', { name: '退避した入力を復元する' }));
      expect(screen.getByLabelText('頒布機会名')).toHaveProperty('value', '旧形式の入力');
      expect(
        screen.getByRole('button', { name: mode === 'new' ? '草案を登録' : '共通条件を保存' }),
      ).toHaveProperty('disabled', mode === 'new');
    },
  );
  it('同じタブで明細入力を復元し、退避世代が古い場合は再保存せず最新確認へ進む', async () => {
    const mounted = render(DistributionEditor, { mode: 'edit' });
    await userEvent.click(await screen.findByRole('button', { name: '明細を編集' }));
    await userEvent.type(screen.getByLabelText('頒価（最小単位の整数）'), '900');
    window.dispatchEvent(new Event('pagehide'));
    const key = recoveryKey({ editor: 'distribution', target: DETAIL.id });
    expect(sessionStorage.getItem(key)).toContain('900');
    mounted.unmount();
    vi.mocked(requestJson).mockResolvedValue({ kind: 'ok', value: { ...DETAIL, revision: 8 } });
    render(DistributionEditor, { mode: 'edit' });
    await userEvent.click(await screen.findByRole('button', { name: '退避した入力を復元する' }));
    expect(screen.getByLabelText('頒価（最小単位の整数）')).toHaveProperty('value', '900');
    expect(screen.getByRole('button', { name: '明細を保存' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('region', { name: '保存結果の確認' }).textContent).toContain(
      '入力を保持',
    );
    expect(requestJson).toHaveBeenCalledTimes(2);
    await userEvent.click(screen.getByRole('button', { name: '最新を読み込む' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: '入力を破棄して読み込む' }),
    );
    await waitFor(() => {
      expect(sessionStorage.getItem(key)).toBeNull();
      expect(document.body.style.pointerEvents).not.toBe('none');
    });
    expect(screen.queryByRole('form', { name: '明細の入力' })).toBeNull();
  });
});
