package com.abservice.presentation.rest.album.request;

import com.abservice.application.service.album.StoreLinkInput;
import java.util.List;
import java.util.Optional;
import org.jspecify.annotations.Nullable;

/**
 * 作品の頒布先。表示順はリストの順序で表す。
 *
 * @param label
 *            表示名
 * @param url
 *            頒布ページ
 */
public record StoreLinkRequest(@Nullable String label, @Nullable String url) {
    /**
     * @param links
     *            頒布先（更新時の未指定は既存値を維持）
     * @return 入力一覧
     */
    public static @Nullable List<@Nullable StoreLinkInput> toInputs(@Nullable List<@Nullable StoreLinkRequest> links) {
        return Optional.ofNullable(links)
                .map(StoreLinkRequest::inputs)
                .orElse(null);
    }

    private static List<@Nullable StoreLinkInput> inputs(List<@Nullable StoreLinkRequest> links) {
        return links.stream().<@Nullable StoreLinkInput>map(StoreLinkRequest::input).toList();
    }

    private static @Nullable StoreLinkInput input(@Nullable StoreLinkRequest row) {
        return Optional.ofNullable(row)
                .map(link -> new StoreLinkInput(link.label(), link.url()))
                .orElse(null);
    }
}
