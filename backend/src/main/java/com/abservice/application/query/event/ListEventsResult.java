package com.abservice.application.query.event;
import com.abservice.application.query.QueryService;
import java.util.List;
/** Stable page of occasion summaries. */
public record ListEventsResult(List<Item> items,
        int page,
        int size,
        long totalElements,
        int totalPages)
        implements
            QueryService.Result {
    public record Item(String id,
            int revision,
            String name,
            int dayCount) {
    }
}
