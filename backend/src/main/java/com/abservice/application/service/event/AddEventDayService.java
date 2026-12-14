package com.abservice.application.service.event;
import com.abservice.application.exception.Failure;
import com.abservice.application.exception.FailureContract;
import com.abservice.application.service.CommandService;
import io.quarkus.hibernate.reactive.panache.common.WithTransaction;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;
import lombok.AllArgsConstructor;
/** AddEventDay through the occurrence-wide editing revision. */
@ApplicationScoped
@AllArgsConstructor
@FailureContract({Failure.VALIDATION,
        Failure.NOT_FOUND,
        Failure.CONFLICT})
public class AddEventDayService implements CommandService<AddEventDayInput, EventOutput> {
    private final EventEdits edits;
    @Override
    @WithTransaction
    public Uni<EventOutput> execute(AddEventDayInput input) {
        return edits.current(input.target())
                .flatMap(
                        existing -> input.asValidated(
                                data -> data.date()
                                        .parsed())
                                .flatMap(
                                        value -> edits.save(
                                                existing,
                                                EventEdits.transition(
                                                        existing.occurrence(),
                                                        occurrence -> occurrence.addDay(value.orElse(null))))));
    }
}
