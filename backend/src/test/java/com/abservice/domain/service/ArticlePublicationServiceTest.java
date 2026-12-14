package com.abservice.domain.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.abservice.domain.exception.BusinessRuleViolationException;
import com.abservice.domain.model.aggregate.album.Album;
import com.abservice.domain.model.aggregate.article.AlbumArticle;
import com.abservice.domain.model.aggregate.article.Article;
import com.abservice.domain.model.vo.album.AlbumTitle;
import com.abservice.domain.model.vo.article.AlbumReference;
import com.abservice.domain.model.vo.article.ArticleTitle;
import com.abservice.domain.model.vo.article.ArticleType;
import com.abservice.domain.model.vo.credit.ArtistCredit;
import com.abservice.domain.model.vo.time.BusinessDate;
import com.abservice.domain.model.vo.time.BusinessDateTime;
import com.abservice.domain.model.vo.markup.MarkupContent;
import com.abservice.domain.service.ArticleAlbumAttachmentService.AlbumAttachment;
import com.abservice.domain.service.ArticlePublicationService.ArticlePublication;
import io.smallrye.mutiny.Uni;
import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

@DisplayName("記事公開の操作オブジェクト（規則の単体評価と遷移）のテスト")
class ArticlePublicationServiceTest {

    private static final BusinessDateTime NOW = BusinessDateTime.of(Instant.parse("2026-01-01T00:00:00Z"));

    @Test
    @DisplayName("参照を持たない記事は公開できる")
    void articleWithoutReferenceIsPublishable() {
        final var publication = new ArticlePublication(article(ArticleType.NOTE), List.of());

        assertThat(publication.asValidated().errors()).isEmpty();
        assertThat(publication.publish(NOW).isPublic()).isTrue();
    }

    @Test
    @DisplayName("公開中のアルバムを参照する記事は公開できる")
    void articleReferencingPublishedAlbumIsPublishable() {
        final var album = publishedAlbum();

        final var publication = new ArticlePublication(articleReferencing(album), List.of(album));

        assertThat(publication.asValidated().errors()).isEmpty();
        assertThat(publication.publish(NOW).isPublic()).isTrue();
    }

    @Test
    @DisplayName("非公開のアルバムを参照する記事は公開できない")
    void articleReferencingUnpublishedAlbumIsNotPublishable() {
        final var album = album();

        final var publication = new ArticlePublication(articleReferencing(album), List.of(album));

        assertThat(publication.asValidated().errors())
                .singleElement()
                .satisfies(error -> assertThat(error.code()).isEqualTo("ARTICLE_REFERENCED_ALBUM_NOT_PUBLISHED"));
        assertThatThrownBy(() -> publication.publish(NOW))
                .isInstanceOf(BusinessRuleViolationException.class);
    }

    @Test
    @DisplayName("参照先を引けなかった記事は公開できない")
    void articleWithMissingReferencedAlbumIsNotPublishable() {
        final var publication = new ArticlePublication(articleReferencing(publishedAlbum()), List.of());

        assertThat(publication.asValidated().errors())
                .singleElement()
                .satisfies(error -> assertThat(error.code()).isEqualTo("ARTICLE_REFERENCED_ALBUM_NOT_PUBLISHED"));
    }

    @Test
    @DisplayName("参照が失効した記事は公開できない")
    void articleWithLostReferenceIsNotPublishable() {
        final var publication = new ArticlePublication(articleWithLostReference(), List.of());

        assertThat(publication.asValidated().errors())
                .anySatisfy(error -> assertThat(error.code()).isEqualTo("ARTICLE_ALBUM_REFERENCE_LOST"));
    }

