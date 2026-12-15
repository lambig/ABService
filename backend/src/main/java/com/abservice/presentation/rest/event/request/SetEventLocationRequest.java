package com.abservice.presentation.rest.event.request;
import org.jspecify.annotations.Nullable;
import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
/** 開催回の世代と開催地。 */
public record SetEventLocationRequest(
        @JsonDeserialize(using = EventIntegerDeserializer.class) @Nullable Integer expectedRevision,
        @Nullable String country,
        @Nullable String region,
        @Nullable String locality,
        @Nullable String timeZone) {
}
