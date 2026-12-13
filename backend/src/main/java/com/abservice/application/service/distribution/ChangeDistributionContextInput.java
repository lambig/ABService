package com.abservice.application.service.distribution;
import com.abservice.domain.model.vo.distribution.DistributionContext;
import com.abservice.application.service.CommandService;
import com.abservice.application.service.InputPolicy;
import com.abservice.domain.model.policy.Policy;
import com.abservice.lib.Result;

/** Input for ChangeDistributionContext. */
public record ChangeDistributionContextInput(DistributionEditTarget target,
        DistributionContextInput context) implements CommandService.Input<ChangeDistributionContextInput> {
    @Override
    public Policy<ChangeDistributionContextInput> policy() {
        return new InputPolicy<>(ChangeDistributionContextInput::parsed);
    }

    Result<DistributionContext> parsed() {
        return target.parsed()
                .flatMap(_ -> bodyValues());
    }

    Result<DistributionContext> bodyValues() {
        return context.parsed();
    }
}
