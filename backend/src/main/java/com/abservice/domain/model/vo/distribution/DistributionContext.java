package com.abservice.domain.model.vo.distribution;

import com.abservice.domain.model.policy.Policy;
import com.abservice.domain.model.vo.ValueObject;
import com.abservice.lib.ErrorResult;
import com.abservice.lib.Result;
import java.util.Objects;
import java.util.function.Function;
import org.apache.commons.lang3.StringUtils;
import org.jspecify.annotations.Nullable;

/**
 * 頒布機会に共通する識別用の表記と経路・担い手・対象地域・期間。
 *
 * @param name
 *            機会の名称
 * @param channel
 *            入手経路の区別
 * @param distributor
 *            担い手。未指定は空文字列
 * @param region
 *            対象地域。未指定は空文字列
 * @param period
 *            頒布条件の期間
 */
public record DistributionContext(
        String name,
        String channel,
        String distributor,
        String region,
        DistributionPeriod period)
        implements
            ValueObject<DistributionContext> {

    /**
     * 期間が未指定の共通条件を作る。
     *
     * @param name
     *            名称
     * @param channel
     *            経路
     * @param distributor
     *            担い手
     * @param region
     *            対象地域
     */
    public DistributionContext(
            String name,
            String channel,
            String distributor,
            String region) {
        this(
                name,
                channel,
                distributor,
                region,
                DistributionPeriod.unspecified());
    }

    /** 共通条件を検証する。 */
    public DistributionContext {
        policy()
                .verify(
                        new Input(
                                name,
                                channel,
                                distributor,
                                region,
                                period),
                        Function.identity())
                .resolve(Policy::illegalArgument);
    }

    /**
     * 外部入力から共通条件を生成する。
     *
     * @param name
     *            機会の名称
     * @param channel
     *            入手経路
     * @param distributor
     *            担い手
     * @param region
     *            対象地域
     * @return 検証結果
     */
    public static Result<DistributionContext> fromInput(
            @Nullable String name,
            @Nullable String channel,
            @Nullable String distributor,
            @Nullable String region) {
        return fromInput(
                name,
                channel,
                distributor,
                region,
                DistributionPeriod.unspecified());
    }

    /**
     * 期間を指定して共通条件を生成する。
     *
     * @param name
     *            名称
     * @param channel
     *            経路
     * @param distributor
     *            担い手
     * @param region
     *            対象地域
     * @param period
     *            頒布条件の期間
     * @return 検証結果
     */
    public static Result<DistributionContext> fromInput(
            @Nullable String name, @Nullable String channel, @Nullable String distributor,
            @Nullable String region, @Nullable DistributionPeriod period) {
        return policy()
                .verify(
                        new Input(
                                name,
                                channel,
                                distributor,
                                region,
                                period),
                        input -> new DistributionContext(
                                Objects.requireNonNull(input.name()),
                                Objects.requireNonNull(input.channel()),
                                Objects.requireNonNull(input.distributor()),
                                Objects.requireNonNull(input.region()),
                                Objects.requireNonNull(input.period())));
    }

    private record Input(
            @Nullable String name,
            @Nullable String channel,
            @Nullable String distributor,
            @Nullable String region,
            @Nullable DistributionPeriod period) {
    }

    private static Policy<Input> policy() {
        return Policy.all(
                Policy.of(
                        input -> input.period() != null,
                        new ErrorResult(
                                "period",
                                "Period is required",
                                "DISTRIBUTION_PERIOD_REQUIRED")),

                Policy.of(
                        input -> StringUtils.isNotBlank(input.name()),
                        new ErrorResult(
                                "name",
                                "Distribution name is required",
                                "DISTRIBUTION_NAME_REQUIRED")),
                Policy.of(
                        input -> StringUtils.length(input.name()) <= 255,
                        new ErrorResult(
                                "name",
                                "Distribution name exceeds 255 characters",
                                "DISTRIBUTION_NAME_TOO_LONG")),
                Policy.of(
                        input -> StringUtils.isNotBlank(input.channel()),
                        new ErrorResult(
                                "channel",
                                "Distribution channel is required",
                                "DISTRIBUTION_CHANNEL_REQUIRED")),
                Policy.of(
                        input -> StringUtils.length(input.channel()) <= 255,
                        new ErrorResult(
                                "channel",
                                "Distribution channel exceeds 255 characters",
                                "DISTRIBUTION_CHANNEL_TOO_LONG")),
                Policy.of(
                        input -> input.distributor() != null,
                        new ErrorResult(
                                "distributor",
                                "Distributor cannot be null",
                                "DISTRIBUTION_DISTRIBUTOR_REQUIRED")),
                Policy.of(
                        input -> StringUtils.length(input.distributor()) <= 255,
                        new ErrorResult(
                                "distributor",
                                "Distributor exceeds 255 characters",
                                "DISTRIBUTION_DISTRIBUTOR_TOO_LONG")),
                Policy.of(
                        input -> input.region() != null,
                        new ErrorResult(
                                "region",
                                "Region cannot be null",
                                "DISTRIBUTION_REGION_REQUIRED")),
                Policy.of(
                        input -> StringUtils.length(input.region()) <= 255,
                        new ErrorResult(
                                "region",
                                "Region exceeds 255 characters",
                                "DISTRIBUTION_REGION_TOO_LONG")));
    }

    @Override
    public boolean equivalentTo(DistributionContext other) {
        return equals(other);
    }
}
