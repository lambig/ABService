package com.abservice.application.service.distribution;
import com.abservice.domain.model.aggregate.distribution.DistributionOccasion;
import com.abservice.domain.repository.distribution.DistributionOccasionRepository.Revision;
import com.abservice.lib.ErrorResult;
import com.abservice.lib.Result;
import java.util.Optional;
import com.abservice.domain.model.policy.Policy;
import org.jspecify.annotations.Nullable;
/**
 * Identity and revision are checked before the requested content or state
 * transition.
 */
public record DistributionEditTarget(@Nullable String id, @Nullable Integer expectedRevision) {
    Result<Values> parsed() {
        return Result.zip(
                DistributionOccasion.Id.fromInput(id),
                revision(expectedRevision),
                Values::new);
    }
    private static Result<Revision> revision(@Nullable Integer value) {
        return Optional.ofNullable(value)
                .map(DistributionEditTarget::nonNegativeRevision)
                .orElseGet(
                        () -> Result.failure(
                                new ErrorResult(
                                        "expectedRevision", "Revision is required",
                                        "DISTRIBUTION_EXPECTED_REVISION_REQUIRED")));
    }
    private static Result<Revision> nonNegativeRevision(int value) {
        return Policy.<Integer>of(
                revision -> revision >= 0,
                new ErrorResult(
                        "expectedRevision", "Revision cannot be negative", "DISTRIBUTION_EXPECTED_REVISION_INVALID"))
                .verify(value, Revision::new);
    }
    record Values(DistributionOccasion.Id id, Revision revision) {
    }
}
