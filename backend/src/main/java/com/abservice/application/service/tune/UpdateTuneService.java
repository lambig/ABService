package com.abservice.application.service.tune;
import java.util.Objects;
import com.abservice.lib.ErrorResult;

import com.abservice.application.exception.Failure;
import com.abservice.application.exception.FailureContract;
import com.abservice.application.service.CommandService;
import com.abservice.domain.exception.EntityNotFoundException;
import com.abservice.domain.model.aggregate.tune.Tune;
import com.abservice.domain.repository.tune.TuneRepository;
import com.abservice.lib.Result;
import io.quarkus.hibernate.reactive.panache.common.WithTransaction;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;
import lombok.AllArgsConstructor;

/**
 * チューン更新コマンドサービス
 *
 * <p>
 * {@link UpdateTuneInput} で曲の記述を全項目置換します。公開状態は保存時に維持し、 公開と取り下げは
 * {@link SetTunePublicationService} が扱います。
 * </p>
 *
 * <p>
 * 値の検証は入力自身が担い、本サービスは対象の取得・状態確認・集約への反映と保存を担います。
 * </p>
 */
@ApplicationScoped
@AllArgsConstructor
@FailureContract({Failure.VALIDATION, Failure.NOT_FOUND, Failure.CONFLICT})
public class UpdateTuneService implements CommandService<UpdateTuneInput, UpdateTuneOutput> {

    private final TuneRepository tuneRepository;

    @WithTransaction
    @Override
    public Uni<UpdateTuneOutput> execute(UpdateTuneInput input) {
        return input.asRequested()
                .flatMap(this::findExisting)
                .flatMap(existing -> input.asValidated(valid -> validateAndApply(existing, valid)))
                .flatMap(
                        tune -> tuneRepository.replaceWithScore(
                                tune,
                                input.scoreAbc(),
                                input.expectedRevision(),
                                input.synonyms(),
                                input.newSynonyms()))
                .map(UpdateTuneService::toOutput);
    }

    private Uni<Tune> findExisting(Tune.Id id) {
        return tuneRepository.findById(id)
                .onItem()
                .ifNull()
                .failWith(() -> EntityNotFoundException.of("Tune", id.value()));
    }

    static Result<Tune> validateAndApply(Tune existing, UpdateTuneInput input) {
        return Boolean.logicalAnd(existing.title().unnamed(), Objects.isNull(input.unnamed()))
                ? Result.failure(
                        new ErrorResult(
                                "unnamed",
                                "無名曲の更新には名前の有無を明示してください",
                                "TUNE_NAME_STATE_REQUIRED"))
                : input.bodyValues()
                        .map(
                                values -> Tune.reconstruct(
                                        existing.id(),
                                        values.title(),
                                        values.tuneKind(),
                                        values.composer()
                                                .orElse(null),
                                        values.arranger()
                                                .orElse(null),
                                        input.originalWorkTitle(),
                                        input.originalWorkCredit(),
                                        input.tuneType(),
                                        input.defaultKey(),
                                        input.defaultTempo()));
    }

    private static UpdateTuneOutput toOutput(Tune tune) {
        return new UpdateTuneOutput(
                tune.id()
                        .value(),
                tune.title()
                        .value(),
                tune.tuneKind()
                        .name());
    }
}
