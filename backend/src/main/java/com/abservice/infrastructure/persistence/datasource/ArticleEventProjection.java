package com.abservice.infrastructure.persistence.datasource;
import java.time.LocalDate;
import org.jspecify.annotations.Nullable;
/** 保存されている日程と、照会時点の掲載条件。 */
public record ArticleEventProjection(String articleId, Integer revision, Boolean published, String distributionId,
        String dayId, String occurrenceId,
        String name, @Nullable String country, @Nullable String region, @Nullable String locality,
        @Nullable LocalDate date,
        @Nullable String spaceNumber, boolean visible) {
}
