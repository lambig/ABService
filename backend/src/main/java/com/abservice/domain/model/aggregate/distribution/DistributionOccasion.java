package com.abservice.domain.model.aggregate.distribution;

import static io.github.lambig.funcifextension.predicate.Predicates.and;
import static io.github.lambig.funcifextension.predicate.Predicates.or;
import static java.util.function.Predicate.not;
import static java.util.stream.Collectors.collectingAndThen;
import static java.util.stream.Collectors.toList;

import com.abservice.domain.model.aggregate.event.EventOccurrence;
import com.abservice.domain.model.AggregateFactory;
import com.abservice.domain.model.DomainConstructor;
import com.abservice.domain.model.DomainFactory;
import com.abservice.domain.model.EntityId;
import com.abservice.domain.model.aggregate.Aggregate;
import com.abservice.domain.model.aggregate.album.Album;
import com.abservice.domain.model.policy.Policy;
import com.abservice.domain.model.vo.distribution.AcquisitionMethod;
import com.abservice.domain.model.vo.time.BusinessDateTime;
import com.abservice.domain.model.vo.distribution.DistributionContext;
import com.abservice.domain.model.vo.distribution.DistributionPrice;
import com.abservice.domain.model.vo.distribution.DistributionStatus;
import com.abservice.lib.ErrorResult;
import com.abservice.lib.Result;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.function.Function;
import java.util.stream.Stream;
import lombok.EqualsAndHashCode;
import lombok.Getter;
import lombok.experimental.Accessors;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.NullUnmarked;
import org.jspecify.annotations.Nullable;

/**
 * 頒布条件の確定・取消を一括で扱う集約。
 *
 * <p>
 * 催事・記事を必須とせず、作品の初出記述や基準額を変更しない。 確定は条件が揃ったことを表し、実施・販売・公開の事実ではない。
 * </p>
 */
@Getter
@Accessors(fluent = true)
@EqualsAndHashCode(onlyExplicitlyIncluded = true)
public final class DistributionOccasion implements Aggregate<DistributionOccasion, DistributionOccasion.Id> {
    /** 頒布機会を識別するID。 */
    @EqualsAndHashCode.Include
    private final Id id;
    /** 関連する開催回。本人の参加や日程には依存しない。 */
    private final EventOccurrence.@Nullable Id eventId;
    /** 全明細に共通する条件。 */
    private final DistributionContext context;
    /** 条件の草案・確定・取消の区別。 */
    private final DistributionStatus status;
    /** この機会で扱う作品別の条件。 */
    private final List<DistributionLine> lines;

    @DomainConstructor
    private DistributionOccasion(
            Id id,
            EventOccurrence.@Nullable Id eventId,
            DistributionContext context,
            DistributionStatus status,
            List<DistributionLine> lines) {
        this.id = id;
        this.eventId = eventId;
        this.context = context;
        this.status = status;
        this.lines = List.copyOf(lines);
    }

    @DomainFactory
    private static DistributionOccasion factory(
            Id id,
            EventOccurrence.@Nullable Id eventId,
            DistributionContext context,
            DistributionStatus status,
            List<DistributionLine> lines) {
        return Policy.<Stub>all(

                Policy.of(
                        stub -> stub.id() != null,
                        new ErrorResult(
                                "id",
                                "Occasion ID is required",
                                "DISTRIBUTION_ID_REQUIRED")),
                Policy.of(
                        stub -> stub.context() != null,
                        new ErrorResult(
                                "context",
                                "Context is required",
                                "DISTRIBUTION_CONTEXT_REQUIRED")),
                Policy.of(
                        stub -> stub.status() != null,
                        new ErrorResult(
                                "status",
                                "Status is required",
                                "DISTRIBUTION_STATUS_REQUIRED")),
                Policy.of(
                        stub -> Optional.ofNullable(stub.lines())
                                .map(
                                        values -> values.stream()
                                                .allMatch(Objects::nonNull))
                                .orElse(false),
                        new ErrorResult(
                                "lines",
                                "Lines cannot contain null",
                                "DISTRIBUTION_LINES_REQUIRED")))
                .verify(
                        new Stub(
                                id,
                                eventId,
                                context,
                                status,
                                lines),
                        Function.identity())
                .flatMap(
                        stub -> Policy.<Stub>all(

                                Policy.of(
                                        value -> value.lines()
                                                .stream()
                                                .map(DistributionLine::id)
                                                .distinct()
                                                .count() == value.lines()
                                                        .size(),
                                        new ErrorResult(
                                                "lines",
                                                "Line IDs must be unique",
                                                "DISTRIBUTION_LINE_DUPLICATE")),
                                Policy.of(
                                        value -> value.lines()
                                                .stream()
                                                .map(DistributionLine::albumId)
                                                .distinct()
                                                .count() == value.lines()
                                                        .size(),
                                        new ErrorResult(
                                                "lines",
                                                "An album can only occur once",
                                                "DISTRIBUTION_ALBUM_DUPLICATE")),
                                Policy.of(
                                        or(
                                                not(value -> value.status() instanceof DistributionStatus.Confirmed),
                                                and(
                                                        value -> value.lines()
                                                                .stream()
                                                                .findAny()
                                                                .isPresent(),
                                                        value -> value.lines()
                                                                .stream()
                                                                .allMatch(DistributionLine::isComplete))),
                                        new ErrorResult(
                                                "lines",
                                                "Confirmed occasions require complete lines",
                                                "DISTRIBUTION_INCOMPLETE")))
                                .verify(stub, Stub::asOccasion))
                .resolve(Policy::illegalArgument);
    }

