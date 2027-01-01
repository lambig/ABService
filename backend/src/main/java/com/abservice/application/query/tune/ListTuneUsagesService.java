package com.abservice.application.query.tune;
import static com.abservice.lib.Iterables.toList;

import com.abservice.application.query.QueryService;
import com.abservice.infrastructure.persistence.datasource.TuneDataSource;
import com.abservice.infrastructure.persistence.datasource.TuneUsageRow;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;
import java.util.List;
import java.util.Objects;
import lombok.AllArgsConstructor;
import org.jspecify.annotations.Nullable;

/** 管理者向けの参照元。曲名の一致ではなく、選んだIDで調べる。 */
@ApplicationScoped
@AllArgsConstructor
public class ListTuneUsagesService
        implements
            QueryService<ListTuneUsagesService.UsagesQuery, ListTuneUsagesService.UsagesResult> {
    private final TuneDataSource dataSource;

    public record UsagesQuery(String tuneId) implements QueryService.Query {
    }

    public record Usage(String albumId, String title, boolean published,
            int trackNo, int seq, @Nullable String synonymId) {
    }

    public record UsagesResult(List<Usage> items) implements QueryService.Result {
    }

    @Override
    public Uni<UsagesResult> query(UsagesQuery query) {
        return dataSource.usages(query.tuneId())
                .map(toList(ListTuneUsagesService::usage)).map(UsagesResult::new);
    }

    private static Usage usage(TuneUsageRow row) {
        return new Usage(
                row.albumId(),
                row.title(),
                Objects.nonNull(row.publishedAt()),
                row.trackNo(),
                row.seq(),
                row.synonymId());
    }
}
