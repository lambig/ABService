package com.abservice.application.service.event;
import com.abservice.application.service.CommandService;
import com.abservice.application.service.InputPolicy;
import com.abservice.domain.model.policy.Policy;
import com.abservice.lib.Result;
import org.jspecify.annotations.Nullable;
import com.abservice.domain.model.vo.event.EventName;
/** Name-only registration; no participation or work is required. */
public record CreateEventInput(@Nullable String name) implements CommandService.Input<CreateEventInput> {
    public Policy<CreateEventInput> policy() {
        return new InputPolicy<>(CreateEventInput::parsed);
    }
    Result<EventName> parsed() {
        return EventName.fromInput(name)
                .withErrorField("name");
    }
}