    @Test
    @DisplayName("中央の作品を削除した後は失効を解消し、残った全作品が公開されるまで再公開できない")
    void republishRequiresResolutionAndAllRemainingAlbums() {
        final var a = publishedAlbum();
        final var b = publishedAlbum();
        final var c = publishedAlbum();
        final var pair = new AlbumAttachment(articleReferencing(a), b).append(NOW);
        final var triple = new AlbumAttachment(pair, c).append(NOW);
        assertThat(new AlbumAttachment(triple, b).append(NOW)).isSameAs(triple);
        final var published = new ArticlePublication(triple, List.of(
                c,
                a,
                b)).publish(NOW);
        final var deletion = new AlbumDeletionService.AlbumDeletion(b.id(), List.of(published));
        final var changed = AlbumArticle.from(deletion.apply(NOW).getFirst().article()).orElseThrow();
        assertThat(new ArticlePublication(changed, List.of(a, c)).asValidated().errors())
                .singleElement().satisfies(error -> assertThat(error.code()).isEqualTo("ARTICLE_ALBUM_REFERENCE_LOST"));
        final var resolved = changed.detachAlbum(b.id(), NOW);
        assertThat(resolved.albumReferences()).containsExactly(AlbumReference.of(a.id()), AlbumReference.of(c.id()));
        assertThatThrownBy(() -> new ArticlePublication(resolved, List.of(a, b)).publish(NOW))
                .isInstanceOf(BusinessRuleViolationException.class);
        assertThat(new ArticlePublication(resolved, List.of(c, a)).publish(NOW).isPublic()).isTrue();
    }

    @Test
    @DisplayName("作品の紹介順が降順でも公開時は作品IDの昇順に各作品を一度だけ確保する")
    void claimsInIdOrderWithoutChangingPresentationOrder() {
        final var ordered = List.of(
                publishedAlbum(),
                publishedAlbum(),
                publishedAlbum()).stream()
                .sorted(Comparator.comparing(album -> album.id().value())).toList();
        final var next = new AtomicInteger();
        final var first = new CompletableFuture<Album>();
        final var access = new AlbumAccessService(null) {
            @Override
            public Uni<Album> findExistingAndClaimReference(Album.Id id) {
                final var index = next.getAndIncrement();
                final var expected = ordered.get(index);
                assertThat(id).isEqualTo(expected.id());
                return index == 0
                        ? Uni.createFrom().completionStage(first)
                        : Uni.createFrom().item(expected);
            }
        };
        final var pair = new AlbumAttachment(articleReferencing(ordered.getLast()), ordered.get(1)).append(NOW);
        final var triple = new AlbumAttachment(pair, ordered.getFirst()).append(NOW);
        final var pending = new ArticlePublicationService(access).publish(triple, NOW).subscribeAsCompletionStage();
        assertThat(next.get()).isEqualTo(1);
        first.complete(ordered.getFirst());
        final var result = pending.toCompletableFuture().orTimeout(2, TimeUnit.SECONDS).join();
        assertThat(next.get()).isEqualTo(3);
        assertThat(AlbumArticle.from(result).orElseThrow().albumReferences()).isEqualTo(triple.albumReferences());
    }

    @Test
    @DisplayName("公開されていない作品が末尾に残る間は公開を拒否する")
    void lastAlbumMustAlsoBePublished() {
        final var first = publishedAlbum();
        final var last = album();
        final var pair = new AlbumAttachment(articleReferencing(first), last).append(NOW);
        assertThatThrownBy(() -> new ArticlePublication(pair, List.of(first, last)).publish(NOW))
                .isInstanceOf(BusinessRuleViolationException.class);
    }

    private static Album album() {
        return Album.create(
                AlbumTitle.of("公開整合テストアルバム"),
                BusinessDate.of(
                        2026,
                        1,
                        1),
                ArtistCredit.of("テストアーティスト"),
                MarkupContent.EMPTY,
                null,
                null,
                null,
                null,
                null,
                null);
    }

    private static Album publishedAlbum() {
        return album().publish(NOW);
    }

    private static Article article(ArticleType articleType) {
        return Article.create(
                articleType,
                null,
                ArticleTitle.of("公開整合テスト記事"),
                null,
                null,
                NOW);
    }

    private static AlbumArticle albumArticle() {
        return AlbumArticle.from(article(ArticleType.ALBUM))
                .orElseThrow();
    }

    private static AlbumArticle articleReferencing(Album album) {
        return new AlbumAttachment(albumArticle(), album).attach(NOW);
    }

    private static Article articleWithLostReference() {
        final var target = album();
        return articleReferencing(target)
                .loseAlbumReference(
                        target.id(),
                        NOW);
    }
}
