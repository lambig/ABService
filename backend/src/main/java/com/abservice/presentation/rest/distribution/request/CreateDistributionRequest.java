package com.abservice.presentation.rest.distribution.request;
import org.jspecify.annotations.Nullable;
import org.eclipse.microprofile.openapi.annotations.media.Schema;
/** Unvalidated REST input. */
public record CreateDistributionRequest(@Nullable String name, @Nullable String channel, @Nullable String distributor,
        @Nullable String region, @Schema(nullable = true) @Nullable String startsOn,
        @Schema(nullable = true) @Nullable String endsOn) {
}
