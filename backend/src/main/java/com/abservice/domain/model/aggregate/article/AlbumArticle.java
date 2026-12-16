package com.abservice.domain.model.aggregate.article;

import static java.util.function.Predicate.not;

import com.abservice.domain.model.AggregateFactory;
import com.abservice.domain.model.CrossAggregateTransition;
import com.abservice.domain.model.DomainConstructor;
import com.abservice.domain.model.DomainFactory;
import com.abservice.domain.model.aggregate.album.Album;
import com.abservice.domain.model.policy.Policy;
import com.abservice.domain.model.vo.article.AlbumReference;
import com.abservice.domain.model.vo.article.AlbumReferenceLostReason;
import com.abservice.domain.model.vo.article.ArticleType;
import com.abservice.domain.model.vo.time.BusinessDateTime;
import com.abservice.lib.ErrorResult;
import com.abservice.lib.Result;
import java.util.List;
import java.util.Objects;
import java.util.function.Function;
import java.util.stream.Stream;
import java.util.Optional;
import lombok.EqualsAndHashCode;
import lombok.Getter;
import lombok.experimental.Accessors;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.NullUnmarked;
import org.jspecify.annotations.Nullable;

/**
 * アルバム紹介記事
 *
 * <p>
 * Album 集約への参照を持てる唯一の記事種別です（片方向関連）。直接参照の順序を保持し、削除された作品だけを失効させます。
 * </p>
 */
@Getter
@Accessors(fluent = true)
@EqualsAndHashCode(onlyExplicitlyIncluded = true)
public final class AlbumArticle implements Article {
    /** 種別によらず共通する状態 */
    @EqualsAndHashCode.Include
    @NonNull
    private final ArticleCore core;
    /** 有効または失効した参照。参照なしは空リスト。 */
    @NonNull
    private final List<AlbumReference> albumReferences;

    /** core必須違反時のエラー */
    private static final ErrorResult CORE_REQUIRED_ERROR = new ErrorResult(
            "core",
            "Article core cannot be null",
            "ARTICLE_CORE_REQUIRED");

    @DomainConstructor
    private AlbumArticle(@NonNull ArticleCore core, @NonNull List<AlbumReference> albumReferences) {
        this.core = core;
        this.albumReferences = List.copyOf(albumReferences);
    }

    @DomainFactory
    static @NonNull AlbumArticle factory(@Nullable ArticleCore core,
            @Nullable List<AlbumReference> albumReferences) {
        return Policy.<Stub>of(
                self -> self.core() != null,
                CORE_REQUIRED_ERROR)
                .verify(
                        new Stub(
                                core,
                                albumReferences),
                        Stub::asAlbumArticle)
                .resolve(Policy::illegalArgument);
    }

    @NullUnmarked
    private record Stub(ArticleCore core, List<AlbumReference> albumReferences) {

        @AggregateFactory
        @NonNull
        AlbumArticle asAlbumArticle() {
            return new AlbumArticle(
                    Objects.requireNonNull(core),
                    Objects.requireNonNull(albumReferences()));
        }
    }

    /**
     * 記事がアルバム紹介記事であればその型で取り出します。
     *
     * <p>
     * アルバムへの参照を持てるのは本種別だけのため、参照に関わる判断は取り出せた場合にのみ成立します。取り出せない種別は
     * 「参照を持たない」ではなく「参照という概念を持たない」ことを表します。
     * </p>
     *
     * @param article
     *            記事
     * @return アルバム紹介記事であればその値、他の種別なら空
     */
    public static @NonNull Optional<AlbumArticle> from(@Nullable Article article) {
        return Optional.ofNullable(article)
                .filter(AlbumArticle.class::isInstance)
                .map(AlbumArticle.class::cast);
    }

    /**
     * 共通状態とアルバム参照からアルバム紹介記事を組み立てます。
     *
     * @param core
     *            共通状態
     * @param albumReference
     *            アルバム参照
     * @return アルバム紹介記事
     */
    static @NonNull AlbumArticle of(@NonNull ArticleCore core, @NonNull AlbumReference albumReference) {
        return AlbumArticle.factory(
                core,
                albumReference.equivalentTo(AlbumReference.none())
                        ? List.of()
                        : List.of(albumReference));
    }

    @Override
    public @NonNull AlbumArticle withCore(@NonNull ArticleCore newCore) {
        return AlbumArticle.factory(newCore, albumReferences);
    }

