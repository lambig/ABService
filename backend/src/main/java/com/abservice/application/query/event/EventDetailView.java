package com.abservice.application.query.event;
import com.abservice.application.query.QueryService;
import java.time.LocalDate;
import java.util.List;
import org.jspecify.annotations.Nullable;
/** Current occurrence state for editing. */
public record EventDetailView(String id,
        int revision,
        String name,
        @Nullable String country,
        @Nullable String region,
        @Nullable String locality,
        @Nullable String timeZone,
        List<Day> days) implements QueryService.Result {
    public record Day(String id,
            @Nullable LocalDate date,
            String status,
            @Nullable String spaceNumber,

            @Nullable String declineReason,
            boolean listingRequested) {
    }
}
