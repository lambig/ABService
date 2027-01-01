package com.abservice.application.query.tune;

import com.abservice.application.exception.Failure;
import com.abservice.application.exception.FailureContract;
import com.abservice.application.query.QueryService;
import com.abservice.application.query.PageCounts;
import com.abservice.infrastructure.persistence.datasource.TuneDataSource;
import com.abservice.infrastructure.persistence.entity.TuneTableRecord;
import io.quarkus.hibernate.reactive.panache.common.WithSession;
import io.smallrye.mutiny.Uni;
import io.smallrye.mutiny.tuples.Tuple3;
import jakarta.enterprise.context.ApplicationScoped;
import java.util.List;
import lombok.AllArgsConstructor;

/**
 * チューン一覧照会サービス（ページネーション付き）
 *
 * <p>
 * CQRS の Read 側ユースケース。ドメイン・Repository を経由せず、{@link TuneDataSource} が返す
 * {@code PanacheQuery} の一覧取得完了後に件数を取得する。同一Sessionの並列利用を避け、
 * COUNTは1回だけ発行し、総ページ数は取得済み件数から算出する。
 * </p>
 */
@ApplicationScoped
@AllArgsConstructor
@FailureContract(Failure.VALIDATION)
public class ListTunesService implements QueryService<ListTunesQuery, ListTunesResult> {

    private final TuneDataSource dataSource;

    @WithSession
    @Override
    public Uni<ListTunesResult> query(ListTunesQuery query) {
        final var validated = query.asValidated();
        final var page = validated.page();
        final var size = validated.size();
        final var panacheQuery = dataSource.pagedQuery(
                page,
                size,
                validated.sort(),
                query.title(),
                query.audience());
        return panacheQuery.list()
                .flatMap(
                        items -> panacheQuery.count()
                                .map(
                                        count -> Tuple3.of(
                                                items,
                                                count,
                                                PageCounts.totalPages(count, size))))
                .map(
                        tuple -> toResult(
                                tuple,
                                page,
                                size,
                                dataSource.unnamedLabel()));
    }

    static ListTunesResult toResult(
            Tuple3<List<TuneTableRecord>, Long, Integer> tuple,
            int page,
            int size, String unnamedLabel) {
        return new ListTunesResult(
                tuple.getItem1().stream().map(row -> TuneViewMapper.toView(row, unnamedLabel)).toList(),
                page,
                size,
                tuple.getItem2(),
                tuple.getItem3());
    }

}
