package com.abservice.application.query.distribution;
import com.abservice.application.query.QueryService;
import java.time.LocalDate;
import java.util.List;
import org.jspecify.annotations.Nullable;
/** Stable page of occasion summaries. */
public record ListDistributionsResult(List<Item> items, int page, int size, long totalElements, int totalPages)
        implements
            QueryService.Result {
    public record Item(String id, int revision, String name, String channel, String distributor, String region,
            @Nullable LocalDate startsOn, @Nullable LocalDate endsOn, String status, int lineCount) {
    }
}
