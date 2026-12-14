package com.abservice.application.service.article;

import com.abservice.application.service.CommandService;
import com.abservice.application.service.InputPolicy;
import com.abservice.domain.model.policy.Policy;
import com.abservice.domain.model.aggregate.album.Album;
import com.abservice.domain.model.aggregate.article.Article;
import com.abservice.lib.ErrorResult;
import com.abservice.lib.Result;
import java.util.Optional;
import org.jspecify.annotations.Nullable;

/**
 * 記事へのAlbum参照設定コマンドの入力DTO
 *
 * @param articleId
 *            対象の記事ID
 * @param albumId
 *            紐付けるアルバムID
 * @param operation
 *            単数用の置換か個別の追加か
 * @param expectedRevision
 *            編集を始めた時点の世代（必須）。紐付けはArticleの世代を進めるため、保存の直前に読んだ世代と違えば
 *            その間に別の操作が保存しているため競合として拒む（DECISIONS 30、#323）
 */
public record SetArticleAlbumInput(
        @Nullable String articleId,
        @Nullable String albumId,
        Operation operation,
        @Nullable Integer expectedRevision) implements CommandService.Input<SetArticleAlbumInput> {

    /** 旧APIの置換と、ほかの作品を保持する追加を区別する。 */
    public enum Operation {
        REPLACE, APPEND
    }

    /** 旧APIからの単数置換。 */
    public SetArticleAlbumInput(
            @Nullable String articleId,
            @Nullable String albumId,
            @Nullable Integer expectedRevision) {
        this(
                articleId,
                albumId,
                Operation.REPLACE,
                expectedRevision);
    }

    @Override
    public Policy<SetArticleAlbumInput> policy() {
        return new InputPolicy<>(SetArticleAlbumInput::parsed);
    }

    Result<Values> parsed() {
        return Result.zip(
                Article.Id.fromInput(articleId())
                        .mapErrorFields(field -> "articleId"),
                Album.Id.fromInput(albumId())
                        .mapErrorFields(field -> "albumId"),
                expectedRevision(expectedRevision()),
                Values::new);
    }

    record Values(Article.Id articleId, Album.Id albumId, int revision) {
    }

    private static Result<Integer> expectedRevision(@Nullable Integer value) {
        return Optional.ofNullable(value)
                .map(Result::success)
                .orElseGet(
                        () -> Result.failure(
                                new ErrorResult(
                                        "expectedRevision",
                                        "編集を始めた時点の世代は必須です",
                                        "ARTICLE_EXPECTED_REVISION_REQUIRED")));
    }
}
