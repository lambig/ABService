package com.abservice.presentation.rest.event.response;
import java.util.List;
/** Admin occurrence output with its editing revision. */
public record EventDetailResponse(String id,
        int revision,
        String name,
        List<EventDayResponse> days) {
}
