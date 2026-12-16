package com.abservice.application.query.event;
import com.abservice.application.query.QueryService;
import com.abservice.infrastructure.persistence.datasource.EventOccurrenceDataSource;
import com.abservice.infrastructure.persistence.datasource.UpcomingDayProjection;
import io.quarkus.hibernate.reactive.panache.common.WithSession;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;
import lombok.AllArgsConstructor;
import java.util.List;
import java.util.LinkedHashMap;
import java.util.stream.Collectors;
import java.time.Instant;
import java.time.ZoneId;
/** 開催回を最初の掲載日順に並べ、最終日の翌日までは全日程を残す。 */
@ApplicationScoped
@AllArgsConstructor
public class ListUpcomingEventsService implements QueryService<ListUpcomingEventsQuery, ListUpcomingEventsResult> {
    private final EventOccurrenceDataSource dataSource;
    @Override
    @WithSession
    public Uni<ListUpcomingEventsResult> query(ListUpcomingEventsQuery query) {
        return dataSource.upcomingDays().map(days -> at(days, Instant.now()));
    }
    static ListUpcomingEventsResult at(List<UpcomingDayProjection> ordered, Instant now) {
        return new ListUpcomingEventsResult(ordered.stream()
                .collect(
                        Collectors.groupingBy(
                                UpcomingDayProjection::occurrence,
                                LinkedHashMap::new,
                                Collectors.toUnmodifiableList()))
                .values().stream().filter(days -> now.isBefore(end(days))).map(ListUpcomingEventsService::occurrence)
                .toList());
    }
    private static Instant end(List<UpcomingDayProjection> days) {
        final var last = days.getLast();
        return last.date().plusDays(2)
                .atStartOfDay(ZoneId.of(last.timeZone())).toInstant();
    }
    private static ListUpcomingEventsResult.Occurrence occurrence(List<UpcomingDayProjection> days) {
        final var first = days.getFirst();
        return new ListUpcomingEventsResult.Occurrence(first.name(), first.country(), first.region(), first.locality(),
                first.timeZone(), end(days).toString(), days.stream().map(
                        day -> new ListUpcomingEventsResult.Day(
                                day.date().toString(),
                                day.status(),
                                day.spaceNumber()))
                        .toList());
    }
}
