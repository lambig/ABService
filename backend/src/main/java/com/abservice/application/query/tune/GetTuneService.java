package com.abservice.application.query.tune;

import com.abservice.application.query.QueryService;
import com.abservice.infrastructure.persistence.datasource.TuneDataSource;
import com.abservice.infrastructure.persistence.entity.TuneTableRecord;
import io.quarkus.hibernate.reactive.panache.common.WithSession;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;
import java.util.Optional;
import lombok.AllArgsConstructor;
import org.jspecify.annotations.Nullable;

/**
 * チューン詳細照会サービス
 *
 * <p>
 * CQRS の Read 側ユースケース。ドメイン・Repository を経由せず、{@link TuneDataSource} で直接読み取り、
 * {@link GetTuneResult} を返します。未存在は例外ではなく {@link GetTuneResult.NotFound}
 * として返します。
 * </p>
 */
@ApplicationScoped
@AllArgsConstructor
public class GetTuneService implements QueryService<GetTuneQuery, GetTuneResult> {

    private final TuneDataSource dataSource;

    @WithSession
    @Override
    public Uni<GetTuneResult> query(GetTuneQuery query) {
        return dataSource.findByDomainId(query.tuneId())
                .map(row -> toResult(row, dataSource.unnamedLabel()));
    }

    static GetTuneResult toResult(@Nullable TuneTableRecord entity, String unnamedLabel) {
        return Optional.ofNullable(entity)
                .map(row -> TuneViewMapper.toView(row, unnamedLabel))
                .<GetTuneResult>map(GetTuneResult.Found::new)
                .orElseGet(GetTuneResult.NotFound::new);
    }
}
