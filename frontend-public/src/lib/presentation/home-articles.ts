import { hasNewWork } from 'abservice-public-presentation';
import type { PublicArticle } from '$lib/api/client';

/** 公開日の降順を維持し、トップに載る5件の中だけで新譜・新刊の最新記事を決める。 */
export const homeArticles = <T extends Pick<PublicArticle, 'articleId' | 'articleType'>>(
  published: readonly T[],
) => {
  const articles = published.slice(0, 5);
  const featuredId = articles.find((article) => hasNewWork(article.articleType))?.articleId;
  return { articles, featuredId };
};
