package com.abservice.application.service.article;

import com.abservice.application.service.CommandService;
import com.abservice.application.service.InputPolicy;
import com.abservice.domain.model.policy.Policy;
import com.abservice.domain.model.aggregate.distribution.DistributionOccasion;
import com.abservice.domain.model.aggregate.article.Article;
import com.abservice.lib.ErrorResult;
import com.abservice.lib.Result;
import java.util.Optional;
import org.jspecify.annotations.Nullable;

/**
 * 記事から頒布機会への参照の変更。
 *
 * @param articleId
 *            記事ID
 * @param distributionId
 *            頒布機会ID
 * @param operation
 *            追加または解除
 * @param expectedRevision
 *            編集を始めた時点の記事の世代
 */
public record ChangeArticleDistributionInput(
        @Nullable String articleId,
        @Nullable String distributionId,
        Operation operation,
        @Nullable Integer expectedRevision)
        implements
            CommandService.Input<ChangeArticleDistributionInput> {

    /** 経路で指定する操作。 */
    public enum Operation {
        ADD, REMOVE
    }

    @Override
    public Policy<ChangeArticleDistributionInput> policy() {
        return new InputPolicy<>(ChangeArticleDistributionInput::parsed);
    }

    Result<Values> parsed() {
        return Result.zip(
                Article.Id.fromInput(articleId())
                        .mapErrorFields(field -> "articleId"),
                DistributionOccasion.Id.fromInput(distributionId())
                        .mapErrorFields(field -> "distributionId"),
                expectedRevision(expectedRevision()),
                Values::new);
    }

    record Values(Article.Id articleId, DistributionOccasion.Id distributionId, int revision) {
    }

    private static Result<Integer> expectedRevision(@Nullable Integer value) {
        return Optional.ofNullable(value)
                .map(Result::success)
                .orElseGet(
                        () -> Result.failure(
                                new ErrorResult(
                                        "expectedRevision",
                                        "編集を始めた時点の世代は必須です",
                                        "ARTICLE_EXPECTED_REVISION_REQUIRED")));
    }
}
