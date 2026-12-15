package com.abservice.infrastructure.persistence.entity;
import jakarta.persistence.Embeddable;
import jakarta.persistence.Column;
/** 頒布機会の参照ごとに、その記事で選んだ参加日だけを保存する。 */
@Embeddable
public record ArticleEventDayKey(@Column(name = "distribution_id", nullable = false) String distributionId,
        @Column(name = "day_id", nullable = false) String dayId) {
}
