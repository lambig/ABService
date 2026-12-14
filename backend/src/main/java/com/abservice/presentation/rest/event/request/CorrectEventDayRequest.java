package com.abservice.presentation.rest.event.request;
import org.jspecify.annotations.Nullable;
import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import org.eclipse.microprofile.openapi.annotations.media.Schema;
/** Participation payloads are checked after the occurrence revision. */
public record CorrectEventDayRequest(
        @JsonDeserialize(using = EventIntegerDeserializer.class) @Nullable Integer expectedRevision,

        @Schema(nullable = true) @Nullable String date,
        @Nullable String status,

        @Schema(nullable = true) @Nullable String spaceNumber,
        @Schema(nullable = true) @Nullable String declineReason,

        @JsonDeserialize(using = EventBooleanDeserializer.class) @Nullable Boolean listingRequested) {
}
