package com.abservice.application.service.event;
import com.abservice.application.service.CommandService;
import com.abservice.application.service.InputPolicy;
import com.abservice.domain.model.policy.Policy;
import com.abservice.lib.Result;
import org.jspecify.annotations.Nullable;
import com.abservice.domain.model.aggregate.event.EventDay;
/** Correct one existing day without replacing the occurrence snapshot. */
public record CorrectEventDayInput(EventEditTarget target,
        @Nullable String dayId,
        EventDayInput day)
        implements
            CommandService.Input<CorrectEventDayInput> {
    public Policy<CorrectEventDayInput> policy() {
        return new InputPolicy<>(CorrectEventDayInput::parsed);
    }
    Result<Values> parsed() {
        return target.parsed()
                .flatMap(_ -> bodyValues());
    }
    Result<Values> bodyValues() {
        return Result.zip(
                EventDay.Id.fromInput(dayId)
                        .withErrorField("dayId"),
                day.parsed(),
                Values::new);
    }
    record Values(EventDay.Id id,
            EventDayInput.Values day) {
    }
}
