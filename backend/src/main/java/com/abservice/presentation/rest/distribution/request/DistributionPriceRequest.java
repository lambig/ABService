package com.abservice.presentation.rest.distribution.request;
import org.jspecify.annotations.Nullable;
import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
/** Unvalidated REST input. */
public record DistributionPriceRequest(
        @JsonDeserialize(using = DistributionIntegerDeserializer.class) @Nullable Integer amount,
        @Nullable String currencyCode) {
}
