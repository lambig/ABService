package com.abservice.application.service.event;
import com.abservice.domain.model.vo.time.BusinessDate;
import com.abservice.domain.model.policy.Policy;
import com.abservice.lib.ErrorResult;
import com.abservice.lib.Result;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.Optional;
import java.util.function.Function;
import java.util.regex.Pattern;
import org.jspecify.annotations.Nullable;
/** Optional date at the command boundary. */
public record EventDateInput(@Nullable String value) {
    Result<Optional<BusinessDate>> parsed() {
        return Optional.ofNullable(value)
                .map(EventDateInput::parse)
                .orElseGet(() -> Result.success(Optional.empty()));
    }
    private static Result<Optional<BusinessDate>> parse(String value) {
        return Policy.<String>of(
                Pattern.compile("(?!0000)[0-9]{4}-[0-9]{2}-[0-9]{2}").asMatchPredicate(),
                new ErrorResult("date",
                        "Date must use yyyy-MM-dd with a year from 0001 to 9999",
                        "EVENT_DATE_INVALID"))
                .verify(value, Function.identity())
                .flatMap(EventDateInput::calendarDate);
    }
    private static Result<Optional<BusinessDate>> calendarDate(String value) {
        try {
            return Result.success(Optional.of(BusinessDate.of(LocalDate.parse(value))));
        } catch (DateTimeParseException exception) {
            return Result.failure(
                    new ErrorResult("date",
                            "Date must use yyyy-MM-dd",
                            "EVENT_DATE_INVALID"));
        }
    }
}
