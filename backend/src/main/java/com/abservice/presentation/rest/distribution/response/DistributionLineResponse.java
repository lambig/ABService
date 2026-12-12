package com.abservice.presentation.rest.distribution.response;
import java.time.Instant;
import org.jspecify.annotations.Nullable;
/** Admin REST output. */
public record DistributionLineResponse(String id, String albumId, @Nullable String albumTitle,
        @Nullable Boolean albumPublic, @Nullable DistributionPriceResponse price, @Nullable String acquisitionMethod,
        @Nullable Instant albumReferenceLostAt) {
}
