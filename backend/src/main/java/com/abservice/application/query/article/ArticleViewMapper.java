package com.abservice.application.query.article;

import com.abservice.application.query.article.model.ArticleMenuView;
import com.abservice.infrastructure.persistence.datasource.ArticleEventProjection;
import com.abservice.infrastructure.persistence.datasource.ArticleTagProjection;
import com.abservice.application.query.article.model.ArticleEventView;
import com.abservice.application.query.article.model.ArticleAlbumReferenceView;
import com.abservice.application.query.article.model.ArticleTagView;
import com.abservice.application.query.article.model.ArticleView;
import com.abservice.infrastructure.persistence.entity.ArticleTableRecord;
import com.abservice.infrastructure.persistence.entity.ArticleTagLinkTableRecord;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;

/**
 * 記事エンティティから Read Model（{@link ArticleView}）への変換
 *
 * <p>
 * CQRS の Read 側マッパー。{@code infrastructure.persistence.datasource} が返す
 * {@link ArticleTableRecord} を照会結果 DTO へ平坦化します。ドメインモデルを経由しません。
 * </p>
 *
 * <p>
 * 公開一覧では別途取得したタグを使い、詳細照会だけでエンティティのタグに触れます。
 * </p>
 */
final class ArticleViewMapper {

    private ArticleViewMapper() {
    }

    /**
     * エンティティを一覧用の Read Model へ変換します（タグは空）。
     *
     * @param entity
     *            記事エンティティ
     * @return 記事の Read Model
     */
    static ArticleView toView(ArticleTableRecord entity) {
        return toView(
                entity,
                List.of(),
                List.of());
    }

    /**
     * エンティティを詳細用の Read Model へ変換します（タグを含む）。
     *
     * @param entity
     *            記事エンティティ（タグを JOIN FETCH 済みであること）
     * @return 記事の Read Model
     */
    static ArticleView toDetailView(ArticleTableRecord entity) {
        return toView(
                entity,
                toTagViews(entity),
                List.of());
    }

    static ArticleView toAdminDetailView(ArticleTableRecord entity) {
        return toView(
                entity,
                toTagViews(entity),
                entity.getDistributionIds().stream().sorted().toList());
    }

    private static ArticleView toView(
            ArticleTableRecord entity,
            List<ArticleTagView> tags,
            List<String> distributionIds) {
        return mapped(
                entity,
                tags,
                distributionIds,
                List.of(),
                List.of());
    }

    private static ArticleView mapped(
            ArticleTableRecord entity,
            List<ArticleTagView> tags,
            List<String> distributionIds,
            List<ArticleEventView> eventDays,
            List<ArticleMenuView> menuAlbums) {
        return new ArticleView(
                entity.getDomainId(),
                entity.getVersion(),
                entity.getArticleType(),
                entity.getAlbumReferences().stream()
                        .map(
                                ref -> new ArticleAlbumReferenceView(
                                        ref.getAlbumId(),
                                        ref.getFormerAlbumId(),
                                        ref.getAlbumReferenceLostAt(),
                                        ref.getAlbumReferenceLostReason()))
                        .toList(),
                entity.getTitle(),
                // NULL-MEANS-EMPTY: 本文はnullを持たない。列がNULLの既存行は空として扱う（V36 以降はNULLを持たない）
                Optional.ofNullable(entity.getBody())
                        .orElse(""),
                entity.getBodyFormat(),
                // NULL-MEANS-EMPTY: ショート紹介文はnullを持たない。列がNULLの既存行は空として扱う（V42 以降はNULLを持たない）
                Optional.ofNullable(entity.getIntroShort())
                        .orElse(""),
                entity.getPublishedAt(),
                entity.getUpdatedAtBusiness(),
                Optional.ofNullable(entity.getIsPublic())
                        .orElse(false),
                distributionIds,
                tags,
                eventDays, menuAlbums);
    }

    /*
     * ORDER-BY-NAME: 中間テーブルの行順は保証されない。表示の並びを安定させるため名前で並べる。
     */
    private static List<ArticleTagView> toTagViews(ArticleTableRecord entity) {
        return entity.getArticleTagLinks().stream()
                .map(ArticleTagLinkTableRecord::getArticleTag)
                .map(tag -> new ArticleTagView(tag.getDomainId(), tag.getName()))
                .sorted(Comparator.comparing(ArticleTagView::name))
                .toList();
    }

    static ArticleView withDays(
            ArticleTableRecord entity,
            List<ArticleEventProjection> rows,
            boolean detail,
            boolean admin) {
        return withMenu(
                entity,
                rows,
                detail,
                admin,
                List.of());
    }

    static ArticleView withMenu(
            ArticleTableRecord entity, List<ArticleEventProjection> rows,
            boolean detail, boolean admin, List<ArticleMenuView> menuAlbums) {
        return withTags(
                entity,
                rows,
                detail
                        ? toTagViews(entity)
                        : List.of(),
                admin,
                menuAlbums);
    }

    static ArticleView summary(
            ArticleTableRecord entity,
            List<ArticleEventProjection> rows,
            List<ArticleTagProjection> tags) {
        return withTags(
                entity,
                rows,
                tags.stream()
                        .filter(tag -> tag.articleId().equals(entity.getDomainId()))
                        .filter(tag -> tag.revision().equals(entity.getVersion()))
                        .map(tag -> new ArticleTagView(tag.id(), tag.name()))
                        .toList(),
                false,
                List.of());
    }

    private static ArticleView withTags(
            ArticleTableRecord entity,
            List<ArticleEventProjection> rows,
            List<ArticleTagView> tags,
            boolean admin, List<ArticleMenuView> menuAlbums) {
        return mapped(
                entity,
                tags,
                admin
                        ? entity.getDistributionIds().stream().sorted().toList()
                        : List.of(),
                rows.stream().filter(row -> row.articleId().equals(entity.getDomainId()))
                        .filter(row -> row.revision().equals(entity.getVersion()))
                        .filter(
                                row -> admin
                                        ? true
                                        : publishedDay(row))
                        .map(ArticleViewMapper::eventView).toList(),
                menuAlbums);
    }

    private static boolean publishedDay(ArticleEventProjection row) {
        return row.published()
                ? row.visible()
                : false;
    }

    private static ArticleEventView eventView(ArticleEventProjection row) {
        return new ArticleEventView(
                row.distributionId(),
                row.dayId(),
                row.occurrenceId(),
                row.name(),
                row.country(),
                row.region(),
                row.locality(),
                Optional.ofNullable(row.date())
                        .map(Object::toString)
                        .orElse(null),
                row.spaceNumber(),
                row.visible());
    }
}
