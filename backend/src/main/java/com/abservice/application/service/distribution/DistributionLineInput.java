package com.abservice.application.service.distribution;
import com.abservice.domain.model.vo.distribution.AcquisitionMethod;
import com.abservice.domain.model.vo.distribution.DistributionPrice;
import com.abservice.lib.Result;
import java.util.Optional;
import org.jspecify.annotations.Nullable;

/** Null price and method mean that the respective condition is undecided. */
public record DistributionLineInput(@Nullable DistributionPriceInput price, @Nullable String acquisitionMethod) {
    Result<Values> parsed() {
        return Result.zip(
                Optional.ofNullable(price)
                        .map(
                                value -> value.parsed()
                                        .map(Optional::of))
                        .orElseGet(() -> Result.success(Optional.empty())),
                Optional.ofNullable(acquisitionMethod)
                        .map(
                                value -> AcquisitionMethod.fromInput(value)
                                        .map(Optional::of))
                        .orElseGet(() -> Result.success(Optional.empty())),
                Values::new);
    }
    record Values(Optional<DistributionPrice> price, Optional<AcquisitionMethod> acquisitionMethod) {
    }
}
