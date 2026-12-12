package com.abservice.application.service.distribution;
import com.abservice.domain.model.aggregate.distribution.DistributionLine;
import org.jspecify.annotations.Nullable;
import com.abservice.application.service.CommandService;
import com.abservice.application.service.InputPolicy;
import com.abservice.domain.model.policy.Policy;
import com.abservice.lib.Result;

/** Input for CorrectDistributionLine. */
public record CorrectDistributionLineInput(DistributionEditTarget target,
        @Nullable String lineId,
        DistributionLineInput conditions) implements CommandService.Input<CorrectDistributionLineInput> {
    @Override
    public Policy<CorrectDistributionLineInput> policy() {
        return new InputPolicy<>(CorrectDistributionLineInput::parsed);
    }

    Result<Values> parsed() {
        return target.parsed()
                .flatMap(_ -> bodyValues());
    }
    Result<Values> bodyValues() {
        return Result.zip(
                DistributionLine.Id.fromInput(lineId),
                conditions.parsed(),
                Values::new);
    }
    record Values(DistributionLine.Id lineId,
            DistributionLineInput.Values conditions) {
    }

}
