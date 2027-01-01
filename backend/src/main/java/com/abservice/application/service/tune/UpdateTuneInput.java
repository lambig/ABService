package com.abservice.application.service.tune;
import java.util.Map;

import java.util.Optional;
import java.util.List;
import com.abservice.domain.model.policy.Policies;
import com.abservice.lib.ErrorResult;
import com.abservice.application.service.CommandService;
import com.abservice.application.service.InputPolicy;
import com.abservice.domain.model.policy.Policy;
import com.abservice.domain.exception.ValidationException;
import com.abservice.domain.model.aggregate.tune.Tune;
import com.abservice.lib.Result;
import io.smallrye.mutiny.Uni;
import org.jspecify.annotations.Nullable;

/**
 * チューン更新コマンドの入力DTO
 *
 * <p>
 * 外部（REST 等）からの未検証入力を表現します。すべての値は文字列（またはInteger）として受け取り、 検証と型への解釈は
 * {@link UpdateTuneService} が {@code Result} 経由で行います。
 * </p>
 *
 * @param tuneId
 *            更新対象のチューンID
 * @param title
 *            正式名（無名曲の場合のみ省略）
 * @param tuneKind
 *            チューン種別（{@code com.abservice.domain.model.vo.tune.TuneKind}
 *            の列挙子名。必須）
 * @param defaultComposerCredit
 *            デフォルト作曲者クレジット（nullable）
 * @param defaultArrangerCredit
 *            デフォルトアレンジャークレジット（nullable）
 * @param originalWorkTitle
 *            原曲タイトル（nullable）
 * @param originalWorkCredit
 *            原曲クレジット（nullable）
 * @param tuneType
 *            チューンタイプ（nullable。例: リール、ジグ）
 * @param defaultKey
 *            デフォルトキー（nullable）
 * @param defaultTempo
 *            デフォルトテンポ（nullable。単位はBPM）
 */
public record UpdateTuneInput(
        @Nullable String tuneId,
        @Nullable String title,
        @Nullable String tuneKind,
        @Nullable String defaultComposerCredit,
        @Nullable String defaultArrangerCredit,
        @Nullable String originalWorkTitle,
        @Nullable String originalWorkCredit,
        @Nullable String tuneType,
        @Nullable String defaultKey,
        @Nullable Integer defaultTempo,
        @Nullable String scoreAbc,
        @Nullable Integer expectedRevision, @Nullable Map<String, String> synonyms,
        @Nullable List<String> newSynonyms,
        @Nullable Boolean unnamed) implements CommandService.Input<UpdateTuneInput> {
    @Override
    public Policy<UpdateTuneInput> policy() {
        return new InputPolicy<>(UpdateTuneInput::validatedValues);
    }

    private Result<CreateTuneInput.Values> validatedValues() {
        return requested()
                .flatMap(_ -> bodyValues());
    }

    Result<CreateTuneInput.Values> bodyValues() {
        return new CreateTuneInput(
                title(),
                tuneKind(),
                defaultComposerCredit(),
                defaultArrangerCredit(),
                originalWorkTitle(),
                originalWorkCredit(),
                tuneType(),
                defaultKey(),
                defaultTempo(), scoreAbc(), synonyms(), newSynonyms(), unnamed())
                .parsed();
    }

    Uni<Tune.Id> asRequested() {
        return Uni.createFrom()
                .item(
                        () -> requested()
                                .resolve(ValidationException::new));
    }

    private Result<Tune.Id> requested() {
        return requested(tuneId(), expectedRevision())
                .mapErrorFields(
                        field -> "revision".equals(field)
                                ? "expectedRevision"
                                : field);
    }

    static Result<Tune.Id> requested(@Nullable String tuneId, @Nullable Integer revision) {
        final var id = Tune.Id.fromInput(tuneId)
                .mapErrorFields(field -> "tuneId");
        return Policies.combine(List.of(id, revision(revision)), id::resolve);
    }

    private static Result<Integer> revision(@Nullable Integer value) {
        return Optional.ofNullable(value)
                .filter(number -> number >= 0)
                .map(Result::success)
                .orElseGet(
                        () -> Result.failure(
                                new ErrorResult(
                                        "revision",
                                        "確認した曲の版を指定してください。",
                                        "TUNE_EXPECTED_REVISION_REQUIRED")));
    }
}
