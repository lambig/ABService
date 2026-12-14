package com.abservice.application.service.distribution;
import com.abservice.domain.model.aggregate.album.Album;
import org.jspecify.annotations.Nullable;
import com.abservice.application.service.CommandService;
import com.abservice.application.service.InputPolicy;
import com.abservice.domain.model.policy.Policy;
import com.abservice.lib.Result;

/** Input for AddDistributionLine. */
public record AddDistributionLineInput(DistributionEditTarget target, @Nullable String albumId,
        DistributionLineInput conditions) implements CommandService.Input<AddDistributionLineInput> {
    @Override
    public Policy<AddDistributionLineInput> policy() {
        return new InputPolicy<>(AddDistributionLineInput::parsed);
    }

    Result<Values> parsed() {
        return target.parsed()
                .flatMap(_ -> bodyValues());
    }
    Result<Values> bodyValues() {
        return Result.zip(
                Album.Id.fromInput(albumId),
                conditions.parsed(),
                Values::new);
    }
    record Values(Album.Id albumId,
            DistributionLineInput.Values conditions) {
    }

}
