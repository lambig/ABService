package com.abservice.presentation.rest.event.response;
import java.util.List;
import org.jspecify.annotations.Nullable;
/** 公開用の開催地・掲載期間・参加日。管理用の識別子と編集世代を含まない。 */
public record UpcomingEventsResponse(List<UpcomingEventResponse> items) {
    public record UpcomingEventResponse(String name, String country, String region, String locality, String timeZone,
            String expiresAt, List<UpcomingEventDayResponse> days) {
    }
    public record UpcomingEventDayResponse(String date, String status, @Nullable String spaceNumber) {
    }
}
