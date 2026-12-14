package com.abservice.application.service.event;
import com.abservice.domain.model.policy.Policy;
import com.abservice.domain.model.vo.event.DayParticipation;
import com.abservice.domain.model.vo.event.DeclineReason;
import com.abservice.domain.model.vo.time.BusinessDate;
import com.abservice.lib.ErrorResult;
import com.abservice.lib.Result;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.function.Function;
import org.apache.commons.lang3.StringUtils;
import org.jspecify.annotations.Nullable;
/**
 * Explicit participation and listing intent; unrelated payloads are rejected.
 */
public record EventDayInput(@Nullable String date,
        @Nullable String status,
        @Nullable String spaceNumber,

        @Nullable String declineReason,
        @Nullable Boolean listingRequested) {
    private static final Map<String, Function<EventDayInput, Result<DayParticipation>>> STATES = Map.of(
            "NONE",
            value -> value.empty()
                    .map(_ -> new DayParticipation.None()),

            "CONSIDERING",
            value -> value.empty()
                    .map(_ -> new DayParticipation.Considering()),

            "APPLYING",
            value -> value.empty()
                    .map(_ -> new DayParticipation.Applying()),

            "APPLIED",
            value -> value.empty()
                    .map(_ -> new DayParticipation.Applied()),

            "SELECTED",
            value -> value.empty()
                    .map(_ -> new DayParticipation.Selected()),

            "CONFIRMED",
            EventDayInput::confirmed,

            "DECLINED",
            EventDayInput::declined);
    Result<Values> parsed() {
        return Result.zip(
                new EventDateInput(date)
                        .parsed(),
                participation(),

                Policy.<Boolean>of(
                        Objects::nonNull,

                        new ErrorResult("listingRequested",
                                "Listing intent is required",
                                "EVENT_LISTING_REQUIRED"))
                        .verify(
                                listingRequested,
                                Function.identity()),

                (day,
                        state,
                        listing) -> new Values(day.orElse(null),
                                state,
                                listing));
    }
    private Result<DayParticipation> participation() {
        return Optional.ofNullable(status)
                .map(STATES::get)
                .map(factory -> factory.apply(this))
                .orElseGet(
                        () -> Result.failure(
                                new ErrorResult("status",
                                        "Unknown participation state",
                                        "EVENT_STATUS_INVALID")));
    }
    private Result<EventDayInput> empty() {
        return Policy.<EventDayInput>all(
                Policy.of(
                        value -> value.spaceNumber() == null,
                        new ErrorResult("spaceNumber",
                                "Placement is only valid for CONFIRMED",
                                "EVENT_SPACE_UNEXPECTED")),

                Policy.of(
                        value -> value.declineReason() == null,
                        new ErrorResult("declineReason",
                                "Reason is only valid for DECLINED",
                                "EVENT_REASON_UNEXPECTED")))
                .verify(
                        this,
                        Function.identity());
    }
    private Result<DayParticipation> confirmed() {
        return Policy.<EventDayInput>all(
                Policy.of(
                        value -> StringUtils.isNotBlank(value.spaceNumber()),
                        new ErrorResult("spaceNumber",
                                "Placement is required",
                                "EVENT_SPACE_REQUIRED")),

                Policy.of(
                        value -> value.declineReason() == null,
                        new ErrorResult("declineReason",
                                "Reason is only valid for DECLINED",
                                "EVENT_REASON_UNEXPECTED")))
                .verify(
                        this,
                        value -> new DayParticipation.Confirmed(Objects.requireNonNull(value.spaceNumber())));
    }
    private Result<DayParticipation> declined() {
        return Policy.<EventDayInput>of(
                value -> value.spaceNumber() == null,

                new ErrorResult("spaceNumber",
                        "Placement is only valid for CONFIRMED",
                        "EVENT_SPACE_UNEXPECTED"))
                .verify(
                        this,
                        Function.identity())
                .flatMap(EventDayInput::reason);
    }
    private Result<DayParticipation> reason() {
        try {
            return Result.success(
                    new DayParticipation.Declined(DeclineReason.valueOf(
                            Objects.requireNonNullElse(
                                    declineReason,
                                    ""))));
        } catch (IllegalArgumentException exception) {
            return Result.failure(
                    new ErrorResult("declineReason",
                            "Decline reason is required and must be known",
                            "EVENT_REASON_INVALID"));
        }
    }
    record Values(@Nullable BusinessDate date,
            DayParticipation participation,
            boolean listingRequested) {
    }
}
