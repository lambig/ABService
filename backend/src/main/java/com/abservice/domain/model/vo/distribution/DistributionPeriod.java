package com.abservice.domain.model.vo.distribution;

import com.abservice.domain.model.policy.Policy;
import com.abservice.domain.model.vo.ValueObject;
import com.abservice.domain.model.vo.time.BusinessDate;
import com.abservice.lib.ErrorResult;
import com.abservice.lib.Result;
import java.util.Optional;
import java.util.function.Function;
import org.jspecify.annotations.Nullable;

/**
 * 頒布条件が対象とする日付範囲。端点の日を含み、未指定の端点から実施の事実を推測しない。
 *
 * @param startsOn
 *            開始日。未指定ならnull
 * @param endsOn
 *            終了日。未指定ならnull
 */
public record DistributionPeriod(@Nullable BusinessDate startsOn, @Nullable BusinessDate endsOn)
        implements
            ValueObject<DistributionPeriod> {
    /** 日付と前後関係を検証する。 */
    public DistributionPeriod {
        datePolicy().verify(new Input(startsOn, endsOn), Function.identity())
                .flatMap(DistributionPeriod::validateOrder)
                .resolve(Policy::illegalArgument);
    }

    /** @return 両端の日付が未指定の期間 */
    public static DistributionPeriod unspecified() {
        return new DistributionPeriod(null, null);
    }

    /**
     * 解釈済みの日付から期間を生成する。
     *
     * @param startsOn
     *            開始日
     * @param endsOn
     *            終了日
     * @return 検証結果
     */
    public static Result<DistributionPeriod> fromInput(
            @Nullable BusinessDate startsOn, @Nullable BusinessDate endsOn) {
        return datePolicy().verify(new Input(startsOn, endsOn), Function.identity())
                .flatMap(DistributionPeriod::validateOrder)
                .map(input -> new DistributionPeriod(input.startsOn(), input.endsOn()));
    }

    private record Input(@Nullable BusinessDate startsOn, @Nullable BusinessDate endsOn) {
        private Optional<Boolean> endsOnOrAfter(BusinessDate start) {
            return Optional.ofNullable(endsOn)
                    .map(end -> start.compareTo(end) <= 0);
        }
    }

    private static Policy<Input> datePolicy() {
        return Policy.<Input>all(
                Policy.of(
                        value -> Optional.ofNullable(value.startsOn())
                                .map(date -> date.value() != null)
                                .orElse(true),
                        new ErrorResult(
                                "startsOn",
                                "Start date is invalid",
                                "DISTRIBUTION_START_DATE_INVALID")),
                Policy.of(
                        value -> Optional.ofNullable(value.endsOn())
                                .map(date -> date.value() != null)
                                .orElse(true),
                        new ErrorResult(
                                "endsOn",
                                "End date is invalid",
                                "DISTRIBUTION_END_DATE_INVALID")));
    }

    private static Result<Input> validateOrder(Input input) {
        return Policy.<Input>of(
                value -> Optional.ofNullable(value.startsOn())
                        .flatMap(value::endsOnOrAfter)
                        .orElse(true),
                new ErrorResult(
                        "endsOn",
                        "End date cannot precede start date",
                        "DISTRIBUTION_PERIOD_REVERSED"))
                .verify(input, Function.identity());
    }

    @Override
    public boolean equivalentTo(DistributionPeriod other) {
        return equals(other);
    }
}
