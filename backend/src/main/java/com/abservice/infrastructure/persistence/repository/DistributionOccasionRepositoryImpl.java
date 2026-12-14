package com.abservice.infrastructure.persistence.repository;

import com.abservice.domain.model.aggregate.distribution.DistributionLine;
import com.abservice.domain.model.aggregate.album.Album;
import com.abservice.domain.model.vo.time.BusinessDateTime;
import com.abservice.domain.exception.EntityNotFoundException;
import com.abservice.infrastructure.persistence.datasource.AlbumDataSource;
import com.abservice.domain.model.aggregate.event.EventOccurrence;
import com.abservice.infrastructure.persistence.datasource.EventOccurrenceDataSource;
import io.smallrye.mutiny.Multi;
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
import java.util.List;
import com.abservice.infrastructure.persistence.entity.AlbumTableRecord;
import static java.util.function.Predicate.not;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

/** 機会と全明細を同じトランザクションで保存する。 */
@ApplicationScoped
public class DistributionOccasionRepositoryImpl implements DistributionOccasionRepository {
    private final DistributionOccasionDataSource dataSource;

    private final AlbumDataSource albums;

    private final EventOccurrenceDataSource events;

    public DistributionOccasionRepositoryImpl(DistributionOccasionDataSource dataSource, AlbumDataSource albums,
            EventOccurrenceDataSource events) {
        this.events = events;
        this.dataSource = dataSource;
        this.albums = albums;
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
        return claimReferences(occasion)
                .chain(() -> dataSource.persistAndFlush(record))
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
        return requireRevision(occasion, expectedRevision)
                .chain(() -> claimReferencesForUpdate(occasion, expectedRevision))
                .chain(() -> updateWithoutReferenceClaims(occasion, expectedRevision));
    }

    private Uni<Void> requireRevision(DistributionOccasion occasion, Revision expectedRevision) {
        return dataSource.count(
                "domainId = ?1 and version = ?2",
                occasion.id().value(),
                expectedRevision.value())
                .flatMap(DistributionOccasionRepositoryImpl::requireMatchingRevision);
    }

    private static Uni<Void> requireMatchingRevision(long count) {
        return count == 1
                ? Uni.createFrom().voidItem()
                : Uni.createFrom().failure(new OptimisticLockException("Distribution occasion changed"));
    }

    private Uni<Void> claimReferencesForUpdate(DistributionOccasion occasion, Revision expectedRevision) {
        return claimReferences(occasion)
                .onFailure(EntityNotFoundException.class)
                .recoverWithUni(
                        failure -> recheckRevisionAfterMissingReference(
                                occasion,
                                expectedRevision,
                                failure));
    }

    private Uni<Void> recheckRevisionAfterMissingReference(
            DistributionOccasion occasion,
            Revision expectedRevision,
            Throwable failure) {
        return requireRevision(occasion, expectedRevision)
                .chain(() -> missingReference(failure));
    }

    private static Uni<Void> missingReference(Throwable failure) {
        return Uni.createFrom().failure(failure);
    }

    private Uni<Revisioned> updateWithoutReferenceClaims(DistributionOccasion occasion, Revision expectedRevision) {
        return dataSource.claim(
                occasion.id()
                        .value(),
                expectedRevision.value())
                .flatMap(updated -> afterClaim(occasion, updated))
                .map(DistributionOccasionRepositoryImpl::toRevisioned);
    }

    private Uni<Void> claimReferences(DistributionOccasion occasion) {
        return Optional.ofNullable(occasion.eventId())
                .map(EventOccurrence.Id::value)
                .map(this::requireEvent)
                .orElseGet(() -> Uni.createFrom().voidItem())
                .chain(() -> claimAlbums(occasion));
    }

    private Uni<Void> requireEvent(String id) {
        return events.find("domainId", id).firstResult()
                .onItem().ifNull().failWith(() -> EntityNotFoundException.of("Event", id))
                .replaceWithVoid();
    }

    private Uni<Void> claimAlbums(DistributionOccasion occasion) {
        return Multi.createFrom().iterable(activeAlbumIds(occasion))
                .onItem()
                .transformToUniAndConcatenate(this::lockReference)
                .collect().asList().replaceWithVoid();
    }

    private static List<String> activeAlbumIds(DistributionOccasion occasion) {
        return occasion.lines().stream()
                .filter(DistributionLine::hasActiveAlbumReference)
                .map(DistributionLine::albumId)
                .map(Album.Id::value).distinct().sorted().toList();
    }

    private Uni<AlbumTableRecord> lockReference(String id) {
        return albums.lockByDomainId(id)
                .onItem().ifNull().failWith(() -> EntityNotFoundException.of("Album", id));
    }

    @Override
    @WithTransaction
    public Uni<Void> loseAlbumReferences(Album.Id albumId, BusinessDateTime now) {
        return dataSource.findReferencingAlbum(albumId.value())
                .onItem().transformToMulti(Multi.createFrom()::iterable)
                .onItem()
                .transformToUniAndConcatenate(record -> {
                    final var saved = toRevisioned(record);
                    return updateWithoutReferenceClaims(
                            saved.occasion().loseAlbumReference(albumId, now),
                            saved.revision());
                }).collect().asList().replaceWithVoid();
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
