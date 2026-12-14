package com.abservice.application.service.event;
import com.abservice.application.exception.Failure;
import com.abservice.application.exception.FailureContract;
import com.abservice.application.service.CommandService;
import com.abservice.domain.model.aggregate.event.EventOccurrence;
import com.abservice.domain.repository.event.EventOccurrenceRepository;
import io.quarkus.hibernate.reactive.panache.common.WithTransaction;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;
import lombok.AllArgsConstructor;
/** Register an occurrence independently of works and participation. */
@ApplicationScoped
@AllArgsConstructor
@FailureContract(Failure.VALIDATION)
public class CreateEventService implements CommandService<CreateEventInput, EventOutput> {
    private final EventOccurrenceRepository repository;
    private final EventEdits edits;
    @Override
    @WithTransaction
    public Uni<EventOutput> execute(CreateEventInput input) {
        return input.asValidated(CreateEventInput::parsed)
                .map(EventOccurrence::create)
                .flatMap(repository::insert)
                .flatMap(edits::output);
    }
}
