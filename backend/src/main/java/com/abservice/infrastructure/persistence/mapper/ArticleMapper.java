package com.abservice.infrastructure.persistence.mapper;

import static com.abservice.lib.Iterables.toList;

import com.abservice.domain.model.aggregate.album.Album;
import com.abservice.domain.model.aggregate.article.AlbumArticle;
import com.abservice.domain.model.aggregate.article.Article;
import com.abservice.domain.model.entity.article.ArticleTag;
import com.abservice.domain.model.vo.article.AlbumReference;
import com.abservice.domain.model.vo.article.AlbumReferenceLostReason;
import com.abservice.domain.model.vo.article.ArticleTitle;
import com.abservice.domain.model.vo.article.ArticleType;
import com.abservice.domain.model.vo.article.IntroShort;
import com.abservice.domain.model.vo.time.BusinessDateTime;
import com.abservice.domain.model.vo.markup.MarkupContent;
import com.abservice.domain.model.vo.markup.MarkupFormat;
import com.abservice.infrastructure.persistence.entity.ArticleAlbumReferenceTableRecord;
import com.abservice.infrastructure.persistence.entity.ArticleTableRecord;
import com.abservice.infrastructure.persistence.entity.ArticleTagTableRecord;
import com.abservice.infrastructure.persistence.entity.ArticleTagLinkTableRecord;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Collectors;
import java.util.HashSet;
import com.abservice.domain.model.aggregate.distribution.DistributionOccasion;
import java.util.stream.IntStream;
import java.util.Objects;
import java.util.Optional;
import org.jspecify.annotations.Nullable;

/**
 * Article Mapper
 *
 * <p>
 * ArticleドメインモデルとArticleTableRecordの相互変換を担当します。
 * </p>
 */
public final class ArticleMapper {

    private ArticleMapper() {
    }

    /**
     * EntityからDomainモデルへ変換
     *
     * @param entity
     *            ArticleTableRecord
     * @return Article
     */
    public static Article toDomain(ArticleTableRecord entity) {
        return Article.reconstruct(
                new Article.Id(entity.getDomainId()),
                ArticleType.valueOf(entity.getArticleType()),
                toAlbumReferences(entity),
                ArticleTitle.of(entity.getTitle()),
                createMarkupContent(entity.getBody(), entity.getBodyFormat()),
                createIntroShort(entity.getIntroShort()),
                toBusinessDateTime(entity.getPublishedAt()),
                toBusinessDateTime(entity.getUpdatedAtBusiness()),
                Optional.ofNullable(entity.getIsPublic())
                        .orElse(false),
                toTags(entity.getArticleTagLinks()),
                entity.getDistributionIds().stream()
                        .map(DistributionOccasion.Id::new)
                        .collect(Collectors.toUnmodifiableSet()));
    }

    /**
     * ArticleTagLinkTableRecordのリストからArticleTagのリストへ変換
     *
     * @param links
     *            ArticleTagLinkTableRecordのリスト
     * @return ArticleTagのリスト（linksがnullの場合は空リスト）
     */
    public static List<ArticleTag> toTags(@Nullable List<ArticleTagLinkTableRecord> links) {
        return Optional.ofNullable(links)
                .map(toList(link -> toTag(link.getArticleTag())))
                .orElseGet(List::of);
    }

    /**
     * ArticleTagTableRecordからArticleTagへ変換
     *
     * @param entity
     *            ArticleTagTableRecord
     * @return ArticleTag
     */
    public static ArticleTag toTag(ArticleTagTableRecord entity) {
        return ArticleTag.reconstruct(
                ArticleTag.Id.of(entity.getDomainId()),
                entity.getName());
    }

    /**
     * ArticleTagからArticleTagTableRecordへ変換（新規タグの永続化用。articleTagLinkとの関連付けは呼び出し側の責務）
     *
     * @param tag
     *            ArticleTag
     * @return ArticleTagTableRecord
     */
    public static ArticleTagTableRecord toTagEntity(ArticleTag tag) {
        return new ArticleTagTableRecord()
                .setDomainId(tag.id().value())
                .setName(tag.getName());
    }

    /**
     * 紹介順の参照を復元する。参照なしは空リストとし、記事種別は記事本体から取得する。
     *
     * @param entity
     *            記事
     * @return 有効・失効参照
     */
    public static List<AlbumReference> toAlbumReferences(ArticleTableRecord entity) {
        return entity.getAlbumReferences().stream()
                .map(ArticleMapper::toAlbumReference)
                .toList();
    }

