package com.abservice.presentation.rest.distribution;
import com.abservice.application.query.distribution.DistributionDetailView;
import com.abservice.application.query.distribution.ListDistributionsResult;
import com.abservice.presentation.rest.distribution.response.DistributionDetailResponse;
import com.abservice.presentation.rest.distribution.response.DistributionLineResponse;
import com.abservice.presentation.rest.distribution.response.DistributionListResponse;
import com.abservice.presentation.rest.distribution.response.DistributionSummaryResponse;
import com.abservice.presentation.rest.distribution.response.DistributionPriceResponse;
import java.util.Optional;
import com.abservice.presentation.rest.distribution.response.DistributionStatusResponse;
/** Maps the read model to the REST output contract. */
final class DistributionResponses {
    private DistributionResponses() {
    }
    static DistributionDetailResponse detail(DistributionDetailView value) {
        return new DistributionDetailResponse(value.id(), value.revision(), value.name(), value.channel(),
                value.distributor(),
                value.region(), value.startsOn(), value.endsOn(), DistributionStatusResponse.valueOf(value.status()),
                value.eventId(), value.eventName(),
                value.lines()
                        .stream()
                        .map(DistributionResponses::line)
                        .toList());
    }
    private static DistributionLineResponse line(DistributionDetailView.Line value) {
        return new DistributionLineResponse(value.id(), value.albumId(), value.albumTitle(), value.albumPublic(),
                Optional.ofNullable(value.price())
                        .map(price -> new DistributionPriceResponse(price.amount(), price.currencyCode()))
                        .orElse(null),
                value.acquisitionMethod(), value.albumReferenceLostAt());
    }
    static DistributionListResponse list(ListDistributionsResult value) {
        return new DistributionListResponse(
                value.items()
                        .stream()
                        .map(
                                item -> new DistributionSummaryResponse(item.id(),
                                        item.revision(), item.name(), item.channel(), item.distributor(), item.region(),
                                        item.startsOn(), item.endsOn(),
                                        DistributionStatusResponse.valueOf(item.status()), item.lineCount()))
                        .toList(),
                value.page(), value.size(), value.totalElements(), value.totalPages());
    }
}
