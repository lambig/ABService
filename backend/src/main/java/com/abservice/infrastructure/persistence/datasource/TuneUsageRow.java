package com.abservice.infrastructure.persistence.datasource;

import java.time.Instant;
import org.jspecify.annotations.Nullable;

/** 管理者が作品の編集箇所を見つけるための投影。 */
public record TuneUsageRow(String albumId, String title, @Nullable Instant publishedAt,
        Integer trackNo, Integer seq, @Nullable String synonymId) {
}
