package com.abservice.application.query.event;
import com.abservice.application.exception.Failure;
import com.abservice.application.exception.FailureContract;
import com.abservice.application.query.QueryService;
import com.abservice.domain.exception.EntityNotFoundException;
import com.abservice.domain.exception.ValidationException;
import com.abservice.domain.model.aggregate.event.EventOccurrence;
import com.abservice.infrastructure.persistence.datasource.EventOccurrenceDataSource;
import com.abservice.infrastructure.persistence.entity.EventOccurrenceTableRecord;
import com.abservice.infrastructure.persistence.entity.EventDayTableRecord;
import io.quarkus.hibernate.reactive.panache.common.WithSession;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;
import java.util.Comparator;
import lombok.AllArgsConstructor;
/** Admin detail including every day and retained participation result. */
@ApplicationScoped
@AllArgsConstructor
@FailureContract({Failure.VALIDATION,
        Failure.NOT_FOUND})
public class GetEventService implements QueryService<GetEventQuery, EventDetailView> {
    private final EventOccurrenceDataSource dataSource;
    @Override
    @WithSession
    public Uni<EventDetailView> query(GetEventQuery query) {
        return Uni.createFrom()
                .item(
                        () -> EventOccurrence.Id.fromInput(query.id())
                                .resolve(ValidationException::new))
                .flatMap(id -> dataSource.findByDomainId(id.value()))
                .onItem()
                .ifNull()
                .failWith(
                        () -> EntityNotFoundException.of(
                                "Event",
                                query.id()))
                .map(GetEventService::view);
    }
    private static EventDetailView view(EventOccurrenceTableRecord value) {
        return new EventDetailView(value.getDomainId(),
                value.getVersion(),
                value.getName(),
                value.getCountry(),
                value.getRegion(),
                value.getLocality(),
                value.getTimeZone(),

                value.getDays()
                        .stream()
                        .sorted(Comparator.comparingInt(EventDayTableRecord::getPosition))
                        .map(GetEventService::day)
                        .toList());
    }
    private static EventDetailView.Day day(EventDayTableRecord value) {
        return new EventDetailView.Day(value.getDomainId(),
                value.getOccursOn(),
                value.getParticipationStatus(),

                value.getSpaceNumber(),
                value.getDeclineReason(),
                value.isListingRequested());
    }
}
