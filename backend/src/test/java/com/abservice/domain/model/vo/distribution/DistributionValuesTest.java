package com.abservice.domain.model.vo.distribution;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.abservice.domain.model.policy.Policy;
import com.abservice.lib.ErrorResult;
import java.util.Currency;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

class DistributionValuesTest {
    @Test
    @DisplayName("最小単位のない通貨は入力と直接生成の両方で拒否する")
    void currencyMustDefineMonetaryMinorUnits() {
        assertThat(
                DistributionPrice.fromInput(100, "XXX")
                        .errors())
                .extracting(ErrorResult::code)
                .containsExactly("DISTRIBUTION_CURRENCY_UNIT_UNDEFINED");
        assertThat(
                DistributionPrice.fromInput(100, "XAU")
                        .errors())
                .extracting(ErrorResult::code)
                .containsExactly("DISTRIBUTION_CURRENCY_UNIT_UNDEFINED");
        assertThatThrownBy(() -> new DistributionPrice(100, Currency.getInstance("XXX")))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new DistributionPrice(100, Currency.getInstance("XAU")))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(
                DistributionPrice.fromInput(1250, "KWD")
                        .resolve(Policy::illegalArgument)
                        .amount())
                .isEqualTo(1250);
    }

    @Test
    @DisplayName("頒価は無料と未定と負額と通貨を区別する")
    void priceDistinguishesFreeMissingNegativeAndCurrency() {
        final var free = DistributionPrice.fromInput(0, "JPY")
                .resolve(Policy::illegalArgument);
        final var usd = DistributionPrice.fromInput(125, "USD")
                .resolve(Policy::illegalArgument);

        assertThat(free.amount())
                .isZero();
        assertThat(free.currency())
                .isEqualTo(Currency.getInstance("JPY"));
        assertThat(usd.amount())
                .isEqualTo(125);
        assertThat(usd.currency())
                .isEqualTo(Currency.getInstance("USD"));
        assertThat(
                DistributionPrice.fromInput(null, "JPY")
                        .errors())
                .isNotEmpty();
        assertThat(
                DistributionPrice.fromInput(-1, "JPY")
                        .errors())
                .isNotEmpty();
        assertThat(
                DistributionPrice.fromInput(100, null)
                        .errors())
                .isNotEmpty();
        assertThat(
                DistributionPrice.fromInput(100, "invalid")
                        .errors())
                .isNotEmpty();
        assertThatThrownBy(() -> new DistributionPrice(-1, Currency.getInstance("JPY")))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new DistributionPrice(0, null))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(free.equivalentTo(new DistributionPrice(0, Currency.getInstance("JPY"))))
                .isTrue();
        assertThat(free.equivalentTo(new DistributionPrice(0, Currency.getInstance("USD"))))
                .isFalse();
    }

    @Test
    @DisplayName("共通条件の必須項目と文字数を検証する")
    void contextRequiresNameAndChannelButAllowsUnspecifiedDistributorAndRegion() {
        final var context = DistributionContext.fromInput(
                "通販",
                "Web",
                "",
                "")
                .resolve(Policy::illegalArgument);

        assertThat(context.distributor())
                .isEmpty();
        assertThat(context.region())
                .isEmpty();
        assertThat(
                DistributionContext.fromInput(
                        null,
                        "Web",
                        "",
                        "")
                        .errors())
                .isNotEmpty();
        assertThat(
                DistributionContext.fromInput(
                        "通販",
                        " ",
                        "",
                        "")
                        .errors())
                .isNotEmpty();
        assertThat(
                DistributionContext.fromInput(
                        "通販",
                        "Web",
                        null,
                        "")
                        .errors())
                .isNotEmpty();
        assertThat(
                DistributionContext.fromInput(
                        "通販",
                        "Web",
                        "",
                        null)
                        .errors())
                .isNotEmpty();
        assertThat(
                DistributionContext.fromInput(
                        "n".repeat(256),
                        "Web",
                        "",
                        "")
                        .errors())
                .isNotEmpty();
        assertThat(
                DistributionContext.fromInput(
                        "通販",
                        "c".repeat(256),
                        "",
                        "")
                        .errors())
                .isNotEmpty();
        assertThat(
                DistributionContext.fromInput(
                        "通販",
                        "Web",
                        "d".repeat(256),
                        "")
                        .errors())
                .isNotEmpty();
        assertThat(
                DistributionContext.fromInput(
                        "通販",
                        "Web",
                        "",
                        "r".repeat(256))
                        .errors())
                .isNotEmpty();
        assertThatThrownBy(
                () -> new DistributionContext(
                        "",
                        "Web",
                        "",
                        ""))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(
                context.equivalentTo(
                        new DistributionContext(
                                "通販",
                                "Web",
                                "",
                                "")))
                .isTrue();
        assertThat(
                context.equivalentTo(
                        new DistributionContext(
                                "通販",
                                "Web",
                                "",
                                "国内")))
                .isFalse();
    }

    @Test
    @DisplayName("入手方法の空欄と過長入力を拒否する")
    void acquisitionMethodCannotSilentlyBecomeBlankOrTooLong() {
        final var method = AcquisitionMethod.fromInput("会場で受け取り")
                .resolve(Policy::illegalArgument);

        assertThat(method.value())
                .isEqualTo("会場で受け取り");
        assertThat(
                AcquisitionMethod.fromInput(null)
                        .errors())
                .isNotEmpty();
        assertThat(
                AcquisitionMethod.fromInput(" ")
                        .errors())
                .isNotEmpty();
        assertThat(
                AcquisitionMethod.fromInput("a".repeat(501))
                        .errors())
                .isNotEmpty();
        assertThatThrownBy(() -> new AcquisitionMethod(""))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(method.equivalentTo(new AcquisitionMethod("会場で受け取り")))
                .isTrue();
        assertThat(method.equivalentTo(new AcquisitionMethod("通販")))
                .isFalse();
    }

    @Test
    @DisplayName("草案と確定と取消を区別する")
    void statusesAreDistinctFacts() {
        assertThat(
                new DistributionStatus.Draft()
                        .equivalentTo(new DistributionStatus.Draft()))
                .isTrue();
        assertThat(
                new DistributionStatus.Draft()
                        .equivalentTo(new DistributionStatus.Confirmed()))
                .isFalse();
        assertThat(
                new DistributionStatus.Confirmed()
                        .equivalentTo(new DistributionStatus.Cancelled()))
                .isFalse();
    }
}
