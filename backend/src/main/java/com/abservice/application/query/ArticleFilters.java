package com.abservice.application.query;

import com.abservice.domain.exception.ValidationException;
import com.abservice.lib.ErrorResult;
import java.time.Instant;
import java.time.YearMonth;
import java.time.ZoneId;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import org.jspecify.annotations.Nullable;

/** 公開月は表示と同じ日本時間の月初から翌月初まで。タグは重複をまとめて全件一致で扱う。 */
public record ArticleFilters(@Nullable Instant start, @Nullable Instant end, Set<String> tags) {
    private static final ZoneId ZONE = ZoneId.of("Asia/Tokyo");

    public static ArticleFilters of(@Nullable String month, List<String> tags) {
        final var selected = Optional.ofNullable(month)
                .map(ArticleFilters::parseMonth);
        return new ArticleFilters(
                selected.map(ArticleFilters::startOf)
                        .orElse(null),
                selected.map(value -> value.plusMonths(1))
                        .map(ArticleFilters::startOf)
                        .orElse(null),
                Set.copyOf(tags));
    }

    private static Instant startOf(YearMonth month) {
        return month.atDay(1)
                .atStartOfDay(ZONE).toInstant();
    }

    private static YearMonth parseMonth(String value) {
        return Optional.of(value)
                .filter(month -> month.matches("[0-9]{4}-(0[1-9]|1[0-2])"))
                .filter(month -> month.compareTo("0001-01") >= 0)
                .map(YearMonth::parse)
                .orElseThrow(
                        () -> new ValidationException(List.of(
                                new ErrorResult(
                                        "month",
                                        "公開月は年月（YYYY-MM）で指定してください",
                                        "INVALID_PUBLICATION_MONTH"))));
    }
}
