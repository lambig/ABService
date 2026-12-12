package com.abservice.presentation.rest.distribution.response;
import java.time.LocalDate;
import org.jspecify.annotations.Nullable;
/** Admin REST output. */
public record DistributionSummaryResponse(String id, int revision, String name, String channel, String distributor,
        String region, @Nullable LocalDate startsOn, @Nullable LocalDate endsOn, DistributionStatusResponse status,
        int lineCount) {
}
