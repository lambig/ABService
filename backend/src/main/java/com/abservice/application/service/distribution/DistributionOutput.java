package com.abservice.application.service.distribution;
import com.abservice.application.query.distribution.DistributionDetailView;
import com.abservice.application.service.CommandService;

/** The committed occasion including its next editing revision. */
public record DistributionOutput(DistributionDetailView occasion) implements CommandService.Output {
}
