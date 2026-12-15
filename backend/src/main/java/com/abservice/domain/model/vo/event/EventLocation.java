package com.abservice.domain.model.vo.event;

import com.abservice.domain.model.policy.Policy;
import com.abservice.domain.model.vo.ValueObject;
import com.abservice.lib.ErrorResult;
import com.abservice.lib.Result;
import java.util.Locale;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.function.Function;
import org.jspecify.annotations.Nullable;

/**
 * 参加予定に掲載する開催地。会場内の配置とは独立して扱う。
 *
 * @param country
 *            ISO 3166-1 の2文字国コード
 * @param region
 *            都道府県・州など
 * @param locality
 *            市・郡など
 */
public record EventLocation(String country, String region, String locality) implements ValueObject<EventLocation> {
    /** 国コードの許容値。 */
    private static final Set<String> COUNTRIES = Locale.getISOCountries(Locale.IsoCountryCode.PART1_ALPHA2);
    /** 空白、制御、書式文字以外の文字。 */
    private static final Pattern CONTENT = Pattern.compile("[^\\p{javaWhitespace}\\p{Z}\\p{Cc}\\p{Cf}]");
    /** 地域名と市郡名それぞれの最大長。 */
    private static final int MAX_LENGTH = 255;

    public EventLocation {
        Result.zip(
                countryCode(country),
                place("region", region),
                place("locality", locality),
                (_, _, _) -> true)
                .resolve(Policy::illegalArgument);
    }

    /**
     * 登録・訂正時に国、地域、市郡をまとめて検証する。
     *
     * @param country
     *            国コード
     * @param region
     *            地域名
     * @param locality
     *            市郡名
     * @return 開催地または入力エラー
     */
    public static Result<EventLocation> fromInput(
            @Nullable String country,
            @Nullable String region,
            @Nullable String locality) {
        return Result.zip(
                countryCode(country),
                place("region", region),
                place("locality", locality),
                EventLocation::new);
    }

    private static Result<String> countryCode(@Nullable String code) {
        return Policy.<String>of(
                value -> Optional.ofNullable(value)
                        .filter(COUNTRIES::contains)
                        .isPresent(),
                new ErrorResult(
                        "country",
                        "Expected an ISO 3166-1 alpha-2 code",
                        "EVENT_COUNTRY_INVALID"))
                .verify(code, Function.identity());
    }

    private static Result<String> place(String field, @Nullable String input) {
        return Policy.<String>all(
                Policy.of(
                        value -> CONTENT.matcher(Objects.requireNonNullElse(value, "")).find(),
                        new ErrorResult(
                                field,
                                "Place name is required",
                                "EVENT_PLACE_REQUIRED")),
                Policy.of(
                        value -> Objects.requireNonNullElse(value, "")
                                .indexOf('\0') < 0,
                        new ErrorResult(
                                field,
                                "Place name cannot contain a null character",
                                "EVENT_PLACE_INVALID")),
                Policy.of(
                        value -> Objects.requireNonNullElse(value, "").length() <= MAX_LENGTH,
                        new ErrorResult(
                                field,
                                "Place name must be 255 characters or less",
                                "EVENT_PLACE_TOO_LONG")))
                .verify(input, Function.identity());
    }

    @Override
    public boolean equivalentTo(EventLocation other) {
        return equals(other);
    }
}
