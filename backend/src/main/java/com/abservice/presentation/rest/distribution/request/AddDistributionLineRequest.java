package com.abservice.presentation.rest.distribution.request;
import org.jspecify.annotations.Nullable;
import org.eclipse.microprofile.openapi.annotations.media.Schema;
import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
/** Unvalidated REST input. */
public record AddDistributionLineRequest(
        @JsonDeserialize(using = DistributionIntegerDeserializer.class) @Nullable Integer expectedRevision,
        @Nullable String albumId,
        @Schema(nullable = true) @Nullable DistributionPriceRequest price,
        @Schema(nullable = true) @Nullable String acquisitionMethod) {
}
