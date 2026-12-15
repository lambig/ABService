package com.abservice.application.query.article.model;
import org.jspecify.annotations.Nullable;
/** 記事補足の日程。公開応答に管理用のIDや非掲載の行は含めない。 */
public record ArticleEventView(String distributionId, String dayId, String occurrenceId, String name,
        @Nullable String country, @Nullable String region, @Nullable String locality, @Nullable String date,
        @Nullable String spaceNumber, boolean visible) {
}
