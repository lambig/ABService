import { act, render, screen, within, waitFor } from '@testing-library/svelte';
import { userEvent } from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { requestJson, CONFLICTING_UPDATE_TYPE, type ApiResult } from '$lib/api/http';
import type { EventDetail } from '$lib/api/events';
import EventEditor from './EventEditor.svelte';
vi.mock('$lib/api/http', async (importOriginal) => ({
  ...(await importOriginal<typeof import('$lib/api/http')>()),
  requestJson: vi.fn(),
}));
const DETAIL: EventDetail = {
  id: 'event-1',
  revision: 7,
  name: '二日間の催事',
  country: null,
  region: null,
  locality: null,
  timeZone: null,
  days: [
    {
      id: 'day-1',
      date: null,
      status: 'NONE',
      spaceNumber: null,
      declineReason: null,
      listingRequested: false,
    },
  ],
};
beforeEach(() => {
  vi.resetAllMocks();
  sessionStorage.clear();
  window.history.replaceState({}, '', '/admin/events/edit?eventId=event-1');
  sessionStorage.setItem(
    'abservice.admin.session',
    JSON.stringify({
      token: 'abs_session_test',
      expiresAt: new Date(Date.now() + 1_800_000).toISOString(),
    }),
  );
  vi.mocked(requestJson).mockResolvedValue({ kind: 'ok', value: DETAIL });
});
describe('開催回の編集', () => {
  it.each([{}, null, { ...DETAIL, revision: 1.5 }, { ...DETAIL, days: [null] }])(
    '登録の成功応答が不正なら入力とURLを保ち、再送を防ぐ (%j)',
    async (body) => {
      const http = await vi.importActual<typeof import('$lib/api/http')>('$lib/api/http');
      vi.mocked(requestJson).mockImplementationOnce((url, init) =>
        http.requestJson(url, init, () => Promise.resolve(Response.json(body, { status: 201 }))),
      );
      window.history.replaceState({}, '', '/admin/events/new');
      const mounted = render(EventEditor, { mode: 'new' });
      await userEvent.type(screen.getByLabelText('開催回名'), '確認中');
      await userEvent.click(screen.getByRole('button', { name: '開催回を登録' }));
      await screen.findByRole('region', { name: '保存結果の確認' });
      expect(screen.queryByText('保存しました。')).toBeNull();
      expect(window.location.pathname).toBe('/admin/events/new');
      expect(screen.getByLabelText('開催回名')).toHaveProperty('value', '確認中');
      mounted.unmount();
      render(EventEditor, { mode: 'new' });
      await userEvent.click(await screen.findByRole('button', { name: '退避した入力を復元する' }));
      expect(screen.getByLabelText('開催回名')).toHaveProperty('value', '確認中');
      expect(screen.getByRole('button', { name: '開催回を登録' })).toHaveProperty('disabled', true);
      expect(requestJson).toHaveBeenCalledTimes(1);
    },
  );
  it.each([
    { ...DETAIL, id: 'another' },
    { ...DETAIL, revision: -1 },
    { ...DETAIL, days: [...DETAIL.days, ...DETAIL.days] },
  ])('対象や世代、日程IDを確認できない詳細は採用しない (%j)', async (value) => {
    vi.mocked(requestJson).mockResolvedValueOnce({ kind: 'ok', value });
    render(EventEditor, { mode: 'edit' });
    expect((await screen.findByRole('alert')).textContent).toContain(
      '開催回の応答を確認できません。',
    );
    expect(screen.queryByLabelText('開催回名')).toBeNull();
  });
  it.each(['送信中', 'タイムアウト'])(
    '日程追加の%sに同じ世代を読み直して復元しても再送しない',
    async (stage) => {
      const mounted = render(EventEditor, { mode: 'edit' });
      await userEvent.click(await screen.findByRole('button', { name: '日程を追加' }));
      const pending = Promise.withResolvers<ApiResult<EventDetail>>();
      vi.mocked(requestJson).mockReturnValueOnce(pending.promise);
      await userEvent.click(screen.getByRole('button', { name: '日程を登録' }));
      await (stage === 'タイムアウト'
        ? act(() => {
            pending.resolve({ kind: 'failed', reason: 'timeout', message: '結果不明' });
          })
        : Promise.resolve());
      window.dispatchEvent(new Event('pagehide'));
      mounted.unmount();
      render(EventEditor, { mode: 'edit' });
      await userEvent.click(await screen.findByRole('button', { name: '退避した入力を復元する' }));
      expect(screen.getByRole('region', { name: '保存結果の確認' }).textContent).toContain(
        '保存結果を確認できません',
      );
      expect(screen.getByRole('button', { name: '最新を読み込む' })).toHaveProperty(
        'disabled',
        false,
      );
      expect(screen.getByRole('button', { name: '日程を登録' })).toHaveProperty('disabled', true);
      expect(requestJson).toHaveBeenCalledTimes(3);
    },
  );
  it('保存済みの不参加理由は編集開始時に維持する', async () => {
    vi.mocked(requestJson).mockResolvedValueOnce({
      kind: 'ok',
      value: {
        ...DETAIL,
        days: DETAIL.days.map((day) => ({
          ...day,
          status: 'DECLINED',
          declineReason: 'CANCELLED_BY_USER',
        })),
      },
    });
    render(EventEditor, { mode: 'edit' });
    await userEvent.click(await screen.findByRole('button', { name: '日程を編集' }));
    expect(screen.getByLabelText('不参加理由')).toHaveProperty('value', 'CANCELLED_BY_USER');
    expect(screen.getByRole('button', { name: '日程を保存' })).toHaveProperty('disabled', false);
  });
  it('再認証しても開催地の未保存入力と編集開始世代を維持する', async () => {
    render(EventEditor, { mode: 'edit' });
    await userEvent.click(await screen.findByRole('button', { name: '開催地を登録' }));
    await userEvent.type(screen.getByLabelText('都道府県・州など'), '北海道');
    await userEvent.type(screen.getByLabelText('市・郡など'), '釧路市');
    expect(screen.getByRole('button', { name: '日程を編集' })).toHaveProperty('disabled', true);
    vi.mocked(requestJson).mockResolvedValueOnce({
      kind: 'unauthorized',
      status: 401,
    });
    await userEvent.click(screen.getByRole('button', { name: '開催地を保存' }));
    await userEvent.type(await screen.findByLabelText('管理APIの鍵'), 'test-key');
    vi.mocked(requestJson).mockResolvedValueOnce({
      kind: 'ok',
      value: {
        token: 'abs_session_new',
        expiresAt: new Date(Date.now() + 1_800_000).toISOString(),
      },
    });
    await userEvent.click(screen.getByRole('button', { name: '開く' }));
    await waitFor(() => {
      expect(screen.queryByLabelText('管理APIの鍵')).toBeNull();
    });
    expect(screen.getByLabelText('市・郡など')).toHaveProperty('value', '釧路市');
    expect(screen.getByRole('button', { name: '開催地を保存' })).toHaveProperty('disabled', false);
    expect(requestJson).toHaveBeenCalledTimes(3);
    await userEvent.click(screen.getByRole('button', { name: '開催地を保存' }));
    expect(requestJson).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.objectContaining({
        body: JSON.stringify({
          expectedRevision: 7,
          country: 'JP',
          region: '北海道',
          locality: '釧路市',
          timeZone: 'Asia/Tokyo',
        }),
      }),
    );
  });

  it('再認証しても日程の未保存入力と編集開始世代を維持する', async () => {
    render(EventEditor, { mode: 'edit' });
    await userEvent.click(await screen.findByRole('button', { name: '日程を編集' }));
    await userEvent.selectOptions(screen.getByLabelText('参加状態'), 'CONFIRMED');
    await userEvent.type(screen.getByLabelText('配置番号'), 'A-01');
    vi.mocked(requestJson).mockResolvedValueOnce({
      kind: 'unauthorized',
      status: 401,
    });
    await userEvent.click(screen.getByRole('button', { name: '日程を保存' }));
    await userEvent.type(await screen.findByLabelText('管理APIの鍵'), 'test-key');
    vi.mocked(requestJson).mockResolvedValueOnce({
      kind: 'ok',
      value: {
        token: 'abs_session_new',
        expiresAt: new Date(Date.now() + 1_800_000).toISOString(),
      },
    });
    await userEvent.click(screen.getByRole('button', { name: '開く' }));
    await waitFor(() => {
      expect(screen.queryByLabelText('管理APIの鍵')).toBeNull();
    });
    expect(screen.getByLabelText('配置番号')).toHaveProperty('value', 'A-01');
    expect(screen.getByRole('button', { name: '日程を保存' })).toHaveProperty('disabled', false);
    expect(requestJson).toHaveBeenCalledTimes(3);
    await userEvent.click(screen.getByRole('button', { name: '日程を保存' }));
    expect(requestJson).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.objectContaining({
        body: JSON.stringify({
          date: null,
          status: 'CONFIRMED',
          spaceNumber: 'A-01',
          declineReason: null,
          listingRequested: false,
          expectedRevision: 7,
        }),
      }),
    );
  });
  it('送信中に画面を離れた場合は遅い応答で復元画面を変更しない', async () => {
    window.history.replaceState({}, '', '/admin/events/new');
    const pending = Promise.withResolvers<ApiResult<EventDetail>>();
    vi.mocked(requestJson).mockReturnValueOnce(pending.promise);
    const mounted = render(EventEditor, { mode: 'new' });
    await userEvent.type(screen.getByLabelText('開催回名'), '送信中の開催回');
    await userEvent.click(screen.getByRole('button', { name: '開催回を登録' }));
    window.dispatchEvent(new Event('pagehide'));
    mounted.unmount();
    render(EventEditor, { mode: 'new' });
    await userEvent.click(await screen.findByRole('button', { name: '退避した入力を復元する' }));
    await act(() => {
      pending.resolve({ kind: 'ok', value: DETAIL });
    });
    expect(window.location.pathname).toBe('/admin/events/new');
    expect(screen.getByLabelText('開催回名')).toHaveProperty('value', '送信中の開催回');
    expect(screen.getByRole('button', { name: '開催回を登録' })).toHaveProperty('disabled', true);
    expect(requestJson).toHaveBeenCalledTimes(1);
  });
  it('日付未定の日程を表示し、追加もnullとして送る', async () => {
    render(EventEditor, { mode: 'edit' });
    expect(await screen.findByText('日程1: 日付未定')).not.toBeNull();
    await userEvent.click(screen.getByRole('button', { name: '日程を追加' }));
    await userEvent.click(screen.getByRole('button', { name: '日程を登録' }));
    expect(requestJson).toHaveBeenLastCalledWith(
      expect.stringContaining('/events/event-1/days'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ date: null, expectedRevision: 7 }),
      }),
    );
  });
  it('参加確定では配置番号を送り、掲載希望を別に保存する', async () => {
    render(EventEditor, { mode: 'edit' });
    await userEvent.click(await screen.findByRole('button', { name: '日程を編集' }));
    await userEvent.selectOptions(screen.getByLabelText('参加状態'), 'CONFIRMED');
    await userEvent.type(screen.getByLabelText('配置番号'), 'A-01');
    await userEvent.click(screen.getByLabelText('掲載を希望する'));
    await userEvent.click(screen.getByRole('button', { name: '日程を保存' }));
    expect(requestJson).toHaveBeenLastCalledWith(
      expect.stringContaining('/events/event-1/days/day-1'),
      expect.objectContaining({
        body: JSON.stringify({
          date: null,
          status: 'CONFIRMED',
          spaceNumber: 'A-01',
          declineReason: null,
          listingRequested: true,
          expectedRevision: 7,
        }),
      }),
    );
  });
  it('状態変更後は古い配置番号を不参加へ混ぜず、理由を送る', async () => {
    render(EventEditor, { mode: 'edit' });
    await userEvent.click(await screen.findByRole('button', { name: '日程を編集' }));
    await userEvent.selectOptions(screen.getByLabelText('参加状態'), 'CONFIRMED');
    await userEvent.type(screen.getByLabelText('配置番号'), 'A-01');
    await userEvent.selectOptions(screen.getByLabelText('参加状態'), 'DECLINED');
    expect(screen.getByLabelText('不参加理由')).toHaveProperty('value', '');
    expect(screen.getByRole('button', { name: '日程を保存' })).toHaveProperty('disabled', true);
    expect(requestJson).toHaveBeenCalledTimes(1);
    await userEvent.selectOptions(screen.getByLabelText('不参加理由'), 'EVENT_CANCELLED');
    await userEvent.click(screen.getByRole('button', { name: '日程を保存' }));
    expect(requestJson).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.objectContaining({
        body: JSON.stringify({
          date: null,
          status: 'DECLINED',
          spaceNumber: null,
          declineReason: 'EVENT_CANCELLED',
          listingRequested: false,
          expectedRevision: 7,
        }),
      }),
    );
  });
  it('名前の未保存入力と日程編集を相互に上書きしない', async () => {
    render(EventEditor, { mode: 'edit' });
    const name = await screen.findByLabelText('開催回名');
    await userEvent.type(name, '訂正');
    expect(screen.getByRole('button', { name: '日程を追加' })).toHaveProperty('disabled', true);
    await userEvent.clear(name);
    await userEvent.type(name, DETAIL.name);
    await userEvent.click(screen.getByRole('button', { name: '日程を編集' }));
    expect(name).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: '名前を保存' })).toHaveProperty('disabled', true);
  });
  it('競合時は入力と旧世代を保持し、明示した再読込みまで再送しない', async () => {
    render(EventEditor, { mode: 'edit' });
    const name = await screen.findByLabelText('開催回名');
    await userEvent.type(name, '訂正');
    vi.mocked(requestJson).mockResolvedValueOnce({
      kind: 'failed',
      reason: 'http',
      status: 409,
      message: '競合',
      problem: { type: CONFLICTING_UPDATE_TYPE },
    });
    await userEvent.click(screen.getByRole('button', { name: '名前を保存' }));
    expect(await screen.findByRole('region', { name: '保存結果の確認' })).not.toBeNull();
    expect(name).toHaveProperty('value', DETAIL.name + '訂正');
    expect(screen.getByRole('button', { name: '名前を保存' })).toHaveProperty('disabled', true);
    await userEvent.click(screen.getByRole('button', { name: '最新を読み込む' }));
    expect(requestJson).toHaveBeenCalledTimes(2);
    vi.mocked(requestJson).mockResolvedValueOnce({
      kind: 'ok',
      value: { ...DETAIL, name: '別の保存', revision: 9 },
    });
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: '入力を破棄して読み込む' }),
    );
    await waitFor(() => {
      expect(screen.getByLabelText('開催回名')).toHaveProperty('value', '別の保存');
    });
    await waitFor(() => {
      expect(document.body.style.pointerEvents).not.toBe('none');
    });
    await userEvent.click(screen.getByRole('button', { name: '名前を保存' }));
    expect(requestJson).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.objectContaining({ body: JSON.stringify({ name: '別の保存', expectedRevision: 9 }) }),
    );
  });
  it('業務違反では日程入力を残して訂正できる', async () => {
    render(EventEditor, { mode: 'edit' });
    await userEvent.click(await screen.findByRole('button', { name: '日程を編集' }));
    vi.mocked(requestJson).mockResolvedValueOnce({
      kind: 'failed',
      reason: 'http',
      status: 409,
      message: '日付重複',
      problem: { type: 'urn:abservice:error:BUSINESS_RULE_VIOLATION' },
    });
    await userEvent.click(screen.getByRole('button', { name: '日程を保存' }));
    expect(await screen.findByRole('alert')).not.toBeNull();
    expect(screen.queryByRole('region', { name: '保存結果の確認' })).toBeNull();
    expect(screen.getByRole('button', { name: '日程を保存' })).toHaveProperty('disabled', false);
  });
  it.each(['network', 'invalid-response'] as const)(
    '保存結果不明(%s)は再送を塞ぐ',
    async (reason) => {
      render(EventEditor, { mode: 'edit' });
      await screen.findByLabelText('開催回名');
      vi.mocked(requestJson).mockResolvedValueOnce({ kind: 'failed', reason, message: '結果不明' });
      await userEvent.click(screen.getByRole('button', { name: '名前を保存' }));
      expect(await screen.findByRole('region', { name: '保存結果の確認' })).not.toBeNull();
      expect(screen.getByRole('button', { name: '名前を保存' })).toHaveProperty('disabled', true);
      expect(requestJson).toHaveBeenCalledTimes(2);
    },
  );
  it('結果不明の新規登録は再表示して入力を復元しても再送しない', async () => {
    window.history.replaceState({}, '', '/admin/events/new');
    const mounted = render(EventEditor, { mode: 'new' });
    await userEvent.type(screen.getByLabelText('開催回名'), '未確認の登録');
    vi.mocked(requestJson).mockResolvedValueOnce({
      kind: 'failed',
      reason: 'network',
      message: '接続失敗',
    });
    await userEvent.click(screen.getByRole('button', { name: '開催回を登録' }));
    await screen.findByRole('region', { name: '保存結果の確認' });
    mounted.unmount();
    render(EventEditor, { mode: 'new' });
    await userEvent.click(await screen.findByRole('button', { name: '退避した入力を復元する' }));
    expect(screen.getByLabelText('開催回名')).toHaveProperty('value', '未確認の登録');
    expect(screen.getByRole('button', { name: '開催回を登録' })).toHaveProperty('disabled', true);
    expect(requestJson).toHaveBeenCalledTimes(1);
  });
});
