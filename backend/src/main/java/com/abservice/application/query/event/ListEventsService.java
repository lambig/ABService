package com.abservice.application.query.event;
import com.abservice.application.query.QueryService;
import com.abservice.application.query.PageCounts;
import com.abservice.infrastructure.persistence.datasource.EventOccurrenceDataSource;
import com.abservice.infrastructure.persistence.datasource.EventSummaryProjection;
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
public class ListEventsService implements QueryService<ListEventsQuery, ListEventsResult> {
    private final EventOccurrenceDataSource dataSource;
    @Override
    @WithSession
    public Uni<ListEventsResult> query(ListEventsQuery query) {
        final int page = Math.max(
                0,
                query.page());
        final int size = query.size() < 1
                ? 20
                : Math.min(
                        100,
                        query.size());
        return dataSource.summaries(
                checkedPage(
                        page,
                        size),
                size)
                .flatMap(
                        items -> dataSource.count()
                                .map(
                                        count -> result(
                                                items,

                                                page,

                                                size,

                                                count)));
    }
    private static int checkedPage(int page,
            int size) {
        return Policy.<Integer>of(
                value -> (long) value * size <= Integer.MAX_VALUE,

                new ErrorResult(
                        "page",
                        "Page offset is too large",
                        "EVENT_PAGE_INVALID"))
                .verify(
                        page,
                        Function.identity())
                .resolve(ValidationException::new);
    }
    private static ListEventsResult result(List<EventSummaryProjection> items,
            int page,
            int size,

            long count) {
        return new ListEventsResult(items.stream()
                .map(ListEventsService::item)
                .toList(),

                page,
                size,
                count,
                PageCounts.totalPages(
                        count,
                        size));
    }
    private static ListEventsResult.Item item(EventSummaryProjection item) {
        return new ListEventsResult.Item(item.id(),
                item.revision(),
                item.name(),
                item.dayCount());
    }
}
