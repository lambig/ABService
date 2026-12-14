package com.abservice.application.service.distribution;
import com.abservice.application.service.CommandService;
import com.abservice.application.service.InputPolicy;
import com.abservice.domain.model.policy.Policy;
import com.abservice.lib.Result;

/** Input for ConfirmDistribution. */
public record ConfirmDistributionInput(
        DistributionEditTarget target) implements CommandService.Input<ConfirmDistributionInput> {
    @Override
    public Policy<ConfirmDistributionInput> policy() {
        return new InputPolicy<>(ConfirmDistributionInput::parsed);
    }

    Result<DistributionEditTarget.Values> parsed() {
        return target.parsed();
    }

}
