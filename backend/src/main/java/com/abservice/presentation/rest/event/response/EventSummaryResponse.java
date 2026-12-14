package com.abservice.presentation.rest.event.response;
/** Admin list item. */
public record EventSummaryResponse(String id,
        int revision,
        String name,
        int dayCount) {
}
