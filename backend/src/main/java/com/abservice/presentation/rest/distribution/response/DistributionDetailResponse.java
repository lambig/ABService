package com.abservice.presentation.rest.distribution.response;
import java.time.LocalDate;
import java.util.List;
import org.jspecify.annotations.Nullable;
/** Admin REST output. */
public record DistributionDetailResponse(String id, int revision, String name, String channel, String distributor,
        String region, @Nullable LocalDate startsOn, @Nullable LocalDate endsOn, DistributionStatusResponse status,
        @Nullable String eventId, @Nullable String eventName,
        List<DistributionLineResponse> lines) {
}
