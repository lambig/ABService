package com.abservice.application.service.distribution;
import com.abservice.domain.model.vo.distribution.DistributionPrice;
import com.abservice.lib.Result;
import org.jspecify.annotations.Nullable;

/** A supplied price requires both an amount and a currency. */
public record DistributionPriceInput(@Nullable Integer amount, @Nullable String currencyCode) {
    Result<DistributionPrice> parsed() {
        return DistributionPrice.fromInput(amount, currencyCode);
    }
}
