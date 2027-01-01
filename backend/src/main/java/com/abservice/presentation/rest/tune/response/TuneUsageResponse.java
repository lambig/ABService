package com.abservice.presentation.rest.tune.response;

import org.jspecify.annotations.Nullable;

/** 非公開作品を含むため管理側だけで返す。 */
public record TuneUsageResponse(String albumId, String title, boolean published,
        int trackNo, int seq, @Nullable String synonymId) {
}
