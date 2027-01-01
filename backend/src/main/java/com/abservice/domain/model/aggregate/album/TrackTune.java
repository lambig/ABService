package com.abservice.domain.model.aggregate.album;

import com.abservice.domain.model.AggregateFactory;
import com.abservice.domain.model.aggregate.tune.Tune;
import com.abservice.domain.model.entity.DomainEntity;
import com.abservice.domain.model.policy.Policy;
import com.abservice.domain.model.vo.album.TrackTuneTitle;
import com.abservice.domain.model.vo.credit.Credit;
import com.abservice.domain.model.vo.link.Url;
import com.abservice.lib.ErrorResult;
import com.abservice.lib.Result;
import java.util.Objects;
import java.util.Optional;
import java.util.function.Function;
import lombok.EqualsAndHashCode;
import lombok.Getter;
import lombok.experimental.Accessors;
import org.apache.commons.lang3.StringUtils;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.NullUnmarked;
import org.jspecify.annotations.Nullable;

/**
 * トラック内チューン構成（集約内エンティティ）
 *
 * <p>
 * 1トラック内に含まれる個々のチューンと、その順番・名前・クレジット上書き・リンクを表します。 トラック内では {@code seq}
 * で識別され（永続化上は trackId との複合キー）、記述の変更操作では {@code tuneId} を保ちます。
 * 同定の訂正は別の構成要素を生成し、{@link Track#replaceTunes(java.util.List)} で構成を置き換えて表します。
 * </p>
 *
 * <p>
 * {@code tuneTitle}
 * は<b>人が書いた記述</b>としてのチューン名です。紐付け時は曲マスタの正式名か選んだ別名を表示し、元の記述を解除時のために保ちます。
 * {@code composerCreditOverride} / {@code arrangerCreditOverride} は同定後に
 * {@code Tune} 側の 既定値を上書きする位置づけの項目で、同定前はそれ自体がこのチューンのクレジットとして扱われます。
 * </p>
 */
@Getter
@Accessors(fluent = true)
@EqualsAndHashCode(onlyExplicitlyIncluded = true)
public final class TrackTune implements DomainEntity<TrackTune, Integer> {
    /** トラック内での登場順（1, 2, 3, ...） */
    @EqualsAndHashCode.Include
    private final Integer seq;
    /** MC、環境音などの場合はnull */
    private final Tune.@Nullable Id tuneId;
    /** 曲マスタで選んだ別名。未指定なら正式名。 */
    @Nullable
    private final String synonymId;
    /** チューン名（人が書いた記述）。MC・環境音など名前を持たない構成要素の場合はnull */
    @Nullable
    private final TrackTuneTitle tuneTitle;
    /** nullの場合はTune側のデフォルトを使用 */
    @Nullable
    private final Credit composerCreditOverride;
    /** nullの場合はTune側のデフォルトを使用 */
    @Nullable
    private final Credit arrangerCreditOverride;
    /** この録音で手掛かりとした演奏者。Tuneの既定値は使わない。 */
    @Nullable
    private final Credit sourcePerformerCredit;
    /** 外部リンク（the session、自サイト等） */
    @Nullable
    private final Url linkUrl;

    /** seq必須違反時のエラー */
    private static final ErrorResult SEQ_REQUIRED_ERROR = new ErrorResult(
            "seq",
            "Seq cannot be null",
            "SEQ_REQUIRED");

    /** seqが正の整数でない場合のエラー */
    private static final ErrorResult SEQ_NOT_POSITIVE_ERROR = new ErrorResult(
            "seq",
            "Seq must be a positive integer",
            "SEQ_NOT_POSITIVE");

