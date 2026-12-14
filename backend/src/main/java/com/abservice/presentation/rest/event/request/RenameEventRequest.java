package com.abservice.presentation.rest.event.request;
import org.jspecify.annotations.Nullable;
import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
/** Revision and unvalidated name. */
public record RenameEventRequest(
        @JsonDeserialize(using = EventIntegerDeserializer.class) @Nullable Integer expectedRevision,
        @Nullable String name) {
}
