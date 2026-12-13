package com.abservice.presentation.rest.distribution.request;
import org.jspecify.annotations.Nullable;
import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
/** Unvalidated REST input. */
public record DistributionRevisionRequest(
        @JsonDeserialize(using = DistributionIntegerDeserializer.class) @Nullable Integer expectedRevision) {
}
