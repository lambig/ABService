package com.abservice.application.service.event;
import com.abservice.domain.model.aggregate.event.EventOccurrence;
import com.abservice.domain.repository.event.EventOccurrenceRepository.Revision;
import com.abservice.lib.ErrorResult;
import com.abservice.lib.Result;
import java.util.Optional;
import com.abservice.domain.model.policy.Policy;
import org.jspecify.annotations.Nullable;
/**
 * Identity and revision are checked before the requested content or state
 * transition.
 */
public record EventEditTarget(@Nullable String id,
        @Nullable Integer expectedRevision) {
    Result<Values> parsed() {
        return Result.zip(
                EventOccurrence.Id.fromInput(id),

                revision(expectedRevision),

                Values::new);
    }
    private static Result<Revision> revision(@Nullable Integer value) {
        return Optional.ofNullable(value)
                .map(EventEditTarget::nonNegativeRevision)
                .orElseGet(
                        () -> Result.failure(
                                new ErrorResult(
                                        "expectedRevision",
                                        "Revision is required",

                                        "EVENT_EXPECTED_REVISION_REQUIRED")));
    }
    private static Result<Revision> nonNegativeRevision(int value) {
        return Policy.<Integer>of(
                revision -> revision >= 0,

                new ErrorResult(
                        "expectedRevision",
                        "Revision cannot be negative",
                        "EVENT_EXPECTED_REVISION_INVALID"))
                .verify(
                        value,
                        Revision::new);
    }
    record Values(EventOccurrence.Id id,
            Revision revision) {
    }
}
