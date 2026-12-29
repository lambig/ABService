import { describe, it, expect } from 'vitest';
import { allocatePaths, articlePaths, eventName, readHistory } from './public-paths';

const a = '00000000-0000-4000-8000-000000000001';
const b = '00000000-0000-4000-8000-000000000002';
const event = { name: 'Example Fest 12', dates: ['2026-05-02', '2026-05-01'] };

describe('公開ページの識別名', () => {
  it('収録作品にかかわらず、掲載対象の開催回と日程だけを使う', () => {
    const events = [event];
    expect(eventName({ articleType: 'ALBUM', events })).toBe('example-fest-12-2026-05-01');
    expect(eventName({ articleType: 'EVENT', events })).toBe('example-fest-12-2026-05-01');
    expect(eventName({ articleType: 'NOTE', events })).toBeNull();
    expect(eventName({ articleType: 'EVENT', events: [event, event] })).toBeNull();
    expect(eventName({ articleType: 'EVENT', events: [] })).toBeNull();
  });
  it('欠損・予約名・UUIDを別のページに割り当てない', () => {
    expect(
      [null, '../', 'page', 'ＩＮＤＥＸ', b, 'CON', 'a'.repeat(97)].map(
        (name) => allocatePaths([{ id: a, name }], {})[a],
      ),
    ).toEqual(Array.from({ length: 7 }, () => a));
  });
  it('正規化後の重複は順序によらず区別し、既存の割当と取り下げ後の予約を維持する', () => {
    const items = [
      { id: b, name: 'Demo / 001' },
      { id: a, name: 'ＤＥＭＯ-001' },
    ];
    expect(allocatePaths(items, {})).toEqual({ [a]: 'demo-001', [b]: b });
    expect(allocatePaths(items.toReversed(), {})).toEqual(allocatePaths(items, {}));
    const history = { [a]: 'demo-001' };
    expect(allocatePaths([{ id: a, name: 'New name' }], history)).toEqual(history);
    expect(allocatePaths([{ id: b, name: 'Demo 001' }], history)).toEqual({ [b]: b });
    expect(() => allocatePaths(items, { ...history, [b]: 'demo-001' })).toThrow();
    expect(() => allocatePaths(items, { [a]: '../../private' })).toThrow();
    expect(() =>
      allocatePaths(
        [
          { id: a, name: null },
          { id: a, name: 'A' },
        ],
        {},
      ),
    ).toThrow();
  });
});

it('日本語名と回次を残し、同日開催の別催事を区別する', () => {
  const names = ['音けっと', '架空即売会', 'コミックマーケット１０３', '春の音市'];
  expect(
    names.map((name) => eventName({ articleType: 'EVENT', events: [{ ...event, name }] })),
  ).toEqual([
    '音けっと-2026-05-01',
    '架空即売会-2026-05-01',
    'コミックマーケット103-2026-05-01',
    '春の音市-2026-05-01',
  ]);
});
it('掲載撤回した日程は再利用せず、全解除時はUUIDに戻す', () => {
  const history = { [a + ':音市-2026-05-01']: '音市-2026-05-01' };
  const path = (name: string | null, id = a) =>
    allocatePaths([{ id, name }], history, 'articles')[id];
  expect(path('別催事-2026-05-01')).toBe('別催事-2026-05-01');
  expect(path('音市-2026-05-02')).toBe('音市-2026-05-02');
  expect(path(null)).toBe(a);
  expect(path('音市-2026-05-01', b)).toBe(b);
});
it('公開用ビルドは履歴がなければ停止し、プレビューでは空から始める', () => {
  expect(() => readHistory('articles', undefined, 'a'.repeat(40))).toThrow();
  expect(readHistory('articles', undefined, undefined)).toEqual({});
});

it('同日の別催事と掲載の全解除を区別し、日程を追加しただけなら共有先を維持する', () => {
  const oldName = '音市-2026-05-01';
  const history = { [a + ':' + oldName]: oldName };
  const path = (events: (typeof event)[]) =>
    articlePaths([{ articleId: a, articleType: 'EVENT', events }], history)[a];
  const previous = { name: '音市', dates: ['2026-05-01'] };
  const next = { name: '架空即売会', dates: previous.dates };
  expect(path([previous])).toBe(oldName);
  expect(path([next])).toBe('架空即売会-2026-05-01');
  expect(path([previous, next])).toBe(a);
  expect(path([])).toBe(a);
  expect(path([next])).toBe('架空即売会-2026-05-01');
  expect(path([{ ...previous, dates: ['2026-04-30', ...previous.dates] }])).toBe(oldName);
});
