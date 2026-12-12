package com.abservice.application.service.distribution;
import com.abservice.domain.model.aggregate.distribution.DistributionLine;
import org.jspecify.annotations.Nullable;
import com.abservice.application.service.CommandService;
import com.abservice.application.service.InputPolicy;
import com.abservice.domain.model.policy.Policy;
import com.abservice.lib.Result;

/** Input for RemoveDistributionLine. */
public record RemoveDistributionLineInput(DistributionEditTarget target,
        @Nullable String lineId) implements CommandService.Input<RemoveDistributionLineInput> {
    @Override
    public Policy<RemoveDistributionLineInput> policy() {
        return new InputPolicy<>(RemoveDistributionLineInput::parsed);
    }

    Result<DistributionLine.Id> parsed() {
        return target.parsed()
                .flatMap(
                        _ -> bodyValues());
    }

    Result<DistributionLine.Id> bodyValues() {
        return DistributionLine.Id.fromInput(lineId);
    }
}
