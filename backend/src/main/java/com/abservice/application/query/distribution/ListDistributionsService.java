package com.abservice.application.query.distribution;
import com.abservice.application.query.QueryService;
import com.abservice.application.query.PageCounts;
import com.abservice.infrastructure.persistence.datasource.DistributionOccasionDataSource;
import com.abservice.infrastructure.persistence.datasource.DistributionSummaryProjection;
import io.quarkus.hibernate.reactive.panache.common.WithSession;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;
import lombok.AllArgsConstructor;
import java.util.List;
import java.util.function.Function;
import com.abservice.application.exception.Failure;
import com.abservice.application.exception.FailureContract;
import com.abservice.domain.exception.ValidationException;
import com.abservice.domain.model.policy.Policy;
import com.abservice.lib.ErrorResult;
/** Lists occasions in stable descending identity order. */
@ApplicationScoped
@AllArgsConstructor
@FailureContract(Failure.VALIDATION)
public class ListDistributionsService implements QueryService<ListDistributionsQuery, ListDistributionsResult> {
    private final DistributionOccasionDataSource dataSource;
    @Override
    @WithSession
    public Uni<ListDistributionsResult> query(ListDistributionsQuery query) {
        final int page = Math.max(0, query.page());
        final int size = query.size() < 1
                ? 20
                : Math.min(100, query.size());
        return dataSource.summaries(checkedPage(page, size), size)
                .flatMap(
                        items -> dataSource.count()
                                .map(
                                        count -> result(
                                                items,
                                                page,
                                                size,
                                                count)));
    }
    private static int checkedPage(int page, int size) {
        return Policy.<Integer>of(
                value -> (long) value * size <= Integer.MAX_VALUE,
                new ErrorResult(
                        "page", "Page offset is too large", "DISTRIBUTION_PAGE_INVALID"))
                .verify(page, Function.identity())
                .resolve(ValidationException::new);
    }
    private static ListDistributionsResult result(List<DistributionSummaryProjection> items, int page, int size,
            long count) {
        return new ListDistributionsResult(items.stream()
                .map(ListDistributionsService::item)
                .toList(),
                page, size, count, PageCounts.totalPages(count, size));
    }
    private static ListDistributionsResult.Item item(DistributionSummaryProjection item) {
        return new ListDistributionsResult.Item(item.id(), item.revision(), item.name(), item.channel(),
                item.distributor(),
                item.region(), item.startsOn(), item.endsOn(), item.status(), item.lineCount());
    }
}
