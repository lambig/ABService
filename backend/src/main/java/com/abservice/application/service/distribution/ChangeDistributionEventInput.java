package com.abservice.application.service.distribution;

import com.abservice.application.service.CommandService;
import com.abservice.application.service.InputPolicy;
import com.abservice.domain.model.aggregate.event.EventOccurrence;
import com.abservice.domain.model.policy.Policy;
import com.abservice.lib.Result;
import java.util.Optional;
import org.jspecify.annotations.Nullable;

/** Only the explicit removal operation supplies a null event ID. */
public record ChangeDistributionEventInput(DistributionEditTarget target,
        @Nullable String eventId) implements CommandService.Input<ChangeDistributionEventInput> {
    @Override
    public Policy<ChangeDistributionEventInput> policy() {
        return new InputPolicy<>(ChangeDistributionEventInput::parsed);
    }

    Result<Optional<EventOccurrence.Id>> parsed() {
        return target.parsed().flatMap(_ -> bodyValues());
    }

    private Result<Optional<EventOccurrence.Id>> bodyValues() {
        return Optional.ofNullable(eventId)
                .map(EventOccurrence.Id::fromInput)
                .map(result -> result.map(Optional::of))
                .orElseGet(() -> Result.success(Optional.empty()));
    }
}
