package com.abservice.application.query.tune;
import java.util.Optional;

import com.abservice.application.query.tune.model.TuneView;
import com.abservice.infrastructure.persistence.entity.TuneTableRecord;

/**
 * チューンエンティティから Read Model（{@link TuneView}）への変換
 *
 * <p>
 * CQRS の Read 側マッパー。{@code infrastructure.persistence.datasource} が返す
 * {@link TuneTableRecord} を照会結果 DTO へ平坦化します。ドメインモデルを経由しません。
 * </p>
 */
final class TuneViewMapper {

    private TuneViewMapper() {
    }

    /**
     * エンティティを Read Model へ変換します。
     *
     * @param entity
     *            チューンエンティティ
     * @return チューンの Read Model
     */
    static TuneView toView(TuneTableRecord entity, String unnamedLabel) {
        return new TuneView(
                entity.getDomainId(),
                entity.isPublished(),
                entity.getScoreAbc(),
                entity.getVersion(),
                Optional.ofNullable(entity.getTitle())
                        .orElse(unnamedLabel),
                entity.getTuneKind(),
                entity.getDefaultComposerCredit(),
                entity.getDefaultArrangerCredit(),
                entity.getOriginalWorkTitle(),
                entity.getOriginalWorkCredit(),
                entity.getTuneType(),
                entity.getDefaultKey(),
                entity.getDefaultTempo(), entity.getSynonyms(), entity.getTitle() == null);
    }
}
