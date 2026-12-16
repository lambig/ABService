package com.abservice.application.service.event;
import com.abservice.application.service.CommandService;
import com.abservice.application.service.InputPolicy;
import com.abservice.domain.model.policy.Policy;
import com.abservice.lib.Result;
import org.jspecify.annotations.Nullable;
import com.abservice.domain.model.vo.event.EventLocation;
/** 開催地の登録・訂正。 */
public record SetEventLocationInput(EventEditTarget target,
        @Nullable String country,
        @Nullable String region,
        @Nullable String locality,
        @Nullable String timeZone) implements CommandService.Input<SetEventLocationInput> {
    public Policy<SetEventLocationInput> policy() {
        return new InputPolicy<>(SetEventLocationInput::parsed);
    }
    Result<EventLocation> parsed() {
        return target.parsed()
                .flatMap(_ -> bodyValues());
    }
    Result<EventLocation> bodyValues() {
        return EventLocation.fromInput(
                country,
                region,
                locality,
                timeZone);
    }
}
