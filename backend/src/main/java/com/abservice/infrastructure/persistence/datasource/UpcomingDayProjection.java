package com.abservice.infrastructure.persistence.datasource;
import java.time.LocalDate;
import org.jspecify.annotations.Nullable;
/** 予定一覧の対象日。開催回IDは同名の開催回を区別するための内部キー。 */
public record UpcomingDayProjection(String occurrence, String name, String country, String region, String locality,
        String timeZone, LocalDate date, String status, @Nullable String spaceNumber) {
}
