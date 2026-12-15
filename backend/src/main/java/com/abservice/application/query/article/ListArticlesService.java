package com.abservice.application.query.article;

import com.abservice.application.query.Audience;
import com.abservice.infrastructure.persistence.datasource.ArticleTagProjection;
import com.abservice.infrastructure.persistence.datasource.ArticleEventProjection;
import com.abservice.application.exception.Failure;
import com.abservice.application.exception.FailureContract;
import com.abservice.application.query.QueryService;
import com.abservice.application.query.AudienceVisibility;
import com.abservice.application.query.PageCounts;
import com.abservice.infrastructure.persistence.datasource.ArticleDataSource;
import com.abservice.infrastructure.persistence.entity.ArticleTableRecord;
import io.quarkus.hibernate.reactive.panache.common.WithSession;
import io.smallrye.mutiny.Uni;
import io.smallrye.mutiny.tuples.Tuple3;
import jakarta.enterprise.context.ApplicationScoped;
import java.util.List;
import lombok.AllArgsConstructor;

/**
 * 記事一覧照会サービス（ページネーション付き）
 *
 * <p>
 * CQRS の Read 側ユースケース。ドメイン・Repository を経由せず、{@link ArticleDataSource} が返す
 * {@code PanacheQuery} の一覧取得完了後に件数を取得する。同一Sessionの並列利用を避け、
 * COUNTは1回だけ発行し、総ページ数は取得済み件数から算出する。対象範囲はクエリの {@code audience}
 * が決め、公開向け（{@code PUBLIC}）では非公開（下書き）記事を一覧に含めず、管理向け（{@code ADMIN}） では下書きも含めます。
 * </p>
 *
 * <p>
 * 参照先アルバムでの絞り込みと公開状態での絞り込みは、指定されたときだけ条件に加わります。これらを使うのは管理画面
 * （カスケードの影響範囲の事前確認）であり、公開向けのエンドポイントは値を渡しません。削除は参照記事すべてを、非公開化は
 * そのうち公開中のものだけを対象にするため、後者は公開状態の絞り込みと組み合わせて引きます。
 * </p>
 */
@ApplicationScoped
@AllArgsConstructor
@FailureContract(Failure.VALIDATION)
public class ListArticlesService implements QueryService<ListArticlesQuery, ListArticlesResult> {

    private final ArticleDataSource dataSource;

    @WithSession
    @Override
    public Uni<ListArticlesResult> query(ListArticlesQuery query) {
        final var validated = query.asValidated();
        return validated.audience() == Audience.PUBLIC
                ? dataSource.inPublicSnapshot(() -> list(validated))
                : list(validated);
    }

    private Uni<ListArticlesResult> list(ListArticlesQuery.ValidatedQuery validated) {
        final var page = validated.page();
        final var size = validated.size();
        final var panacheQuery = dataSource.pagedQuery(
                page,
                size,
                AudienceVisibility.of(validated.audience()),
                validated.sort(),
                validated.albumId(),
                validated.publicFlag(),
                validated.filters());
        final boolean includeTags = validated.audience() == Audience.PUBLIC;
        return panacheQuery.list()
                .flatMap(
                        items -> panacheQuery.count()
                                .map(
                                        count -> Tuple3.of(
                                                items,
                                                count,
                                                PageCounts.totalPages(count, size))))
                .flatMap(
                        tuple -> dataSource.eventDays(tuple.getItem1())
                                .flatMap(
                                        rows -> tags(tuple.getItem1(), includeTags)
                                                .map(
                                                        links -> withDays(
                                                                tuple,
                                                                page,
                                                                size,
                                                                rows,
                                                                links))));
    }

    private Uni<List<ArticleTagProjection>> tags(List<ArticleTableRecord> articles, boolean includeTags) {
        return includeTags
                ? dataSource.fetchPageTags(articles)
                : Uni.createFrom().item(List.of());
    }

    static ListArticlesResult toResult(
            Tuple3<List<ArticleTableRecord>, Long, Integer> tuple,
            int page,
            int size) {
        return withDays(
                tuple,
                page,
                size,
                List.of(),
                List.of());
    }

    private static ListArticlesResult withDays(
            Tuple3<List<ArticleTableRecord>, Long, Integer> tuple,
            int page,
            int size,
            List<ArticleEventProjection> rows, List<ArticleTagProjection> links) {
        return new ListArticlesResult(
                tuple.getItem1().stream().map(
                        item -> ArticleViewMapper.summary(
                                item,
                                rows,
                                links))
                        .toList(),
                page,
                size,
                tuple.getItem2(),
                tuple.getItem3());
    }

}
