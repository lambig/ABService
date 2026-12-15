package com.abservice.application.query.event;
import static org.assertj.core.api.Assertions.assertThat;
import com.abservice.infrastructure.persistence.datasource.UpcomingDayProjection;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.DisplayName;
/** 同名の開催回と夏時間移行を含む掲載期限。 */
class ListUpcomingEventsServiceTest {
    private static UpcomingDayProjection day(String id, String date) {
        return new UpcomingDayProjection(
                id,
                "Fair",
                "IE",
                "Clare",
                "Ennis",
                "Europe/Dublin",
                LocalDate.parse(date),
                "APPLIED",
                null);
    }
    @Test
    @DisplayName("同名の開催回を分け、夏時間に移っても最終参加日の翌日まで全日分を残す")
    void expiresTogetherAtLocalMidnightAfterTheFollowingDay() {
        final var days = List.of(
                day("first", "2027-03-26"),
                day("second", "2027-03-26"),
                day("first", "2027-03-27"));
        assertThat(ListUpcomingEventsService.at(days, Instant.parse("2027-03-27T23:59:59Z")).items()).hasSize(2);
        assertThat(ListUpcomingEventsService.at(days, Instant.parse("2027-03-28T22:59:59Z")).items())
                .singleElement().satisfies(event -> assertThat(event.days()).hasSize(2));
        assertThat(ListUpcomingEventsService.at(days, Instant.parse("2027-03-28T23:00:00Z")).items()).isEmpty();
    }
}
