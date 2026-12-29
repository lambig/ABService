package com.abservice.application.query.article;

import com.abservice.infrastructure.persistence.datasource.ArticleMenuProjection;
import com.abservice.application.query.article.model.ArticleMenuView;
import java.util.List;
import com.abservice.infrastructure.persistence.datasource.Visibility;
import com.abservice.application.query.AudienceVisibility;
import com.abservice.application.query.QueryService;
import com.abservice.infrastructure.persistence.datasource.ArticleDataSource;
import com.abservice.infrastructure.persistence.entity.ArticleTableRecord;
import io.quarkus.hibernate.reactive.panache.common.WithSession;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;
import java.util.Optional;
import java.util.function.Function;
import com.abservice.application.query.article.model.ArticleView;
import lombok.AllArgsConstructor;
import org.jspecify.annotations.Nullable;

/**
 * 記事詳細照会サービス
 *
 * <p>
 * CQRS の Read 側ユースケース。ドメイン・Repository を経由せず、{@link ArticleDataSource} で直接読み取り、
 * {@link GetArticleResult} を返します。未存在は例外ではなく {@link GetArticleResult.NotFound}
 * として返します。対象範囲はクエリの {@code audience} が決め、公開向け（{@code PUBLIC}）では非公開（下書き）
 * 記事を未存在として扱い、管理向け（{@code ADMIN}）では下書きも返します。
 * </p>
 */
@ApplicationScoped
@AllArgsConstructor
public class GetArticleService implements QueryService<GetArticleQuery, GetArticleResult> {

    private final ArticleDataSource dataSource;

    @WithSession
    @Override
    public Uni<GetArticleResult> query(GetArticleQuery query) {
        return dataSource.inPublicSnapshot(() -> detail(query));
    }

    private Uni<GetArticleResult> detail(GetArticleQuery query) {
        final var visibility = AudienceVisibility.of(query.audience());
        return dataSource.findByDomainId(query.articleId(), visibility)
                .onItem().ifNotNull().transformToUni(
                        entity -> dataSource.eventDays(List.of(entity))
                                .chain(
                                        rows -> dataSource.menu(entity, visibility)
                                                .<GetArticleResult>map(
                                                        menu -> new GetArticleResult.Found(
                                                                ArticleViewMapper.withMenu(
                                                                        entity,
                                                                        rows,
                                                                        true,
                                                                        visibility == Visibility.ALL,
                                                                        menuViews(menu))))))
                .onItem().ifNull().continueWith(GetArticleResult.NotFound::new);
    }

    private static List<ArticleMenuView> menuViews(List<ArticleMenuProjection> menu) {
        return menu.stream()
                .map(
                        item -> new ArticleMenuView(
                                item.albumId(),
                                item.title(),
                                item.published()))
                .toList();
    }

    static GetArticleResult toResult(@Nullable ArticleTableRecord entity) {
        return result(entity, ArticleViewMapper::toDetailView);
    }

    private static GetArticleResult result(
            @Nullable ArticleTableRecord entity, Function<ArticleTableRecord, ArticleView> mapper) {
        return Optional.ofNullable(entity)
                .map(mapper)
                .<GetArticleResult>map(GetArticleResult.Found::new)
                .orElseGet(GetArticleResult.NotFound::new);
    }
}
