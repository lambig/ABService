package com.abservice.domain.model.aggregate.event;

import static io.github.lambig.funcifextension.predicate.Predicates.and;

import com.abservice.domain.model.AggregateFactory;
import com.abservice.domain.model.DomainConstructor;
import com.abservice.domain.model.DomainFactory;
import com.abservice.domain.model.EntityId;
import com.abservice.domain.model.policy.Policy;
import com.abservice.domain.model.vo.event.DayParticipation;
import com.abservice.domain.model.vo.time.BusinessDate;
import com.abservice.lib.ErrorResult;
import com.abservice.lib.Result;
import java.util.Objects;
import java.util.Optional;
import java.util.function.Function;
import lombok.EqualsAndHashCode;
import lombok.Getter;
import lombok.experimental.Accessors;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.NullUnmarked;
import org.jspecify.annotations.Nullable;

import com.abservice.domain.model.entity.DomainEntity;

/** 日付訂正や当落・配置の変更を通して同一性を保つ開催日程。 */
@Getter
@Accessors(fluent = true)
@EqualsAndHashCode(onlyExplicitlyIncluded = true)
public final class EventDay implements DomainEntity<EventDay, EventDay.Id> {
    /** 日程の識別子。 */
    @EqualsAndHashCode.Include
    private final Id id;
    /** 開催日。未定はnull。 */
    private final @Nullable BusinessDate date;
    /** 本人の参加状態。 */
    private final DayParticipation participation;
    /** 管理者の掲載意思。落選で自動消去しない。 */
    private final boolean listingRequested;

    @DomainConstructor
    private EventDay(
            Id id,
            @Nullable BusinessDate date,
            DayParticipation participation,
            boolean listingRequested) {
        this.id = id;
        this.date = date;
        this.participation = participation;
        this.listingRequested = listingRequested;
    }

    @DomainFactory
    private static EventDay factory(
            Id id,
            @Nullable BusinessDate date,
            DayParticipation participation,
            boolean listingRequested) {
        return Policy.<Stub>all(
                Policy.of(
                        stub -> stub.id() != null,
                        new ErrorResult(
                                "id",
                                "Day ID is required",
                                "EVENT_DAY_ID_REQUIRED")),
                Policy.of(
                        stub -> stub.participation() != null,
                        new ErrorResult(
                                "participation",
                                "Participation is required",
                                "EVENT_PARTICIPATION_REQUIRED")))
                .verify(
                        new Stub(
                                id,
                                date,
                                participation,
                                listingRequested),
                        Stub::asDay)
                .resolve(Policy::illegalArgument);
    }

    @NullUnmarked
    private record Stub(
            Id id,
            BusinessDate date,
            DayParticipation participation,
            boolean listingRequested) {
        @AggregateFactory
        @NonNull
        EventDay asDay() {
            return new EventDay(
                    Objects.requireNonNull(id),
                    date,
                    Objects.requireNonNull(participation),
                    listingRequested);
        }
    }

    static EventDay create(@Nullable BusinessDate date) {
        return factory(
                Id.generate(),
                date,
                new DayParticipation.None(),
                false);
    }

    /**
     * 保存状態を再構成する。
     *
     * @param id
     *            日程ID
     * @param date
     *            開催日。未定ならnull
     * @param participation
     *            本人の参加状態
     * @param listingRequested
     *            掲載意思
     * @return 日程
     */
    @DomainFactory
    public static EventDay reconstruct(
            Id id,
            @Nullable BusinessDate date,
            DayParticipation participation,
            boolean listingRequested) {
        return factory(
                id,
                date,
                participation,
                listingRequested);
    }

    EventDay correctIfMatches(
            Id target,
            @Nullable BusinessDate newDate,
            DayParticipation newParticipation,
            boolean newListingRequested) {
        return Optional.of(this)
                .filter(day -> day.hasId(target))
                .map(
                        day -> factory(
                                day.id,
                                newDate,
                                newParticipation,
                                newListingRequested))
                .orElse(this);
    }

    /** @return 日付・掲載意思・参加状態が予定の掲載条件を満たす場合true。期間の絞込みは照会側で行う */
    public boolean isListingCandidate() {
        return and(
                (EventDay day) -> day.date != null,
                EventDay::listingRequested,
                day -> day.participation.allowsListing())
                .test(this);
    }

    /**
     * 開催日程の識別子。
     *
     * @param value
     *            UUID文字列
     */
    public record Id(String value) implements EntityId<EventDay> {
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