    private TrackTune(Integer seq, Tune.@Nullable Id tuneId, @Nullable String synonymId,
            @Nullable TrackTuneTitle tuneTitle,
            @Nullable Credit composerCreditOverride, @Nullable Credit arrangerCreditOverride,
            @Nullable Credit sourcePerformerCredit,
            @Nullable Url linkUrl) {
        this.seq = seq;
        this.tuneId = tuneId;
        this.synonymId = synonymId;
        this.tuneTitle = tuneTitle;
        this.composerCreditOverride = composerCreditOverride;
        this.arrangerCreditOverride = arrangerCreditOverride;
        this.sourcePerformerCredit = sourcePerformerCredit;
        this.linkUrl = linkUrl;
    }

    public record Selection(Tune.@Nullable Id id, @Nullable String synonym) {
    }

    private static TrackTune factory(@Nullable Integer seq, Selection selection,
            @Nullable TrackTuneTitle tuneTitle, @Nullable Credit composerCreditOverride,
            @Nullable Credit arrangerCreditOverride, @Nullable Credit sourcePerformerCredit, @Nullable Url linkUrl) {
        return Policy.<Stub>all(
                Policy.of(
                        self -> self.seq() != null,
                        SEQ_REQUIRED_ERROR),
                Policy.of(
                        self -> isPositiveOrAbsent(self.seq()),
                        SEQ_NOT_POSITIVE_ERROR))
                .verify(
                        new Stub(
                                seq,
                                selection.id(), selection.synonym(),
                                tuneTitle,
                                composerCreditOverride,
                                arrangerCreditOverride,
                                sourcePerformerCredit,
                                linkUrl),
                        Stub::asTrackTune)
                .resolve(Policy::illegalArgument);
    }

    @NullUnmarked
    private record Stub(Integer seq, Tune.Id tuneId, String synonymId, TrackTuneTitle tuneTitle,
            Credit composerCreditOverride,
            Credit arrangerCreditOverride, Credit sourcePerformerCredit, Url linkUrl) {

        @AggregateFactory
        @NonNull
        TrackTune asTrackTune() {
            return new TrackTune(Objects.requireNonNull(seq), tuneId(), synonymId(), tuneTitle(),
                    composerCreditOverride(),
                    arrangerCreditOverride(), sourcePerformerCredit(), linkUrl());
        }
    }

    /**
     * トラック内での識別子（{@code seq}）を取得する
     *
     * @return トラック内での登場順
     */
    @Override
    public Integer id() {
        return seq;
    }

    /**
     * 新規TrackTuneを生成
     *
     * @param seq
     *            シーケンス番号
     * @param tuneId
     *            チューンID（nullable）
     * @param tuneTitle
     *            チューン名（nullable）
     * @param composerCreditOverride
     *            作曲者クレジット上書き（nullable）
     * @param arrangerCreditOverride
     *            アレンジャークレジット上書き（nullable）
     * @param sourcePerformerCredit
     *            この構成曲の元になった演奏者（nullable）
     * @param linkUrl
     *            リンクURL（nullable）
     * @return 新規TrackTune
     */
    public static TrackTune create(Integer seq, Tune.@Nullable Id tuneId, @Nullable TrackTuneTitle tuneTitle,
            @Nullable Credit composerCreditOverride, @Nullable Credit arrangerCreditOverride,
            @Nullable Credit sourcePerformerCredit,
            @Nullable Url linkUrl) {
        return TrackTune.factory(
                seq,
                new Selection(tuneId, null),
                tuneTitle,
                composerCreditOverride,
                arrangerCreditOverride,
                sourcePerformerCredit,
                linkUrl);
    }

    /**
     * 永続化層からの再構成
     *
     * @param seq
     *            シーケンス番号
     * @param tuneId
     *            チューンID（nullable）
     * @param tuneTitle
     *            チューン名（nullable）
     * @param composerCreditOverride
     *            作曲者クレジット上書き（nullable）
     * @param arrangerCreditOverride
     *            アレンジャークレジット上書き（nullable）
     * @param sourcePerformerCredit
     *            この構成曲の元になった演奏者（nullable）
     * @param linkUrl
     *            リンクURL（nullable）
     * @return 再構成されたTrackTune
     */
    public static TrackTune reconstruct(Integer seq, Tune.@Nullable Id tuneId, @Nullable TrackTuneTitle tuneTitle,
            @Nullable Credit composerCreditOverride, @Nullable Credit arrangerCreditOverride,
            @Nullable Credit sourcePerformerCredit,
            @Nullable Url linkUrl) {
        return reconstructSelected(
                seq,
                new Selection(tuneId, null),
                tuneTitle,
                composerCreditOverride,
                arrangerCreditOverride,
                sourcePerformerCredit,
                linkUrl);
    }

