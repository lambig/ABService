package com.abservice.presentation.rest.distribution.request;
import org.jspecify.annotations.Nullable;
import org.eclipse.microprofile.openapi.annotations.media.Schema;
import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
/** Unvalidated REST input. */
public record ChangeDistributionContextRequest(
        @JsonDeserialize(using = DistributionIntegerDeserializer.class) @Nullable Integer expectedRevision,
        @Nullable String name,
        @Nullable String channel, @Nullable String distributor, @Nullable String region,
        @Schema(nullable = true) @Nullable String startsOn,
        @Schema(nullable = true) @Nullable String endsOn) {
}