    private static AlbumReference toAlbumReference(ArticleAlbumReferenceTableRecord reference) {
        return lostAlbumReference(reference)
                .orElseGet(
                        () -> AlbumReference.of(
                                Optional.ofNullable(reference.getAlbumId())
                                        .map(Album.Id::new)
                                        .orElse(null)));
    }

    private static Optional<AlbumReference> lostAlbumReference(ArticleAlbumReferenceTableRecord reference) {
        return Optional.ofNullable(reference.getFormerAlbumId())
                .map(Album.Id::new)
                .flatMap(formerId -> toLost(reference, formerId));
    }

    private static Optional<AlbumReference> toLost(ArticleAlbumReferenceTableRecord reference,
            Album.Id formerAlbumId) {
        return Optional.ofNullable(reference.getAlbumReferenceLostAt())
                .map(BusinessDateTime::of)
                .map(
                        lostAt -> new AlbumReference.Lost(
                                formerAlbumId,
                                lostAt,
                                AlbumReferenceLostReason.valueOf(
                                        Objects.requireNonNull(reference.getAlbumReferenceLostReason()))));
    }

    private static @Nullable BusinessDateTime toBusinessDateTime(@Nullable Instant instant) {
        return Optional.ofNullable(instant)
                .map(BusinessDateTime::of)
                .orElse(null);
    }

    /*
     * NULL-MEANS-EMPTY: 本文は「無い」ことがあり得ない項目のため、列がNULLの既存行は空として扱う （V36 以降はNULLを持たない）。
     */
    private static MarkupContent createMarkupContent(@Nullable String body, @Nullable String bodyFormat) {
        return Optional.ofNullable(body)
                .map(b -> new MarkupContent(b, MarkupFormat.orDefault(bodyFormat)))
                .orElse(MarkupContent.EMPTY);
    }

    /*
     * NULL-MEANS-EMPTY: ショート紹介文は「無い」ことがあり得ない項目のため、列がNULLの既存行は空として扱う （V42
     * 以降はNULLを持たない）。
     */
    private static IntroShort createIntroShort(@Nullable String introShort) {
        return Optional.ofNullable(introShort)
                .map(IntroShort::of)
                .orElse(IntroShort.EMPTY);
    }

    /**
     * DomainモデルからEntityへ変換
     *
     * @param article
     *            Article
     * @return ArticleTableRecord
     */
    public static ArticleTableRecord toEntity(Article article) {
        final var body = article.body();
        final var entity = new ArticleTableRecord()
                .setDomainId(article.id().value())
                .setArticleType(article.articleType().name())
                .setTitle(article.title().value())
                .setBody(body.content())
                .setBodyFormat(body.format().name())
                .setIntroShort(article.introShort().value())
                .setPublishedAt(toInstant(article.publishedAt()))
                .setUpdatedAtBusiness(toInstant(article.updatedAtBusiness()))
                .setIsPublic(article.publicFlag());
        entity.setDistributionIds(
                article.distributionIds().stream()
                        .map(DistributionOccasion.Id::value)
                        .collect(Collectors.toCollection(HashSet::new)));
        entity.setAlbumReferences(new ArrayList<>(referenceRows(article, entity)));
        return entity;
    }

    private static List<ArticleAlbumReferenceTableRecord> referenceRows(Article article,
            ArticleTableRecord entity) {
        final var references = AlbumArticle.from(article)
                .map(AlbumArticle::albumReferences)
                .orElseGet(List::of);
        return IntStream.range(0, references.size())
                .mapToObj(
                        position -> toReferenceEntity(
                                references.get(position),
                                entity,
                                position))
                .toList();
    }

    private static ArticleAlbumReferenceTableRecord toReferenceEntity(
            AlbumReference reference,
            ArticleTableRecord entity,
            int position) {
        return new ArticleAlbumReferenceTableRecord()
                .setArticle(entity)
                .setPosition(position)
                .setAlbumId(
                        reference.activeAlbumId()
                                .map(Album.Id::value)
                                .orElse(null))
                .setFormerAlbumId(
                        reference.lost()
                                .map(lost -> lost.formerAlbumId().value())
                                .orElse(null))
                .setAlbumReferenceLostAt(
                        reference.lost()
                                .map(lost -> lost.lostAt().value())
                                .orElse(null))
                .setAlbumReferenceLostReason(
                        reference.lost()
                                .map(lost -> lost.reason().name())
                                .orElse(null));
    }

    private static @Nullable Instant toInstant(@Nullable BusinessDateTime businessDateTime) {
        return Optional.ofNullable(businessDateTime)
                .map(BusinessDateTime::value)
                .orElse(null);
    }
}
