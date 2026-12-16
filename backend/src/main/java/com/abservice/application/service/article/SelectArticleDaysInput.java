package com.abservice.application.service.article;

import java.util.List;
import java.util.Set;
import com.abservice.domain.model.aggregate.event.EventDay;
import com.abservice.application.service.CommandService;
import com.abservice.application.service.InputPolicy;
import com.abservice.domain.model.policy.Policy;
import com.abservice.domain.model.aggregate.distribution.DistributionOccasion;
import com.abservice.domain.model.aggregate.article.Article;
import com.abservice.lib.ErrorResult;
import com.abservice.lib.Result;
import java.util.Optional;
import org.jspecify.annotations.Nullable;

/** 記事の1件の参照に掲載する日程を置き換える。空配列で全解除する。 */
public record SelectArticleDaysInput(@Nullable String articleId, @Nullable String distributionId,
        @Nullable Integer expectedRevision,
        @Nullable List<String> dayIds) implements CommandService.Input<SelectArticleDaysInput> {
    @Override
    public Policy<SelectArticleDaysInput> policy() {
        return new InputPolicy<>(SelectArticleDaysInput::parsed);
    }
    Result<Values> parsed() {
        return Result.zip(
                new ChangeArticleDistributionInput(articleId, distributionId,
                        ChangeArticleDistributionInput.Operation.ADD, expectedRevision).parsed(),
                Optional.ofNullable(dayIds)
                        .map(SelectArticleDaysInput::parseDays)
                        .orElseGet(
                                () -> Result.failure(
                                        new ErrorResult(
                                                "dayIds",
                                                "掲載日程を指定してください",
                                                "ARTICLE_EVENT_DAYS_REQUIRED")))
                        .mapErrorFields(field -> "dayIds"),
                (target, days) -> new Values(
                        target.articleId(),
                        target.distributionId(),
                        target.revision(),
                        days));
    }
    private static Result<Set<EventDay.Id>> parseDays(List<String> items) {
        return Result.all(items.stream().map(EventDay.Id::fromInput).toList())
                .map(Set::copyOf);
    }
    record Values(
            Article.Id articleId,
            DistributionOccasion.Id distributionId,
            int revision,
            Set<EventDay.Id> days) {
    }
}
