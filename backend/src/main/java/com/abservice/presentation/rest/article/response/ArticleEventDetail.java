package com.abservice.presentation.rest.article.response;
import java.util.List;
import org.jspecify.annotations.Nullable;
/** 記事に掲載する催事の開催地と日別スペース。 */
public record ArticleEventDetail(String name, @Nullable String country, @Nullable String region,
        @Nullable String locality, List<DateAndSpace> days) {
    public record DateAndSpace(String date, @Nullable String spaceNumber) {
    }
}