    public static TrackTune reconstructSelected(Integer seq, Selection selection, @Nullable TrackTuneTitle tuneTitle,
            @Nullable Credit composerCreditOverride, @Nullable Credit arrangerCreditOverride,
            @Nullable Credit sourcePerformerCredit, @Nullable Url linkUrl) {
        return TrackTune.factory(
                seq,
                selection,
                tuneTitle,
                composerCreditOverride,
                arrangerCreditOverride,
                sourcePerformerCredit,
                linkUrl);
    }

    /**
     * 外部入力からチューン構成を生成します。
     *
     * <p>
     * 例外をスローせず、検証結果を {@link Result} で返します。{@code seq} の必須検証と、各値オブジェクトの
     * 検証を独立に行い、エラーを集約します。空白のみの文字列は未指定として扱います。
     * </p>
     *
     * <p>
     * 元の記述を検証後、選択された曲と別名は identify で設定します。
     * </p>
     *
     * @param seq
     *            シーケンス番号
     * @param tuneTitle
     *            チューン名（nullable）
     * @param composerCreditOverride
     *            作曲者クレジット（nullable）
     * @param arrangerCreditOverride
     *            アレンジャークレジット（nullable）
     * @param sourcePerformerCredit
     *            この構成曲の元になった演奏者（nullable）
     * @param linkUrl
     *            リンクURL（nullable）
     * @return 成功時は {@code TrackTune}、失敗時はエラー
     */
    public static Result<TrackTune> fromInput(@Nullable Integer seq, @Nullable String tuneTitle,
            @Nullable String composerCreditOverride, @Nullable String arrangerCreditOverride,
            @Nullable String sourcePerformerCredit,
            @Nullable String linkUrl) {
        return Result.zip(
                seqPolicy().verify(seq, Function.identity()),
                Result.zip(
                        optional(TrackTuneTitle::fromInput, tuneTitle)
                                .withErrorField("tuneTitle"),
                        optional(Credit::fromInput, composerCreditOverride)
                                .withErrorField("composerCreditOverride"),
                        optional(Credit::fromInput, arrangerCreditOverride)
                                .withErrorField("arrangerCreditOverride"),
                        OptionalFields::new),
                Result.zip(
                        optional(Credit::fromInput, sourcePerformerCredit)
                                .withErrorField("sourcePerformerCredit"),
                        optional(Url::fromInput, linkUrl)
                                .withErrorField("linkUrl"),
                        References::new),
                (validSeq, fields, references) -> TrackTune.create(
                        validSeq,
                        null,
                        fields.tuneTitle().orElse(null),
                        fields.composerCreditOverride().orElse(null),
                        fields.arrangerCreditOverride().orElse(null),
                        references.sourcePerformerCredit().orElse(null),
                        references.linkUrl().orElse(null)));
    }

    /**
     * 元の手書きの名前は別名選択と独立して保持する。所属と実在は保存前に照合する。
     *
     * @param selected
     *            曲の識別子
     * @param synonym
     *            別名の識別子
     * @return 紐付けを反映した行または入力エラー
     */
    public Result<TrackTune> identify(@Nullable String selected, @Nullable String synonym) {
        return Objects.isNull(selected)
                ? Optional.ofNullable(synonym).map(
                        ignored -> Result.<TrackTune>failure(
                                new ErrorResult(
                                        "synonymId",
                                        "別名には曲の指定が必要です",
                                        "TUNE_REQUIRED")))
                        .orElseGet(() -> Result.success(this))
                : Tune.Id.fromInput(selected)
                        .withErrorField("tuneId")
                        .map(
                                id -> factory(
                                        seq,
                                        new Selection(id, synonym),
                                        tuneTitle,
                                        composerCreditOverride,
                                        arrangerCreditOverride,
                                        sourcePerformerCredit,
                                        linkUrl));
    }

