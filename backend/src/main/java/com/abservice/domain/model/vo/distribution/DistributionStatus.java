package com.abservice.domain.model.vo.distribution;

import com.abservice.domain.model.vo.ValueObject;

/** 頒布条件の確定状態。実施実績やサイトの公開状態とは独立する。 */
public sealed interface DistributionStatus extends ValueObject<DistributionStatus>
        permits DistributionStatus.Draft, DistributionStatus.Confirmed, DistributionStatus.Cancelled {

    /** 編集中の頒布条件。 */
    record Draft() implements DistributionStatus {
    }

    /** 作品別の頒価と入手方法を確定した状態。 */
    record Confirmed() implements DistributionStatus {
    }

    /** 頒布機会を取り消した状態。 */
    record Cancelled() implements DistributionStatus {
    }

    @Override
    default boolean equivalentTo(DistributionStatus other) {
        return equals(other);
    }
}
