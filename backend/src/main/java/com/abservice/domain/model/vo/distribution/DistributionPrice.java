package com.abservice.domain.model.vo.distribution;

import com.abservice.domain.model.policy.Policy;
import com.abservice.domain.model.vo.ValueObject;
import com.abservice.lib.ErrorResult;
import com.abservice.lib.Result;
import java.util.Currency;
import java.util.Objects;
import java.util.Optional;
import java.util.function.Function;
import org.jspecify.annotations.Nullable;

/**
 * 特定の頒布機会における作品の頒価。作品の基準額から独立する。
 *
 * @param amount
 *            通貨の最小単位による非負の額。0は無料
 * @param currency
 *            通貨
 */
public record DistributionPrice(int amount, Currency currency) implements ValueObject<DistributionPrice> {

    /** 頒価と通貨を検証する。 */
    public DistributionPrice {
        Policy.<Integer>of(
                value -> value >= 0,
                new ErrorResult(
                        "amount",
                        "Distribution price cannot be negative",
                        "DISTRIBUTION_PRICE_NEGATIVE"))
                .verify(amount, Function.identity())
                .resolve(Policy::illegalArgument);
        Policy.<Currency>of(
                Objects::nonNull,
                new ErrorResult(
                        "currency",
                        "Currency is required",
                        "DISTRIBUTION_CURRENCY_REQUIRED"))
                .verify(currency, Function.identity())
                .resolve(Policy::illegalArgument);
    }

    /**
     * 外部入力から頒価を生成する。
     *
     * @param amount
     *            通貨の最小単位による額
     * @param currencyCode
     *            ISO 4217通貨コード
     * @return 検証結果
     */
    public static Result<DistributionPrice> fromInput(@Nullable Integer amount, @Nullable String currencyCode) {
        return Policy.<Integer>all(
                Policy.of(
                        Objects::nonNull,
                        new ErrorResult(
                                "amount",
                                "Distribution price is required",
                                "DISTRIBUTION_PRICE_REQUIRED")),
                Policy.of(
                        value -> Optional.ofNullable(value)
                                .map(number -> number >= 0)
                                .orElse(true),
                        new ErrorResult(
                                "amount",
                                "Distribution price cannot be negative",
                                "DISTRIBUTION_PRICE_NEGATIVE")))
                .verify(amount, Function.identity())
                .flatMap(
                        value -> Policy.<String>of(
                                code -> Currency.getAvailableCurrencies()
                                        .stream()
                                        .map(Currency::getCurrencyCode)
                                        .anyMatch(candidate -> candidate.equals(code)),
                                new ErrorResult(
                                        "currency",
                                        "Currency must be an ISO 4217 code",
                                        "DISTRIBUTION_CURRENCY_INVALID"))
                                .verify(currencyCode, Currency::getInstance)
                                .map(currency -> new DistributionPrice(value, currency)));
    }

    @Override
    public boolean equivalentTo(DistributionPrice other) {
        return equals(other);
    }
}
