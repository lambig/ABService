package com.abservice.presentation.rest.event.response;
import java.util.List;
/** Paginated occurrence summaries. */
public record EventListResponse(List<EventSummaryResponse> items,
        int page,
        int size,
        long totalElements,
        int totalPages) {
}
