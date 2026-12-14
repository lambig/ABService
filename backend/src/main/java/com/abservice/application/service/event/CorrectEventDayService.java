package com.abservice.application.service.event;
import com.abservice.application.exception.Failure;
import com.abservice.application.exception.FailureContract;
import com.abservice.application.service.CommandService;
import io.quarkus.hibernate.reactive.panache.common.WithTransaction;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;
import lombok.AllArgsConstructor;
/** CorrectEventDay through the occurrence-wide editing revision. */
@ApplicationScoped
@AllArgsConstructor
@FailureContract({Failure.VALIDATION,
        Failure.NOT_FOUND,
        Failure.CONFLICT})
public class CorrectEventDayService implements CommandService<CorrectEventDayInput, EventOutput> {
    private final EventEdits edits;
    @Override
    @WithTransaction
    public Uni<EventOutput> execute(CorrectEventDayInput input) {
        return edits.current(input.target())
                .flatMap(
                        existing -> input.asValidated(CorrectEventDayInput::bodyValues)
                                .flatMap(
                                        value -> edits.save(
                                                existing,
                                                EventEdits.transition(
                                                        existing.occurrence(),
                                                        occurrence -> EventEdits.containing(
                                                                occurrence,
                                                                value.id())
                                                                .correctDay(
                                                                        value.id(),
                                                                        value.day()
                                                                                .date(),
                                                                        value.day()
                                                                                .participation(),
                                                                        value.day()
                                                                                .listingRequested())))));
    }
}
