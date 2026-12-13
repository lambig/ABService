package com.abservice.application.service.distribution;
import com.abservice.application.service.CommandService;
import com.abservice.application.service.InputPolicy;
import com.abservice.domain.model.policy.Policy;
import com.abservice.lib.Result;

/** Input for CancelDistribution. */
public record CancelDistributionInput(
        DistributionEditTarget target) implements CommandService.Input<CancelDistributionInput> {
    @Override
    public Policy<CancelDistributionInput> policy() {
        return new InputPolicy<>(CancelDistributionInput::parsed);
    }

    Result<DistributionEditTarget.Values> parsed() {
        return target.parsed();
    }

}
