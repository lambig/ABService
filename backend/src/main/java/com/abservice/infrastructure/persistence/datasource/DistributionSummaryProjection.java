package com.abservice.infrastructure.persistence.datasource;
import java.time.LocalDate;
import org.jspecify.annotations.Nullable;
/**
 * Read-only summary that counts lines without fetching a paginated collection.
 */
public record DistributionSummaryProjection(String id, int revision, String name, String channel, String distributor,
        String region, @Nullable LocalDate startsOn, @Nullable LocalDate endsOn, String status, int lineCount) {
}
