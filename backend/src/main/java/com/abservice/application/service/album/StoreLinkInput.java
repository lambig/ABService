package com.abservice.application.service.album;

import com.abservice.domain.model.vo.album.StoreLink;
import com.abservice.lib.Result;
import java.util.List;
import java.util.Optional;
import java.util.stream.IntStream;
import org.jspecify.annotations.Nullable;

/**
 * 頒布先の入力。
 *
 * @param label
 *            表示名
 * @param url
 *            頒布ページ
 */
public record StoreLinkInput(@Nullable String label, @Nullable String url) {
    static Result<Optional<List<StoreLink>>> parse(@Nullable List<@Nullable StoreLinkInput> links) {
        return Optional.ofNullable(links)
                .map(StoreLinkInput::validate)
                .map(result -> result.map(Optional::of))
                .orElseGet(() -> Result.success(Optional.empty()));
    }

    private static Result<List<StoreLink>> validate(List<@Nullable StoreLinkInput> links) {
        return Result.all(
                IntStream.range(0, links.size())
                        .mapToObj(index -> at(links.get(index), index)).toList());
    }

    private static Result<StoreLink> at(@Nullable StoreLinkInput link, int index) {
        final var row = Optional.ofNullable(link)
                .orElseGet(() -> new StoreLinkInput(null, null));
        return StoreLink.fromInput(row.label(), row.url())
                .mapErrorFields(field -> "storeLinks[" + index + "]." + field);
    }
}
