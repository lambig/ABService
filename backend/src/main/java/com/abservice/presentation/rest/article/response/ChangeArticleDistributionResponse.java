package com.abservice.presentation.rest.article.response;

import java.util.List;

/**
 * 記事が言及する頒布機会の変更結果。
 *
 * @param articleId
 *            記事ID
 * @param revision
 *            操作後の記事の編集世代
 * @param distributionIds
 *            記事が参照する頒布機会のID（昇順）
 */
public record ChangeArticleDistributionResponse(
        String articleId,
        int revision,
        List<String> distributionIds) {
}
