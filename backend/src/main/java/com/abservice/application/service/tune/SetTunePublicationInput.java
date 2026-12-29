package com.abservice.application.service.tune;

import com.abservice.lib.Result;
import com.abservice.application.service.CommandService;
import com.abservice.application.service.InputPolicy;
import com.abservice.domain.model.policy.Policy;
import com.abservice.domain.model.aggregate.tune.Tune;
import org.jspecify.annotations.Nullable;

/**
 * チューン公開切替コマンドの入力DTO
 *
 * @param tuneId
 *            対象のチューンID
 * @param published
 *            公開する場合はtrue
 */
public record SetTunePublicationInput(@Nullable String tuneId,
        boolean published,
        @Nullable Integer expectedRevision) implements CommandService.Input<SetTunePublicationInput> {

    @Override
    public Policy<SetTunePublicationInput> policy() {
        return new InputPolicy<>(SetTunePublicationInput::parsed);
    }

    Result<Tune.Id> parsed() {
        return Tune.Id.fromInput(tuneId())
                .mapErrorFields(field -> "tuneId");
    }
}
