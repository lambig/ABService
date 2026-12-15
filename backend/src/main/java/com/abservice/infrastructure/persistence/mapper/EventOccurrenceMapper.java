package com.abservice.infrastructure.persistence.mapper;

import static com.abservice.domain.model.DomainObject.asType;
import com.abservice.domain.model.aggregate.event.EventOccurrence;
import com.abservice.domain.model.aggregate.event.EventDay;
import com.abservice.domain.model.vo.event.DayParticipation;
import com.abservice.domain.model.vo.event.DeclineReason;
import com.abservice.domain.model.vo.event.EventName;
import com.abservice.domain.model.vo.event.EventLocation;
import com.abservice.domain.model.vo.time.BusinessDate;
import com.abservice.infrastructure.persistence.entity.EventOccurrenceTableRecord;
import com.abservice.infrastructure.persistence.entity.EventDayTableRecord;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.function.Function;

/** 開催回・日程と永続化レコードの変換。 */
public final class EventOccurrenceMapper {
    private static final Map<String, Function<EventDayTableRecord, DayParticipation>> READERS = Map.of(
            "NONE",
            _ -> new DayParticipation.None(),
            "CONSIDERING",
            _ -> new DayParticipation.Considering(),
            "APPLYING",
            _ -> new DayParticipation.Applying(),
            "APPLIED",
            _ -> new DayParticipation.Applied(),
            "SELECTED",
            _ -> new DayParticipation.Selected(),
            "CONFIRMED",
            row -> new DayParticipation.Confirmed(row.getSpaceNumber()),
            "DECLINED",
            row -> new DayParticipation.Declined(DeclineReason.valueOf(row.getDeclineReason())));
    private static final Map<Class<? extends DayParticipation>, String> STATUSES = Map.of(
            DayParticipation.None.class,
            "NONE",
            DayParticipation.Considering.class,
            "CONSIDERING",
            DayParticipation.Applying.class,
            "APPLYING",
            DayParticipation.Applied.class,
            "APPLIED",
            DayParticipation.Selected.class,
            "SELECTED",
            DayParticipation.Confirmed.class,
            "CONFIRMED",
            DayParticipation.Declined.class,
            "DECLINED");
    private EventOccurrenceMapper() {
    }
    public static EventOccurrence toDomain(EventOccurrenceTableRecord record) {
        return EventOccurrence.reconstruct(
                new EventOccurrence.Id(record.getDomainId()),
                new EventName(record.getName()),
                Optional.ofNullable(record.getCountry())
                        .map(
                                country -> new EventLocation(
                                        country,
                                        record.getRegion(),
                                        record.getLocality(),
                                        record.getTimeZone()))
                        .orElse(null),
                record.getDays()
                        .stream()
                        .map(EventOccurrenceMapper::toDay)
                        .toList());
    }
    public static void copyLocation(EventOccurrenceTableRecord record, EventOccurrence source) {
        final var location = Optional.ofNullable(source.location());
        record.setCountry(
                location.map(EventLocation::country)
                        .orElse(null))
                .setRegion(
                        location.map(EventLocation::region)
                                .orElse(null))
                .setLocality(
                        location.map(EventLocation::locality)
                                .orElse(null))
                .setTimeZone(
                        location.map(EventLocation::timeZone)
                                .orElse(null));
    }
    private static EventDay toDay(EventDayTableRecord record) {
        return EventDay.reconstruct(
                new EventDay.Id(record.getDomainId()),
                Optional.ofNullable(record.getOccursOn())
                        .map(BusinessDate::of)
                        .orElse(null),
                Objects.requireNonNull(READERS.get(record.getParticipationStatus()))
                        .apply(record),
                record.isListingRequested());
    }
    public static EventDayTableRecord copyDay(
            EventDayTableRecord target,
            EventDay source,
            int position) {
        return target.setDomainId(
                source.id()
                        .value())
                .setPosition(position)
                .setOccursOn(
                        Optional.ofNullable(source.date())
                                .map(BusinessDate::asLocalDate)
                                .orElse(null))
                .setParticipationStatus(
                        Objects.requireNonNull(
                                STATUSES.get(
                                        source.participation()
                                                .getClass())))
                .setSpaceNumber(
                        Optional.of(source.participation())
                                .map(asType(DayParticipation.Confirmed.class))
                                .map(DayParticipation.Confirmed::spaceNumber)
                                .orElse(null))
                .setDeclineReason(
                        Optional.of(source.participation())
                                .map(asType(DayParticipation.Declined.class))
                                .map(DayParticipation.Declined::reason)
                                .map(DeclineReason::name)
                                .orElse(null))
                .setListingRequested(source.listingRequested());
    }
}
