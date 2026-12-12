package com.abservice.presentation.rest.distribution.response;
import java.util.List;
/** Admin REST output. */
public record DistributionListResponse(List<DistributionSummaryResponse> items, int page, int size, long totalElements,
        int totalPages) {
}
