package com.abservice.application.service.event;
import com.abservice.application.service.CommandService;
import com.abservice.application.service.InputPolicy;
import com.abservice.domain.model.policy.Policy;
import com.abservice.lib.Result;
import com.abservice.domain.model.vo.time.BusinessDate;
import java.util.Optional;
/** Add a day with no participation and optional date. */
public record AddEventDayInput(EventEditTarget target,
        EventDateInput date) implements CommandService.Input<AddEventDayInput> {
    public Policy<AddEventDayInput> policy() {
        return new InputPolicy<>(AddEventDayInput::parsed);
    }
    Result<Optional<BusinessDate>> parsed() {
        return target.parsed()
                .flatMap(_ -> bodyValues());
    }
    Result<Optional<BusinessDate>> bodyValues() {
        return date.parsed();
    }
}
