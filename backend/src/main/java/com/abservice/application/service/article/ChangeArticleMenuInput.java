package com.abservice.application.service.article;

import com.abservice.application.service.CommandService;
import com.abservice.application.service.InputPolicy;
import com.abservice.domain.model.policy.Policy;
import com.abservice.lib.Result;
import org.jspecify.annotations.Nullable;

/** お品書きの個別の追加・解除。作品紹介と同じID・編集世代の検証を使う。 */
public record ChangeArticleMenuInput(@Nullable String articleId, @Nullable String albumId,
        boolean include, @Nullable Integer expectedRevision) implements CommandService.Input<ChangeArticleMenuInput> {
    @Override
    public Policy<ChangeArticleMenuInput> policy() {
        return new InputPolicy<>(ChangeArticleMenuInput::parsed);
    }

    Result<SetArticleAlbumInput.Values> parsed() {
        return new SetArticleAlbumInput(
                articleId,
                albumId,
                expectedRevision).parsed();
    }
}
