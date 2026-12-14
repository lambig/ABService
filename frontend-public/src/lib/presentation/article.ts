import type { PublicArticle, PublicArticleDetail } from '$lib/api/client';

/** 記事で直接紹介する作品を紹介順で返す。 */
export const referencedAlbumIds = (
  article: PublicArticle | PublicArticleDetail,
): readonly string[] => ('albumIds' in article ? article.albumIds : []);