    @NullUnmarked
    private record Stub(
            Id id,
            EventOccurrence.@Nullable Id eventId,
            DistributionContext context,
            DistributionStatus status,
            List<DistributionLine> lines) {
        @AggregateFactory
        @NonNull
        DistributionOccasion asOccasion() {
            return new DistributionOccasion(
                    Objects.requireNonNull(id),
                    eventId,
                    Objects.requireNonNull(context),
                    Objects.requireNonNull(status),
                    Objects.requireNonNull(lines));
        }
    }

    /**
     * 空の草案を作る。
     *
     * @param context
     *            共通条件
     * @return 新しい頒布機会
     */
    @DomainFactory
    public static DistributionOccasion create(DistributionContext context) {
        return factory(
                Id.generate(),
                null,
                context,
                new DistributionStatus.Draft(),
                List.of());
    }

    /**
     * 保存状態を検証して再構成する。
     *
     * @param id
     *            機会ID
     * @param eventId
     *            関連する開催回。未指定ならnull
     * @param context
     *            共通条件
     * @param status
     *            状態
     * @param lines
     *            作品別明細
     * @return 頒布機会
     */
    @DomainFactory
    public static DistributionOccasion reconstruct(
            Id id,
            EventOccurrence.@Nullable Id eventId,
            DistributionContext context,
            DistributionStatus status,
            List<DistributionLine> lines) {
        return factory(
                id,
                eventId,
                context,
                status,
                lines);
    }

    /**
     * 作品を新しい明細として追加する。確定後も全明細の条件が揃う追加を明示的な訂正として受け付ける。
     *
     * @param albumId
     *            作品ID
     * @param price
     *            頒価。草案では未定にできる
     * @param acquisitionMethod
     *            入手方法。草案では未定にできる
     * @return 追加後の頒布機会
     */
    public DistributionOccasion addAlbum(
            Album.Id albumId,
            @Nullable DistributionPrice price,
            @Nullable AcquisitionMethod acquisitionMethod) {
        return editable()
                .verify(
                        this,
                        occasion -> Stream.concat(
                                occasion.lines.stream(),
                                Stream.of(
                                        DistributionLine.create(
                                                albumId,
                                                price,
                                                acquisitionMethod)))
                                .collect(
                                        collectingAndThen(
                                                toList(),
                                                values -> factory(
                                                        id,
                                                        eventId,
                                                        context,
                                                        status,
                                                        values))))
                .resolve(Policy::illegalArgument);
    }

    /**
     * 指定した明細の条件だけを訂正する。別機会のIDは受け付けない。
     *
     * @param lineId
     *            訂正対象
     * @param price
     *            訂正後の頒価
     * @param acquisitionMethod
     *            訂正後の入手方法
     * @return 訂正後の頒布機会
     */
    public DistributionOccasion correctLine(
            DistributionLine.Id lineId,
            @Nullable DistributionPrice price,
            @Nullable AcquisitionMethod acquisitionMethod) {
        return editableLine(lineId)
                .verify(
                        this,
                        occasion -> occasion.lines.stream()
                                .map(
                                        line -> line.correctIfMatches(
                                                lineId,
                                                price,
                                                acquisitionMethod))
                                .collect(
                                        collectingAndThen(
                                                toList(),
                                                values -> factory(
                                                        id,
                                                        eventId,
                                                        context,
                                                        status,
                                                        values))))
                .resolve(Policy::illegalArgument);
    }

