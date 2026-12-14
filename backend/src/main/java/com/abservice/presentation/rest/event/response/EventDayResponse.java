package com.abservice.presentation.rest.event.response;
import java.time.LocalDate;
import org.jspecify.annotations.Nullable;
/** Admin day output. */
public record EventDayResponse(String id,
        @Nullable LocalDate date,
        EventParticipationResponse status,

        @Nullable String spaceNumber,
        @Nullable EventDeclineReasonResponse declineReason,
        boolean listingRequested) {
}
