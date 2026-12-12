package com.abservice.infrastructure.persistence.repository;

import com.abservice.domain.model.aggregate.distribution.DistributionLine;
import com.abservice.domain.model.aggregate.distribution.DistributionOccasion;
import com.abservice.domain.repository.distribution.DistributionOccasionRepository;
import com.abservice.infrastructure.persistence.datasource.DistributionOccasionDataSource;
import com.abservice.infrastructure.persistence.entity.DistributionLineTableRecord;
import com.abservice.infrastructure.persistence.entity.DistributionOccasionTableRecord;
import com.abservice.infrastructure.persistence.mapper.DistributionOccasionMapper;
import io.quarkus.hibernate.reactive.panache.common.WithSession;
import io.quarkus.hibernate.reactive.panache.common.WithTransaction;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.persistence.OptimisticLockException;
import java.util.function.Function;
import java.util.Optional;
import static java.util.function.Predicate.not;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

/** 機会と全明細を同じトランザクションで保存する。 */
@ApplicationScoped
public class DistributionOccasionRepositoryImpl implements DistributionOccasionRepository {
    private final DistributionOccasionDataSource dataSource;

    public DistributionOccasionRepositoryImpl(DistributionOccasionDataSource dataSource) {
        this.dataSource = dataSource;
    }

    @Override
    @WithTransaction
    public Uni<Revisioned> insert(DistributionOccasion occasion) {
        final var record = DistributionOccasionMapper.copyContext(
                new DistributionOccasionTableRecord()
                        .setDomainId(
                                occasion.id()
                                        .value()),
                occasion);
        reconcileLines(record, occasion);
        return dataSource.persistAndFlush(record)
                .map(DistributionOccasionRepositoryImpl::toRevisioned);
    }

    @Override
    @WithSession
    public Uni<Revisioned> findByIdWithRevision(DistributionOccasion.Id id) {
        return dataSource.findByDomainId(id.value())
                .onItem()
                .ifNotNull()
                .transform(DistributionOccasionRepositoryImpl::toRevisioned);
    }

    @Override
    @WithTransaction
    public Uni<Revisioned> update(DistributionOccasion occasion, Revision expectedRevision) {
        return dataSource.claim(
                occasion.id()
                        .value(),
                expectedRevision.value())
                .flatMap(updated -> afterClaim(occasion, updated))
                .map(DistributionOccasionRepositoryImpl::toRevisioned);
    }

    private Uni<DistributionOccasionTableRecord> afterClaim(DistributionOccasion occasion, int updated) {
        return updated == 1
                ? updateClaimed(occasion)
                : Uni.createFrom()
                        .failure(new OptimisticLockException("Distribution occasion changed"));
    }

    private Uni<DistributionOccasionTableRecord> updateClaimed(DistributionOccasion occasion) {
        return dataSource.findByDomainId(
                occasion.id()
                        .value())
                .flatMap(dataSource::refreshClaimed)
                .invoke(record -> removeMissingLines(record, occasion))
                .flatMap(dataSource::persistAndFlush)
                .invoke(record -> {
                    DistributionOccasionMapper.copyContext(record, occasion);
                    reconcileLines(record, occasion);
                })
                .flatMap(dataSource::persistAndFlush);
    }

    private static void removeMissingLines(DistributionOccasionTableRecord record, DistributionOccasion occasion) {
        final var desiredIds = occasion.lines()
                .stream()
                .map(DistributionLine::id)
                .map(DistributionLine.Id::value)
                .collect(Collectors.toSet());
        record.getLines()
                .removeIf(not(line -> desiredIds.contains(line.getDomainId())));
    }

    private static void reconcileLines(DistributionOccasionTableRecord record, DistributionOccasion occasion) {
        final var existing = record.getLines()
                .stream()
                .collect(Collectors.toMap(DistributionLineTableRecord::getDomainId, Function.identity()));
        IntStream.range(
                0,
                occasion.lines()
                        .size())
                .forEach(position -> {
                    final var line = occasion.lines()
                            .get(position);
                    Optional.ofNullable(
                            existing.get(
                                    line.id()
                                            .value()))
                            .ifPresentOrElse(
                                    target -> DistributionOccasionMapper.copyLine(
                                            target,
                                            line,
                                            position),
                                    () -> record.getLines()
                                            .add(
                                                    DistributionOccasionMapper.copyLine(
                                                            new DistributionLineTableRecord()
                                                                    .setOccasion(record),
                                                            line,
                                                            position)));
                });
    }

    private static Revisioned toRevisioned(DistributionOccasionTableRecord record) {
        return new Revisioned(DistributionOccasionMapper.toDomain(record), new Revision(record.getVersion()));
    }
}