    /**
     * 明細を明示的な訂正として削除する。確定状態では最後の1件を削除できない。 お品書きの掲載対象から一時的に外す操作とは異なる。
     *
     * @param lineId
     *            削除対象
     * @return 削除後の頒布機会
     */
    public DistributionOccasion removeLine(DistributionLine.Id lineId) {
        return editableLine(lineId)
                .verify(
                        this,
                        occasion -> occasion.lines.stream()
                                .filter(not(line -> line.hasId(lineId)))
                                .collect(
                                        collectingAndThen(
                                                toList(),
                                                values -> factory(
                                                        id,
                                                        eventId,
                                                        context,
                                                        status,
                                                        values))))
                .resolve(Policy::illegalArgument);
    }

    /**
     * 機会全体の共通条件を訂正する。
     *
     * @param newContext
     *            訂正後の共通条件
     * @return 訂正後の頒布機会
     */
    public DistributionOccasion changeContext(DistributionContext newContext) {
        return editable()
                .verify(
                        this,
                        occasion -> factory(
                                occasion.id,
                                eventId,
                                newContext,
                                occasion.status,
                                occasion.lines))
                .resolve(Policy::illegalArgument);
    }

    /**
     * 頒布条件や確定状態を維持して、関連する開催回だけを変更する。
     *
     * @param newEventId
     *            開催回のID。解除時はnull
     * @return 変更後の頒布機会
     */
    public DistributionOccasion changeEvent(EventOccurrence.@Nullable Id newEventId) {
        return editable()
                .verify(
                        this,
                        occasion -> factory(
                                occasion.id,
                                newEventId,
                                occasion.context,
                                occasion.status,
                                occasion.lines))
                .resolve(Policy::illegalArgument);
    }

    /**
     * 全明細の条件を検証して確定する。確定済みなら同じ条件を維持する。
     *
     * @return 確定した頒布機会
     */
    public DistributionOccasion confirm() {
        return editable()
                .verify(
                        this,
                        occasion -> factory(
                                occasion.id,
                                eventId,
                                occasion.context,
                                new DistributionStatus.Confirmed(),
                                occasion.lines))
                .resolve(Policy::illegalArgument);
    }

    /**
     * 機会全体を取り消す。明細は保持し、以後の編集・再確定を拒否する。
     *
     * @return 取消済みの頒布機会
     */
    public DistributionOccasion cancel() {
        return factory(
                id,
                eventId,
                context,
                new DistributionStatus.Cancelled(),
                lines);
    }

    /**
     * 作品削除で参照だけを失効させる。取消済みを含め、状態・明細ID・条件を保持する。
     *
     * @param albumId
     *            削除された作品
     * @param now
     *            失効日時
     * @return 参照失効後の機会
     */
    public DistributionOccasion loseAlbumReference(Album.Id albumId, BusinessDateTime now) {
        return lines.stream()
                .map(line -> line.loseAlbumReference(albumId, now))
                .collect(
                        collectingAndThen(
                                toList(),
                                values -> factory(
                                        id,
                                        eventId,
                                        context,
                                        status,
                                        values)));
    }

    private static Policy<DistributionOccasion> editable() {
        return Policy.of(
                not(occasion -> occasion.status instanceof DistributionStatus.Cancelled),
                new ErrorResult(
                        "status",
                        "Cancelled occasions cannot be edited",
                        "DISTRIBUTION_CANCELLED"));
    }

    private static Policy<DistributionOccasion> editableLine(DistributionLine.Id lineId) {
        return Policy.all(
                editable(),
                Policy.of(
                        occasion -> occasion.lines.stream()
                                .anyMatch(line -> line.hasId(lineId)),
                        new ErrorResult(
                                "lineId",
                                "Line does not belong to this occasion",
                                "DISTRIBUTION_LINE_NOT_FOUND")));
    }

    /**
     * DistributionOccasionの識別子。
     *
     * @param value
     *            UUID文字列
     */
    public record Id(String value) implements EntityId<DistributionOccasion> {
        public Id {
            idPolicy()
                    .verify(value, Function.identity())
                    .resolve(Policy::illegalArgument);
        }

        private static Policy<String> idPolicy() {
            return Policy.of(
                    EntityId::isValidUuid,
                    new ErrorResult(
                            "id",
                            "ID must be a valid UUID",
                            "ID_INVALID_UUID"));
        }

        /**
         * 新しい識別子を生成する。
         *
         * @return 新規ID
         */
        public static Id generate() {
            return new Id(EntityId.generateUuidV7());
        }

        /**
         * 外部入力を検証する。
         *
         * @param value
         *            UUID文字列
         * @return 検証結果
         */
        public static Result<Id> fromInput(@Nullable String value) {
            return idPolicy()
                    .verify(value, Id::new);
        }
    }

}
