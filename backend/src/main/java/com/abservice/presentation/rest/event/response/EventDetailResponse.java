package com.abservice.presentation.rest.event.response;
import java.util.List;
import org.jspecify.annotations.Nullable;
/** Admin occurrence output with its editing revision. */
public record EventDetailResponse(String id,
        int revision,
        String name,
        @Nullable String country,
        @Nullable String region,
        @Nullable String locality,
        @Nullable String timeZone,
        List<EventDayResponse> days) {
}
