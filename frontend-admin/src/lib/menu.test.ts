import { describe, expect, it } from 'vitest';
import {
  captionFor,
  sortByClassification,
  choicesFor,
  move,
  price,
  reason,
  validMenu,
  type Menu,
} from './menu';

const intro = { articleId: 'first', revision: 2, title: '作品紹介', introShort: '二作品の短文' };
const line = {
  id: 'one',
  albumId: 'A',
  albumRevision: 1,
  caption: 'アルバムのひとこと',
  classifications: [{ kind: 'ORIGINAL', source: null }],
  title: '作品A',
  coverImageUrl: '/assets/test.png',
  coverSha256: 'sample',
  amount: 1200,
  currencyCode: 'JPY',
  fractionDigits: 0,
  acquisitionMethod: '会場',
  intros: [intro],
};
const second = { ...line, id: 'two', albumId: 'B', title: '作品B' };
const menu: Menu = {
  id: 'menu',
  revision: 1,
  status: 'CONFIRMED',
  name: '頒布機会',
  distributor: '頒布者',
  eventId: 'event',
  eventRevision: 4,
  eventName: '催事名',
  days: [{ id: 'day', occursOn: '2027-05-02', spaceNumber: 'A01' }],
  lines: [line, second],
};

describe('お品書きの紙面', () => {
  it('アルバムが初期値で、記事が消えたときも省略を維持する', () => {
    const rows = choicesFor(menu, null);
    expect(
      choicesFor({ ...menu, lines: [{ ...line, caption: '\u00a0\ufeff' }] }, null).map(captionFor),
    ).toEqual(['']);
    expect(rows.map(captionFor)).toEqual([line.caption, line.caption]);
    const changed = rows.map((row) => ({
      ...row,
      useAlbum: false,
      intro: row.line.id === 'one' ? intro : null,
    }));
    expect(changed.map(captionFor)).toEqual([intro.introShort, '']);
    expect(
      choicesFor({ ...menu, lines: [{ ...line, intros: [] }, second] }, changed).map(captionFor),
    ).toEqual(['', '']);
  });
  it('先頭の分類と原作名で並べ、同順位の順序を保ち、未分類を最後にする', () => {
    const trad = { kind: 'TRAD', source: null };
    const arrangement = (source: string) => ({ kind: 'ARRANGEMENT', source });
    const lines = [
      [],
      [arrangement('B'), trad],
      [trad],
      line.classifications,
      [arrangement('A')],
      [trad, arrangement('A')],
    ].map((classifications, index) => ({ ...line, id: String(index), classifications }));
    const sorted = sortByClassification(choicesFor({ ...menu, lines }, null));
    expect(sorted.map((row) => row.line.id)).toEqual(['2', '5', '3', '4', '1', '0']);
  });
  it('同じ候補でも作品ごとに省略でき、掲載順を変えても選択を保つ', () => {
    const rows = choicesFor(menu, null);
    expect(rows.map((row) => row.intro)).toEqual([null, null]);
    const selected = rows.map((row) =>
      row.line.id === 'one' ? { ...row, useAlbum: false, intro, isNew: true } : row,
    );
    const reordered = move(selected, 1, -1);
    const fresh = choicesFor({ ...menu, lines: [{ ...line, amount: 500 }, second] }, reordered);
    expect(fresh.map((row) => [row.line.title, row.line.amount, row.intro, row.isNew])).toEqual([
      ['作品B', 1200, null, false],
      ['作品A', 500, intro, true],
    ]);
  });

  it('短文の変更・非公開・解除後は選択を外し、新しい明細は追加で選べる', () => {
    const rows = choicesFor(menu, null).map((row) => ({ ...row, useAlbum: false, intro }));
    const fresh = choicesFor(
      {
        ...menu,
        lines: [
          { ...line, intros: [{ ...intro, revision: 3 }] },
          { ...second, intros: [] },
          { ...line, id: 'three', albumId: 'C' },
        ],
      },
      rows,
    );
    expect(fresh.map((row) => [row.include, row.intro])).toEqual([
      [true, null],
      [true, null],
      [false, null],
    ]);
    expect(choicesFor({ ...menu, lines: [second] }, rows)).toHaveLength(1);
  });

  it('空白だけの短文を候補から除き、他の紹介文と作品を残す', () => {
    const blank = { ...intro, articleId: 'blank', introShort: '\u00a0\ufeff\u3000' };
    const data = {
      ...menu,
      lines: [
        { ...line, intros: [blank, intro] },
        { ...second, intros: [blank] },
      ],
    };
    expect(validMenu(data, 'menu')).toBe(true);
    expect(choicesFor(data, null).map((row) => row.line.intros)).toEqual([[intro], []]);
  });
  it('任意の見出しが空白でも選択でき、作品名とスペースは印刷対象だけで確認する', () => {
    const unnamed = { ...intro, articleId: 'another', title: '\u00a0' };
    const data = {
      ...menu,
      name: '\u00a0',
      lines: [
        { ...line, intros: [unnamed, intro] },
        { ...second, title: '\u00a0' },
      ],
      days: [...menu.days, { occursOn: null, id: 'empty', spaceNumber: '\u00a0' }],
    };
    expect(validMenu(data, 'menu')).toBe(true);
    const rows = choicesFor(data, null);
    expect(rows[0]?.line.intros).toEqual([unnamed, intro]);
    expect(reason(data, 'day', rows)).toContain('不足項目');
    expect(reason(data, 'day', rows.slice(0, 1))).toBe('');
    expect(reason(data, 'empty', rows.slice(0, 1))).toContain('スペース');
  });
  it('無料と未定を分け、最小通貨単位の額を変換する', () => {
    expect(price({ ...line, amount: 0 })).toBe('¥0');
    expect(price({ ...line, amount: null })).toBe('頒価未定');
    expect(price({ ...line, currencyCode: 'USD', fractionDigits: 2 })).toMatch(/USD\s*12\.00/u);
  });

  it('重複する明細と不完全な通貨情報は受け付けない', () => {
    expect(validMenu(menu, 'menu')).toBe(true);
    expect(validMenu({ ...menu, lines: [line, line] }, 'menu')).toBe(false);
    expect(validMenu({ ...menu, lines: [{ ...line, fractionDigits: null }] }, 'menu')).toBe(false);
    expect(validMenu(null, 'menu')).toBe(false);
  });
  it('確定済みの機会・参加日と紙面の必須項目を確認する', () => {
    const rows = choicesFor(menu, null);
    expect(reason(menu, 'day', rows)).toBe('');
    expect(reason(menu, 'other', rows)).toContain('スペース');
    expect(reason(menu, 'day', [])).toContain('作品');
    expect(reason({ ...menu, distributor: '' }, 'day', rows)).toContain('サークル名');
    expect(reason({ ...menu, status: 'CANCELLED' }, 'day', rows)).toContain('確定');
    expect(
      reason(menu, 'day', choicesFor({ ...menu, lines: [{ ...line, coverImageUrl: null }] }, null)),
    ).toContain('不足');
  });
});
