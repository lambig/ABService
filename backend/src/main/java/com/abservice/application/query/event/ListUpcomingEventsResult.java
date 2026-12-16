package com.abservice.application.query.event;
import com.abservice.application.query.QueryService;
import java.util.List;
import org.jspecify.annotations.Nullable;
/** 同じ開催回の日程は現地の最終参加日の翌日いっぱいまでまとめて掲載。 */
public record ListUpcomingEventsResult(List<Occurrence> items) implements QueryService.Result {
    public record Occurrence(String name, String country, String region, String locality, String timeZone,
            String expiresAt, List<Day> days) {
    }
    public record Day(String date, String status, @Nullable String spaceNumber) {
    }
}
