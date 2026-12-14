package com.abservice.presentation.rest.event.request;
import org.jspecify.annotations.Nullable;
import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import org.eclipse.microprofile.openapi.annotations.media.Schema;
/** A null date represents an undated day. */
public record AddEventDayRequest(
        @JsonDeserialize(using = EventIntegerDeserializer.class) @Nullable Integer expectedRevision,
        @Schema(nullable = true) @Nullable String date) {
}
