package com.abservice.application.service.distribution;
import com.abservice.domain.model.vo.distribution.DistributionContext;
import com.abservice.domain.model.vo.distribution.DistributionPeriod;
import com.abservice.domain.model.vo.time.BusinessDate;
import com.abservice.lib.ErrorResult;
import com.abservice.lib.Result;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.Optional;
import org.jspecify.annotations.Nullable;
/** Unparsed common conditions; dates remain unspecified unless supplied. */
public record DistributionContextInput(@Nullable String name, @Nullable String channel,
        @Nullable String distributor, @Nullable String region,
        @Nullable String startsOn, @Nullable String endsOn) {
    Result<DistributionContext> parsed() {
        return Result.zip(
                date(startsOn, "startsOn"),
                date(endsOn, "endsOn"),
                (start, end) -> DistributionPeriod.fromInput(start.orElse(null), end.orElse(null)))
                .flatMap(value -> value)
                .flatMap(
                        period -> DistributionContext.fromInput(
                                name,
                                channel,
                                distributor,
                                region,
                                period));
    }
    private static Result<Optional<BusinessDate>> date(@Nullable String value, String field) {
        return Optional.ofNullable(value)
                .map(
                        text -> parseDate(text, field)
                                .map(Optional::of))
                .orElseGet(() -> Result.success(Optional.empty()));
    }
    private static Result<BusinessDate> parseDate(String value, String field) {
        try {
            return Result.success(BusinessDate.of(LocalDate.parse(value)));
        } catch (DateTimeParseException exception) {
            return Result.failure(
                    new ErrorResult(
                            field, "Date must use yyyy-MM-dd", "DISTRIBUTION_DATE_INVALID"));
        }
    }
}
