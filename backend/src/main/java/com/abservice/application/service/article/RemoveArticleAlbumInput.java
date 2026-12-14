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
 * 記事のAlbum参照解除コマンドの入力DTO
 *
 * @param articleId
 *            対象の記事ID
 * @param target
 *            個別に解除する作品ID（失効時は旧ID）。指定なしは旧APIの単数解除
 * @param expectedRevision
 *            編集を始めた時点の世代（必須）。解除はArticleの世代を進めるため、保存の直前に読んだ世代と違えば
 *            その間に別の操作が保存しているため競合として拒む（DECISIONS 30、#323）
 */
public record RemoveArticleAlbumInput(
        @Nullable String articleId,
        Optional<String> target,
        @Nullable Integer expectedRevision)
        implements
            CommandService.Input<RemoveArticleAlbumInput> {

    /** 旧APIからの単数解除。 */
    public RemoveArticleAlbumInput(@Nullable String articleId, @Nullable Integer expectedRevision) {
        this(
                articleId,
                Optional.empty(),
                expectedRevision);
    }

    @Override
    public Policy<RemoveArticleAlbumInput> policy() {
        return new InputPolicy<>(RemoveArticleAlbumInput::parsed);
    }

    Result<Values> parsed() {
        return Result.zip(
                Article.Id.fromInput(articleId())
                        .mapErrorFields(field -> "articleId"),
                target().map(Album.Id::fromInput)
                        .map(
                                result -> result.mapErrorFields(field -> "albumId")
                                        .map(Optional::of))
                        .orElseGet(() -> Result.success(Optional.empty())),
                expectedRevision(expectedRevision()),
                Values::new);
    }

    record Values(Article.Id articleId, Optional<Album.Id> target, int revision) {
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
