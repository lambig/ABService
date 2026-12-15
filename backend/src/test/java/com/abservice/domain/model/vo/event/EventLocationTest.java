package com.abservice.domain.model.vo.event;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.abservice.lib.Result;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;

class EventLocationTest {
    @DisplayName("国内外の開催地を3項目で保持する")
    @Test
    void preservesCountryAndRegionEvenWhenPresentationOmitsTheCountry() {
        final var domestic = EventLocation.fromInput(
                "JP",
                "北海道",
                "釧路市").resolve();
        assertThat(domestic.country()).isEqualTo("JP");
        assertThat(
                domestic.equivalentTo(
                        new EventLocation(
                                "JP",
                                "北海道",
                                "釧路市")))
                .isTrue();
        final var overseas = EventLocation.fromInput(
                "IE",
                "County Clare",
                "Ennis").resolve();
        assertThat(overseas.region()).isEqualTo("County Clare");
        assertThat(overseas.locality()).isEqualTo("Ennis");
        assertThat(
                overseas.equivalentTo(
                        new EventLocation(
                                "IE",
                                "County Clare",
                                "Kilrush")))
                .isFalse();
    }

    @DisplayName("未割当または書式の異なる国コードを拒む")
    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"jp", "ZZ", "JPN", "JP ", "00"})
    void requiresAssignedCountryCode(String country) {
        assertThat(
                EventLocation.fromInput(
                        country,
                        "北海道",
                        "釧路市"))
                .isInstanceOf(Result.Failure.class);
    }

    @DisplayName("地域と市郡に空白だけの入力を認めない")
    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {" ", "\t", "\u00a0\u3000", "\u200b"})
    void rejectsMissingPlaces(String place) {
        assertThat(
                EventLocation.fromInput(
                        "JP",
                        place,
                        "釧路市"))
                .isInstanceOf(Result.Failure.class);
        assertThat(
                EventLocation.fromInput(
                        "JP",
                        "北海道",
                        place))
                .isInstanceOf(Result.Failure.class);
        assertThatThrownBy(
                () -> new EventLocation(
                        "JP",
                        "北海道",
                        place))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @DisplayName("地域と市郡を個別に255文字まで許す")
    @Test
    void limitsEachPlaceSeparately() {
        final String max = "地".repeat(255);
        assertThat(
                EventLocation.fromInput(
                        "JP",
                        max,
                        max).resolve().region())
                .isEqualTo(max);
        assertThat(
                EventLocation.fromInput(
                        "JP",
                        max + "域",
                        max))
                .isInstanceOf(Result.Failure.class);
        assertThat(
                EventLocation.fromInput(
                        "JP",
                        max,
                        max + "市"))
                .isInstanceOf(Result.Failure.class);
    }
}
