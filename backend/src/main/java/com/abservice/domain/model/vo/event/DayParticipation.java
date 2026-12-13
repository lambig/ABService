package com.abservice.domain.model.vo.event;

import static io.github.lambig.funcifextension.predicate.Predicates.or;

import com.abservice.domain.model.policy.Policy;
import com.abservice.domain.model.vo.ValueObject;
import com.abservice.lib.ErrorResult;
import java.util.Objects;
import java.util.function.Function;
import org.apache.commons.lang3.StringUtils;

/** 一つの開催日に対する本人の参加状態。掲載意思や頒布の有無とは独立する。 */
public sealed interface DayParticipation extends ValueObject<DayParticipation>
        permits DayParticipation.None, DayParticipation.Considering, DayParticipation.Applying,
        DayParticipation.Applied, DayParticipation.Selected, DayParticipation.Confirmed,
        DayParticipation.Declined {
    /** 本人の参加記録なし。委託先の催事もこの状態で成立する。 */
    record None() implements DayParticipation {
    }
    /** 参加を検討中。 */
    record Considering() implements DayParticipation {
    }
    /** 申込みを準備中。 */
    record Applying() implements DayParticipation {
    }
    /** 申込済みで、当落は未定。 */
    record Applied() implements DayParticipation {
    }
    /** 当選済みで、配置は未定。 */
    record Selected() implements DayParticipation {
    }
    /**
     * 配置が確定した参加。
     *
     * @param spaceNumber
     *            配置番号
     */
    record Confirmed(String spaceNumber) implements DayParticipation {
        public Confirmed {
            Policy.<String>of(
                    StringUtils::isNotBlank,
                    new ErrorResult(
                            "spaceNumber",
                            "Space number is required",
                            "EVENT_SPACE_REQUIRED"))
                    .verify(spaceNumber, Function.identity())
                    .resolve(Policy::illegalArgument);
        }
    }
    /**
     * 参加を取りやめた結果。日程を削除せず、理由を保持する。
     *
     * @param reason
     *            不参加理由
     */
    record Declined(DeclineReason reason) implements DayParticipation {
        public Declined {
            Policy.<DeclineReason>of(
                    Objects::nonNull,
                    new ErrorResult(
                            "reason",
                            "Decline reason is required",
                            "EVENT_DECLINE_REASON_REQUIRED"))
                    .verify(reason, Function.identity())
                    .resolve(Policy::illegalArgument);
        }
    }
    /** @return 掲載意思があれば予定の候補になる状態 */
    default boolean allowsListing() {
        return or(
                Applied.class::isInstance,
                Selected.class::isInstance,
                Confirmed.class::isInstance)
                .test(this);
    }
    @Override
    default boolean equivalentTo(DayParticipation other) {
        return equals(other);
    }
}
