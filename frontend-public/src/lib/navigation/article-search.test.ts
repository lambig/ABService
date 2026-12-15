import { describe, it, expect } from 'vitest';
import { publicMonth, searchEntries } from './article-search';
describe('記事一覧の絞り込み', () => {
  it('公開月は日本時間で切り替える', () => {
    expect(publicMonth('2028-02-29T14:59:59Z')).toBe('2028-02');
    expect(publicMonth('2028-02-29T15:00:00Z')).toBe('2028-03');
  });
  it('同じタグの重複を許し、公開月とすべてのタグが一致する記事を元の順序で返す', () => {
    const entries = [
      { month: '2028-02', tags: ['a', 'b'] },
      { month: '2028-03', tags: ['b'] },
      { month: '2028-03', tags: ['b', 'c', 'a'] },
    ];
    const filter = (source: string) => searchEntries(entries, new URLSearchParams(source));
    expect(filter('')).toEqual([0, 1, 2]);
    expect(filter('month=2028-03')).toEqual([1, 2]);
    expect(filter('tag=b&tag=a')).toEqual([0, 2]);
    expect(filter('month=2028-03&tag=a&tag=b&tag=a')).toEqual([2]);
    expect(filter('tag=b&tag=missing')).toEqual([]);
  });
});