    private record References(Optional<Credit> sourcePerformerCredit, Optional<Url> linkUrl) {
    }

    private record OptionalFields(Optional<TrackTuneTitle> tuneTitle, Optional<Credit> composerCreditOverride,
            Optional<Credit> arrangerCreditOverride) {
    }

    private static Policy<Integer> seqPolicy() {
        return Policy.all(
                Policy.of(
                        Objects::nonNull,
                        SEQ_REQUIRED_ERROR),
                Policy.of(
                        TrackTune::isPositiveOrAbsent,
                        SEQ_NOT_POSITIVE_ERROR));
    }

    /**
     * 未指定（null）か正の整数かを判定する。
     *
     * <p>
     * 必須検証と値域検証を独立に評価してエラーを集約するため、未指定は本判定では違反にしない。
     * </p>
     *
     * @param seq
     *            シーケンス番号（nullable）
     * @return 未指定または正の整数ならtrue
     */
    private static boolean isPositiveOrAbsent(@Nullable Integer seq) {
        return Optional.ofNullable(seq)
                .map(value -> value > 0)
                .orElse(true);
    }

    private static <T> Result<Optional<T>> optional(Function<String, Result<T>> fromInput, @Nullable String value) {
        return Optional.ofNullable(value)
                .filter(StringUtils::isNotBlank)
                .map(
                        present -> fromInput.apply(present)
                                .map(Optional::of))
                .orElseGet(() -> Result.<Optional<T>>success(Optional.empty()));
    }

    /**
     * チューン名を変更
     *
     * @param newTuneTitle
     *            新しいチューン名
     * @return 更新されたTrackTune
     */
    public TrackTune changeTuneTitle(@Nullable TrackTuneTitle newTuneTitle) {
        return TrackTune.factory(
                seq,
                new Selection(tuneId, synonymId),
                newTuneTitle,
                composerCreditOverride,
                arrangerCreditOverride,
                sourcePerformerCredit,
                linkUrl);
    }

    /**
     * 作曲者クレジット上書きを変更
     *
     * @param newComposerCreditOverride
     *            新しい作曲者クレジット上書き
     * @return 更新されたTrackTune
     */
    public TrackTune changeComposerCreditOverride(@Nullable Credit newComposerCreditOverride) {
        return TrackTune.factory(
                seq,
                new Selection(tuneId, synonymId),
                tuneTitle,
                newComposerCreditOverride,
                arrangerCreditOverride,
                sourcePerformerCredit,
                linkUrl);
    }

    /**
     * アレンジャークレジット上書きを変更
     *
     * @param newArrangerCreditOverride
     *            新しいアレンジャークレジット上書き
     * @return 更新されたTrackTune
     */
    public TrackTune changeArrangerCreditOverride(@Nullable Credit newArrangerCreditOverride) {
        return TrackTune.factory(
                seq,
                new Selection(tuneId, synonymId),
                tuneTitle,
                composerCreditOverride,
                newArrangerCreditOverride,
                sourcePerformerCredit,
                linkUrl);
    }

    /**
     * リンクURLを変更
     *
     * @param newLinkUrl
     *            新しいリンクURL
     * @return 更新されたTrackTune
     */
    public TrackTune changeLinkUrl(@Nullable Url newLinkUrl) {
        return TrackTune.factory(
                seq,
                new Selection(tuneId, synonymId),
                tuneTitle,
                composerCreditOverride,
                arrangerCreditOverride,
                sourcePerformerCredit,
                newLinkUrl);
    }
}
