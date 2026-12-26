import { describe, expect, it } from 'vitest';
import { homeArticles } from './home-articles';

const notice = { articleId: 'notice', articleType: 'EVENT', title: '新譜' } as const;
const latest = { articleId: 'latest', articleType: 'ALBUM', title: '新刊' } as const;
const older = { articleId: 'older', articleType: 'ALBUM', title: '新譜' } as const;
const notes = Array.from({ length: 4 }, (_, i) => ({
  articleId: String(i),
  articleType: 'NOTE' as const,
}));

describe('トップのイベント参加記事', () => {
  it('表題や掲載順を変えず、新譜・新刊ありのうち先の1件だけを選ぶ', () => {
    const articles = [notice, latest, older];
    expect(homeArticles(articles)).toEqual({ articles, featuredId: latest.articleId });
    expect(homeArticles([...notes, older])).toHaveProperty('featuredId', older.articleId);
  });
  it('5件以内に該当記事がないときは繰り上げも代替の強調もしない', () => {
    const articles = [notice, ...notes];
    expect(homeArticles([...articles, latest])).toEqual({ articles, featuredId: undefined });
    expect(homeArticles([])).toEqual({ articles: [], featuredId: undefined });
  });
});
