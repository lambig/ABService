package com.abservice.domain.model.vo.distribution;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.abservice.domain.model.policy.Policy;
import com.abservice.domain.model.vo.time.BusinessDate;
import com.abservice.lib.ErrorResult;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

class DistributionPeriodTest {
    private static final BusinessDate FIRST = BusinessDate.of(
            2026,
            3,
            30);
    private static final BusinessDate LAST = BusinessDate.of(
            2026,
            4,
            5);

    private static void assertRoundTrip(DistributionPeriod period) {
        assertThat(
                DistributionPeriod.fromInput(period.startsOn(), period.endsOn())
                        .resolve(Policy::illegalArgument))
                .isEqualTo(period);
    }

    @Test
    @DisplayName("未指定の端点と同日を含む期間を事実の推定なしで保持する")
    void preservesOptionalEndpointsAndInclusiveSameDay() {
        final var periods = List.of(
                DistributionPeriod.unspecified(),
                new DistributionPeriod(FIRST, null),
                new DistributionPeriod(null, LAST),
                new DistributionPeriod(FIRST, FIRST),
                new DistributionPeriod(FIRST, LAST));
        periods.forEach(DistributionPeriodTest::assertRoundTrip);
        assertThat(periods.getFirst().startsOn()).isNull();
        assertThat(periods.getFirst().endsOn()).isNull();
        assertThat(new DistributionPeriod(FIRST, LAST).equivalentTo(new DistributionPeriod(FIRST, LAST))).isTrue();
        assertThat(new DistributionPeriod(FIRST, LAST).equivalentTo(new DistributionPeriod(FIRST, null))).isFalse();
    }

    @Test
    @DisplayName("逆転した期間は入力検証と直接生成の両方で拒否する")
    void rejectsReversedRange() {
        assertThat(DistributionPeriod.fromInput(LAST, FIRST).errors())
                .extracting(ErrorResult::code)
                .containsExactly("DISTRIBUTION_PERIOD_REVERSED");
        assertThatThrownBy(() -> new DistributionPeriod(LAST, FIRST)).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("不正な日付値と期間そのものの欠落を未指定として扱わない")
    void rejectsMalformedDatesAndMissingPeriodValue() {
        assertThat(DistributionPeriod.fromInput(new BusinessDate(null), LAST).errors())
                .extracting(ErrorResult::code)
                .containsExactly("DISTRIBUTION_START_DATE_INVALID");
        assertThat(DistributionPeriod.fromInput(FIRST, new BusinessDate(null)).errors())
                .extracting(ErrorResult::code)
                .containsExactly("DISTRIBUTION_END_DATE_INVALID");
        assertThatThrownBy(() -> new DistributionPeriod(new BusinessDate(null), LAST))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(
                DistributionContext.fromInput(
                        "Sample",
                        "Online",
                        "",
                        "",
                        null).errors())
                .extracting(ErrorResult::code)
                .containsExactly("DISTRIBUTION_PERIOD_REQUIRED");
        assertThatThrownBy(
                () -> new DistributionContext(
                        "Sample",
                        "Online",
                        "",
                        "",
                        null))
                .isInstanceOf(IllegalArgumentException.class);
    }
}
