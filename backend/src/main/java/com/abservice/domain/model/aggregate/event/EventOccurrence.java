package com.abservice.domain.model.aggregate.event;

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

import com.abservice.domain.model.aggregate.Aggregate;
import com.abservice.domain.model.vo.event.EventName;
import com.abservice.domain.model.vo.event.EventLocation;
import java.util.List;
import java.util.stream.Stream;

/** 開催回を識別する集約。同名・同日でも別の開催回は別IDとなる。 */
@Getter
@Accessors(fluent = true)
@EqualsAndHashCode(onlyExplicitlyIncluded = true)
public final class EventOccurrence implements Aggregate<EventOccurrence, EventOccurrence.Id> {
    /** 開催回の識別子。 */
    @EqualsAndHashCode.Include
    private final Id id;
    /** 訂正可能な催事名。 */
    private final EventName name;
    /** 開催地。登録前は未指定。 */
    private final @Nullable EventLocation location;
    /** 開催日ごとの参加記録。 */
    private final List<EventDay> days;

    @DomainConstructor
    private EventOccurrence(
            Id id,
            EventName name,
            @Nullable EventLocation location,
            List<EventDay> days) {
        this.id = id;
        this.name = name;
        this.location = location;
        this.days = List.copyOf(days);
    }

    @DomainFactory
    private static EventOccurrence factory(
            Id id,
            EventName name,
            @Nullable EventLocation location,
            List<EventDay> days) {
        return Policy.<Stub>all(
                Policy.of(
                        stub -> stub.id() != null,
                        new ErrorResult(
                                "id",
                                "Occurrence ID is required",
                                "EVENT_ID_REQUIRED")),
                Policy.of(
                        stub -> stub.name() != null,
                        new ErrorResult(
                                "name",
                                "Event name is required",
                                "EVENT_NAME_REQUIRED")),
                Policy.of(
                        stub -> Optional.ofNullable(stub.days())
                                .map(
                                        values -> values.stream()
                                                .allMatch(Objects::nonNull))
                                .orElse(false),
                        new ErrorResult(
                                "days",
                                "Days cannot contain null",
                                "EVENT_DAYS_REQUIRED")))
                .verify(
                        new Stub(
                                id,
                                name,
                                location,
                                days),
                        Function.identity())
                .flatMap(
                        stub -> Policy.<Stub>all(
                                Policy.of(
                                        value -> value.days()
                                                .stream()
                                                .map(EventDay::id)
                                                .distinct()
                                                .count() == value
                                                        .days()
                                                        .size(),
                                        new ErrorResult(
                                                "days",
                                                "Day IDs must be unique",
                                                "EVENT_DAY_DUPLICATE")),
                                Policy.of(
                                        value -> value.days()
                                                .stream()
                                                .map(EventDay::date)
                                                .filter(Objects::nonNull)
                                                .distinct()
                                                .count() == value.days()
                                                        .stream()
                                                        .map(EventDay::date)
                                                        .filter(Objects::nonNull)
                                                        .count(),
                                        new ErrorResult(
                                                "days",
                                                "Known dates must be unique",
                                                "EVENT_DATE_DUPLICATE")))
                                .verify(stub, Stub::asOccurrence))
                .resolve(Policy::illegalArgument);
    }

    @NullUnmarked
    private record Stub(
            Id id,
            EventName name,
            @Nullable EventLocation location,
            List<EventDay> days) {
        @AggregateFactory
        @NonNull
        EventOccurrence asOccurrence() {
            return new EventOccurrence(
                    Objects.requireNonNull(id),
                    Objects.requireNonNull(name),
                    location,
                    Objects.requireNonNull(days));
        }
    }

    /**
     * 作品・記事・本人参加を要求せず、新しい開催回を登録する。
     *
     * @param name
     *            催事名
     * @return 日程未登録の開催回
     */
    @DomainFactory
    public static EventOccurrence create(EventName name) {
        return factory(
                Id.generate(),
                name,
                null,
                List.of());
    }

    /**
     * 保存済みの開催回を再構成する。
     *
     * @param id
     *            開催回ID
     * @param name
     *            催事名
     * @param location
     *            開催地。未登録ならnull
     * @param days
     *            日程ごとの参加
     * @return 開催回
     */
    @DomainFactory
    public static EventOccurrence reconstruct(
            Id id,
            EventName name,
            @Nullable EventLocation location,
            List<EventDay> days) {
        return factory(
                id,
                name,
                location,
                days);
    }

    /**
     * 開催回の同一性を保って名称を訂正する。
     *
     * @param newName
     *            訂正後の名称
     * @return 訂正後の開催回
     */
    public EventOccurrence rename(EventName newName) {
        return factory(
                id,
                newName,
                location,
                days);
    }

    /**
     * 開催地を登録・訂正する。未登録に戻しても日程ごとの掲載意思は保持する。
     *
     * @param newLocation
     *            新しい開催地。解除時はnull
     * @return 訂正後の開催回
     */
    public EventOccurrence changeLocation(@Nullable EventLocation newLocation) {
        return factory(
                id,
                name,
                newLocation,
                days);
    }

    /**
     * 開催日程を追加する。日付未定でも安定したIDを割り当てる。
     *
     * @param date
     *            開催日。未定ならnull
     * @return 追加後の開催回
     */
    public EventOccurrence addDay(@Nullable BusinessDate date) {
        return factory(
                id,
                name,
                location,
                Stream.concat(days.stream(), Stream.of(EventDay.create(date)))
                        .toList());
    }

    /**
     * 指定日程の日付・参加・掲載意思を明示的に訂正する。他の日程へ波及させない。
     *
     * @param dayId
     *            対象日程
     * @param date
     *            訂正後の開催日。未定ならnull
     * @param participation
     *            本人の参加状態
     * @param listingRequested
     *            掲載意思
     * @return 訂正後の開催回
     */
    public EventOccurrence correctDay(
            EventDay.Id dayId,
            @Nullable BusinessDate date,
            DayParticipation participation,
            boolean listingRequested) {
        return Policy.<EventOccurrence>of(
                occurrence -> occurrence.days.stream()
                        .anyMatch(day -> day.hasId(dayId)),
                new ErrorResult(
                        "dayId",
                        "Day does not belong to this occurrence",
                        "EVENT_DAY_NOT_FOUND"))
                .verify(
                        this,
                        occurrence -> factory(
                                occurrence.id,
                                occurrence.name,
                                occurrence.location,
                                occurrence.days.stream()
                                        .map(
                                                day -> day.correctIfMatches(
                                                        dayId,
                                                        date,
                                                        participation,
                                                        listingRequested))
                                        .toList()))
                .resolve(Policy::illegalArgument);
    }

    /**
     * 開催回の識別子。
     *
     * @param value
     *            UUID文字列
     */
    public record Id(String value) implements EntityId<EventOccurrence> {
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
