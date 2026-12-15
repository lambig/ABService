package com.abservice.application.query.article;

import static org.assertj.core.api.Assertions.assertThat;

import com.abservice.infrastructure.persistence.entity.ArticleAlbumReferenceTableRecord;
import com.abservice.infrastructure.persistence.entity.ArticleTableRecord;
import java.time.Instant;
import java.time.LocalDate;
import com.abservice.infrastructure.persistence.datasource.ArticleEventProjection;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

@DisplayName("ArticleViewMapper（Entity→Read Model 変換）のテスト")
class ArticleViewMapperTest {

    @Test
    @DisplayName("全項目が Read Model に写像される")
    void toViewShouldMapAllFields() {
        // Arrange
        final var publishedAt = Instant.parse("2026-01-01T00:00:00Z");
        final var updatedAt = Instant.parse("2026-02-01T00:00:00Z");
        final var entity = new ArticleTableRecord();
        entity.setDomainId("0192f8a0-0000-7000-8000-000000000000");
        entity.setArticleType("ALBUM");
        entity.setAlbumReferences(
                List.of(
                        new ArticleAlbumReferenceTableRecord()
                                .setArticle(entity)
                                .setAlbumId("0192f8a0-0000-7000-8000-000000000001")));
        entity.setTitle("記事タイトル");
        entity.setBody("本文");
        entity.setBodyFormat("MARKDOWN");
        entity.setIntroShort("概要");
        entity.setPublishedAt(publishedAt);
        entity.setUpdatedAtBusiness(updatedAt);
        entity.setIsPublic(true);

        // Act
        final var view = ArticleViewMapper.toView(entity);

        // Assert
        assertThat(view.articleId()).isEqualTo("0192f8a0-0000-7000-8000-000000000000");
        assertThat(view.articleType()).isEqualTo("ALBUM");
        assertThat(view.albumReferences()).hasSize(1);
        assertThat(view.albumReferences().getFirst().albumId()).isEqualTo("0192f8a0-0000-7000-8000-000000000001");
        assertThat(view.title()).isEqualTo("記事タイトル");
        assertThat(view.body()).isEqualTo("本文");
        assertThat(view.bodyFormat()).isEqualTo("MARKDOWN");
        assertThat(view.introShort()).isEqualTo("概要");
        assertThat(view.publishedAt()).isEqualTo(publishedAt);
        assertThat(view.updatedAtBusiness()).isEqualTo(updatedAt);
        assertThat(view.publicFlag()).isTrue();
    }

    @Test
    @DisplayName("nullable 項目が null のエンティティも写像できる")
    void toViewShouldMapNullableFields() {
        // Arrange
        final var entity = new ArticleTableRecord();
        entity.setDomainId("0192f8a0-0000-7000-8000-000000000002");
        entity.setArticleType("NEWS");
        entity.setTitle("ニュース");
        entity.setBodyFormat("PLAIN_TEXT");

        // Act
        final var view = ArticleViewMapper.toView(entity);

        // Assert
        assertThat(view.albumReferences()).isEmpty();
        // 本文とショート紹介文はnullを持たない。列がNULLの既存行は空として写像される
        assertThat(view.body()).isEmpty();
        assertThat(view.introShort()).isEmpty();
        assertThat(view.publishedAt()).isNull();
        assertThat(view.updatedAtBusiness()).isNull();
    }

    @Test
    @DisplayName("isPublic が null の場合は publicFlag=false")
    void toViewShouldTreatNullIsPublicAsFalse() {
        // Arrange
        final var entity = new ArticleTableRecord();
        entity.setDomainId("0192f8a0-0000-7000-8000-000000000003");
        entity.setArticleType("OTHER");
        entity.setTitle("その他");
        entity.setBodyFormat("PLAIN_TEXT");
        entity.setIsPublic(null);

        // Act
        final var view = ArticleViewMapper.toView(entity);

        // Assert
        assertThat(view.publicFlag()).isFalse();
    }

    @Test
    @DisplayName("記事取得後に下書きで選んだ日程や別の版の日程を公開の詳細・一覧に混ぜない")
    void excludeSelectionsFromOtherVersions() {
        final var entity = new ArticleTableRecord();
        entity.setArticleType("EVENT");
        entity.setTitle("春");
        entity.setBodyFormat("PLAIN_TEXT");
        entity.setDomainId("article");
        entity.setIsPublic(true);
        entity.setVersion(3);
        final var rows = List.of(
                projection(4, false),
                projection(5, true),
                projection(3, false));
        assertThat(
                ArticleViewMapper.withDays(
                        entity,
                        rows,
                        true,
                        false).eventDays())
                .isEmpty();
        assertThat(
                ArticleViewMapper.withDays(
                        entity,
                        rows,
                        false,
                        false).eventDays())
                .isEmpty();
        assertThat(
                ArticleViewMapper.withDays(
                        entity,
                        List.of(projection(3, true)),
                        false,
                        false).eventDays())
                .hasSize(1);
    }
    private static ArticleEventProjection projection(int version, boolean published) {
        return new ArticleEventProjection(
                "article",
                version,
                published,
                "occasion",
                "day",
                "event",
                "春",
                null,
                null,
                null,
                LocalDate.parse("2027-03-14"),
                null,
                true);
    }
}
