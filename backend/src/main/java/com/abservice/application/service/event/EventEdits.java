package com.abservice.application.service.event;
import com.abservice.application.exception.ConflictingEditException;
import com.abservice.application.query.event.GetEventQuery;
import com.abservice.application.query.event.GetEventService;
import com.abservice.domain.exception.BusinessRuleViolationException;
import com.abservice.domain.exception.EntityNotFoundException;
import com.abservice.domain.exception.ValidationException;
import com.abservice.domain.model.aggregate.event.EventDay;
import com.abservice.domain.model.aggregate.event.EventOccurrence;
import com.abservice.domain.repository.event.EventOccurrenceRepository;
import com.abservice.domain.repository.event.EventOccurrenceRepository.Revisioned;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;
import java.util.function.Function;
import java.util.Optional;
import lombok.AllArgsConstructor;

/** Shared orchestration for the occasion-wide compare-and-set boundary. */
@ApplicationScoped
@AllArgsConstructor
class EventEdits {
    private final EventOccurrenceRepository repository;
    private final GetEventService queryService;

    Uni<Revisioned> current(EventEditTarget target) {
        return Uni.createFrom()
                .item(
                        () -> target.parsed()
                                .resolve(ValidationException::new))
                .flatMap(this::findCurrent);
    }

    private Uni<Revisioned> findCurrent(EventEditTarget.Values target) {
        return repository.findByIdWithRevision(target.id())
                .onItem()
                .ifNull()
                .failWith(
                        () -> EntityNotFoundException.of(
                                "Event",

                                target.id()
                                        .value()))
                .map(
                        existing -> requireRevision(
                                existing,
                                target));
    }

    private static Revisioned requireRevision(Revisioned existing,
            EventEditTarget.Values target) {
        return Optional.of(existing)
                .filter(
                        value -> value.revision()
                                .equals(target.revision()))
                .orElseThrow(() -> new ConflictingEditException("Event revision changed"));
    }

    static EventOccurrence transition(EventOccurrence existing,

            Function<EventOccurrence, EventOccurrence> change) {
        try {
            return change.apply(existing);
        } catch (IllegalArgumentException exception) {
            throw new BusinessRuleViolationException("The requested event transition is not permitted",

                    exception);
        }
    }

    static EventOccurrence containing(EventOccurrence existing,
            EventDay.Id dayId) {
        return Optional.of(existing)
                .filter(
                        value -> value.days()
                                .stream()
                                .anyMatch(line -> line.hasId(dayId)))
                .orElseThrow(
                        () -> EntityNotFoundException.of(
                                "Event day",
                                dayId.value()));
    }

    Uni<EventOutput> save(Revisioned previous,
            EventOccurrence changed) {
        return repository.update(
                changed,
                previous.revision())
                .flatMap(this::output);
    }

    Uni<EventOutput> output(Revisioned saved) {
        return queryService.query(
                new GetEventQuery(saved.occurrence()
                        .id()
                        .value()))
                .map(EventOutput::new);
    }
}
