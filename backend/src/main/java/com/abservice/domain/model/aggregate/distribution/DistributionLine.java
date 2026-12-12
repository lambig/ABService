package com.abservice.domain.model.aggregate.distribution;

import com.abservice.domain.model.AggregateFactory;
import com.abservice.domain.model.DomainConstructor;
import com.abservice.domain.model.DomainFactory;
import com.abservice.domain.model.EntityId;
import com.abservice.domain.model.aggregate.album.Album;
import com.abservice.domain.model.entity.DomainEntity;
import com.abservice.domain.model.policy.Policy;
import com.abservice.domain.model.vo.distribution.AcquisitionMethod;
import com.abservice.domain.model.vo.distribution.DistributionPrice;
import com.abservice.lib.ErrorResult;
import com.abservice.lib.Result;
import java.util.Objects;
import java.util.Optional;
import java.util.function.Function;
import java.util.stream.Stream;
import lombok.EqualsAndHashCode;
import lombok.Getter;
import lombok.experimental.Accessors;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.NullUnmarked;
import org.jspecify.annotations.Nullable;

/** 一つの頒布機会で扱う作品と条件。訂正しても作品と明細のIDを維持する。 */
@Getter
@Accessors(fluent = true)
@EqualsAndHashCode(onlyExplicitlyIncluded = true)
public final class DistributionLine implements DomainEntity<DistributionLine, DistributionLine.Id> {
    /** 機会の中で訂正対象を識別するID。 */
    @EqualsAndHashCode.Include
    private final Id id;
    /** 条件の対象となる作品。 */
    private final Album.Id albumId;
    /** この機会での頒価。未定はnull。 */
    private final @Nullable DistributionPrice price;
    /** この機会での入手方法。未定はnull。 */
    private final @Nullable AcquisitionMethod acquisitionMethod;

    @DomainConstructor
    private DistributionLine(
            Id id,
            Album.Id albumId,
            @Nullable DistributionPrice price,
            @Nullable AcquisitionMethod acquisitionMethod) {
        this.id = id;
        this.albumId = albumId;
        this.price = price;
        this.acquisitionMethod = acquisitionMethod;
    }

    @DomainFactory
    private static DistributionLine factory(
            Id id,
            Album.Id albumId,
            @Nullable DistributionPrice price,
            @Nullable AcquisitionMethod acquisitionMethod) {
        return Policy.<Stub>all(
                Policy.of(
                        stub -> stub.id() != null,
                        new ErrorResult(
                                "id",
                                "Line ID is required",
                                "DISTRIBUTION_LINE_ID_REQUIRED")),
                Policy.of(
                        stub -> stub.albumId() != null,
                        new ErrorResult(
                                "albumId",
                                "Album ID is required",
                                "DISTRIBUTION_ALBUM_REQUIRED")))
                .verify(
                        new Stub(
                                id,
                                albumId,
                                price,
                                acquisitionMethod),
                        Stub::asLine)
                .resolve(Policy::illegalArgument);
    }

    @NullUnmarked
    private record Stub(
            Id id,
            Album.Id albumId,
            DistributionPrice price,
            AcquisitionMethod acquisitionMethod) {
        @AggregateFactory
        @NonNull
        DistributionLine asLine() {
            return new DistributionLine(
                    Objects.requireNonNull(id),
                    Objects.requireNonNull(albumId),
                    price,
                    acquisitionMethod);
        }
    }

    static DistributionLine create(
            Album.Id albumId,
            @Nullable DistributionPrice price,
            @Nullable AcquisitionMethod acquisitionMethod) {
        return factory(
                Id.generate(),
                albumId,
                price,
                acquisitionMethod);
    }

    /**
     * 保存された明細を再構成する。機会全体の整合は集約で検証する。
     *
     * @param id
     *            明細ID
     * @param albumId
     *            作品ID
     * @param price
     *            頒価。未定ならnull
     * @param acquisitionMethod
     *            入手方法。未定ならnull
     * @return 明細
     */
    @DomainFactory
    public static DistributionLine reconstruct(
            Id id,
            Album.Id albumId,
            @Nullable DistributionPrice price,
            @Nullable AcquisitionMethod acquisitionMethod) {
        return factory(
                id,
                albumId,
                price,
                acquisitionMethod);
    }

    private DistributionLine correct(@Nullable DistributionPrice newPrice, @Nullable AcquisitionMethod newMethod) {
        return factory(
                id,
                albumId,
                newPrice,
                newMethod);
    }

    DistributionLine correctIfMatches(
            Id targetId,
            @Nullable DistributionPrice newPrice,
            @Nullable AcquisitionMethod newMethod) {
        return Optional.of(this)
                .filter(line -> line.hasId(targetId))
                .map(line -> line.correct(newPrice, newMethod))
                .orElse(this);
    }

    /**
     * 確定に必要な条件が揃っているか。
     *
     * @return 頒価と入手方法が指定済みならtrue
     */
    public boolean isComplete() {
        return Stream.of(price, acquisitionMethod)
                .allMatch(Objects::nonNull);
    }

    /**
     * DistributionLineの識別子。
     *
     * @param value
     *            UUID文字列
     */
    public record Id(String value) implements EntityId<DistributionLine> {
        public Id {
            idPolicy()
                    .verify(value, Function.identity())
                    .resolve(Policy::illegalArgument);
        }

        private static Policy<String> idPolicy() {
            return Policy.of(
                    EntityId::isValidUuid,
                    new ErrorResult(
                            "id",
                            "ID must be a valid UUID",
                            "ID_INVALID_UUID"));
        }

        /**
         * 新しい識別子を生成する。
         *
         * @return 新規ID
         */
        public static Id generate() {
            return new Id(EntityId.generateUuidV7());
        }

        /**
         * 外部入力を検証する。
         *
         * @param value
         *            UUID文字列
         * @return 検証結果
         */
        public static Result<Id> fromInput(@Nullable String value) {
            return idPolicy()
                    .verify(value, Id::new);
        }
    }

}
