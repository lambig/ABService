package com.abservice.application.service.event;
import com.abservice.application.service.CommandService;
import com.abservice.application.service.InputPolicy;
import com.abservice.domain.model.policy.Policy;
import com.abservice.lib.Result;
import org.jspecify.annotations.Nullable;
import com.abservice.domain.model.vo.event.EventName;
/** Rename at the observed occurrence revision. */
public record RenameEventInput(EventEditTarget target,
        @Nullable String name) implements CommandService.Input<RenameEventInput> {
    public Policy<RenameEventInput> policy() {
        return new InputPolicy<>(RenameEventInput::parsed);
    }
    Result<EventName> parsed() {
        return target.parsed()
                .flatMap(_ -> bodyValues());
    }
    Result<EventName> bodyValues() {
        return EventName.fromInput(name)
                .withErrorField("name");
    }
}
