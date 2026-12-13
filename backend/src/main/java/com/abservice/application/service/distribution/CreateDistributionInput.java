package com.abservice.application.service.distribution;
import com.abservice.domain.model.vo.distribution.DistributionContext;
import com.abservice.application.service.CommandService;
import com.abservice.application.service.InputPolicy;
import com.abservice.domain.model.policy.Policy;
import com.abservice.lib.Result;

/** Input for CreateDistribution. */
public record CreateDistributionInput(
        DistributionContextInput context) implements CommandService.Input<CreateDistributionInput> {
    @Override
    public Policy<CreateDistributionInput> policy() {
        return new InputPolicy<>(CreateDistributionInput::parsed);
    }

    Result<DistributionContext> parsed() {
        return context.parsed();
    }

}