    @Override
    public @NonNull ArticleType articleType() {
        return ArticleType.ALBUM;
    }

    /**
     * 単一参照の呼び出し元には、複数件の先頭だけを返すことを拒否します。
     *
     * @return 参照、または参照なし
     */
    public @NonNull AlbumReference albumReference() {
        return requireSingleReference().albumReferences().stream().findFirst().orElseGet(AlbumReference::none);
    }

    private AlbumArticle requireSingleReference() {
        return forSingleAlbumEdit().resolve(Policy::illegalArgument);
    }

    /**
     * 単数欄しか持たない編集で、複数の参照を一括で失わないようにする。失効した参照も数える。
     *
     * @return 単数用の操作が可能な記事、または複数参照による拒否
     */
    public Result<AlbumArticle> forSingleAlbumEdit() {
        return Policy.<AlbumArticle>of(
                article -> article.albumReferences().size() <= 1,
                () -> new ErrorResult(
                        "albumReference",
                        "Expected at most one album",
                        "ARTICLE_MULTIPLE_ALBUMS"))
                .verify(this, Function.identity());
    }

    /**
     * 有効な直接参照の有無を判定します。
     *
     * @param target
     *            対象作品
     * @return 参照している場合は真
     */
    public boolean references(Album.@NonNull Id target) {
        return albumReferences.stream().anyMatch(ref -> ref.activeAlbumId().filter(target::equals).isPresent());
    }

    /**
     * 既存の単一参照を置き換えます。
     *
     * @param newAlbumId
     *            参照先
     * @param now
     *            変更日時
     * @return 更新後の記事
     */
    @CrossAggregateTransition
    public AlbumArticle setAlbumId(Album.@NonNull Id newAlbumId, @NonNull BusinessDateTime now) {
        return factory(requireSingleReference().core().touch(now), List.of(new AlbumReference.Referenced(newAlbumId)));
    }

    /**
     * 紹介順の末尾に参照を追加します。同じ作品の再指定では順序も日時も保ちます。
     *
     * @param target
     *            参照先
     * @param now
     *            変更日時
     * @return 更新後の記事
     */
    @CrossAggregateTransition
    public AlbumArticle appendAlbum(Album.@NonNull Id target, @NonNull BusinessDateTime now) {
        return albumReferences.stream().anyMatch(ref -> identifies(ref, target))
                ? this
                : factory(
                        core.touch(now),
                        Stream.concat(albumReferences.stream(), Stream.of(new AlbumReference.Referenced(target)))
                                .toList());
    }

    /**
     * 削除対象への有効な参照だけに初回の失効日時を記録します。
     *
     * @param target
     *            削除された作品
     * @param now
     *            削除日時
     * @return 更新後の記事
     */
    @CrossAggregateTransition
    public AlbumArticle loseAlbumReference(Album.@NonNull Id target, @NonNull BusinessDateTime now) {
        return references(target)
                ? factory(
                        core.touch(now),
                        albumReferences.stream()
                                .map(
                                        ref -> ref.activeAlbumId().filter(target::equals).isPresent()
                                                ? new AlbumReference.Lost(target, now,
                                                        AlbumReferenceLostReason.ALBUM_DELETED)
                                                : ref)
                                .toList())
                : this;
    }

    /**
     * 単一参照の編集画面から関連を解除します。
     *
     * @param now
     *            変更日時
     * @return 更新後の記事
     */
    public AlbumArticle detachAlbum(@NonNull BusinessDateTime now) {
        return albumReference().equivalentTo(AlbumReference.none())
                ? this
                : factory(core.touch(now), List.of());
    }

    /**
     * 指定した作品の参照だけを解除します。失効した参照は旧IDで指定できます。
     *
     * @param target
     *            解除する作品
     * @param now
     *            変更日時
     * @return 更新後の記事
     */
    public AlbumArticle detachAlbum(Album.@NonNull Id target, @NonNull BusinessDateTime now) {
        final var retained = albumReferences.stream().filter(not(ref -> identifies(ref, target))).toList();
        return retained.size() == albumReferences.size()
                ? this
                : factory(core.touch(now), retained);
    }

    private static boolean identifies(AlbumReference ref, Album.@NonNull Id target) {
        return ref.activeAlbumId().or(() -> ref.lost().map(AlbumReference.Lost::formerAlbumId))
                .filter(target::equals).isPresent();
    }
}
