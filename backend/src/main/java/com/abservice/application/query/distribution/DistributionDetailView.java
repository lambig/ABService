package com.abservice.application.query.distribution;
import com.abservice.application.query.QueryService;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import org.jspecify.annotations.Nullable;
/** Admin detail projection including retained historical line conditions. */
public record DistributionDetailView(String id, int revision, String name, String channel, String distributor,
        String region, @Nullable LocalDate startsOn, @Nullable LocalDate endsOn, String status,
        @Nullable String eventId, @Nullable String eventName,
        List<Line> lines) implements QueryService.Result {
    public record Line(String id, String albumId, @Nullable String albumTitle, @Nullable Boolean albumPublic,
            @Nullable Price price, @Nullable String acquisitionMethod, @Nullable Instant albumReferenceLostAt) {
    }
    public record Price(int amount, String currencyCode) {
    }
}
