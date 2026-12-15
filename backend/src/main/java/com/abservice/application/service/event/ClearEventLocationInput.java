package com.abservice.application.service.event;
import com.abservice.application.service.CommandService;
import com.abservice.application.service.InputPolicy;
import com.abservice.domain.model.policy.Policy;
import com.abservice.lib.Result;

/** 開催地の解除。 */
public record ClearEventLocationInput(EventEditTarget target) implements CommandService.Input<ClearEventLocationInput> {
    public Policy<ClearEventLocationInput> policy() {
        return new InputPolicy<>(ClearEventLocationInput::parsed);
    }
    Result<EventEditTarget.Values> parsed() {
        return target.parsed();
    }
}
