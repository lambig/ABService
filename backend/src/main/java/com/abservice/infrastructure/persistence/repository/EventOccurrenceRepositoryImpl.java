package com.abservice.infrastructure.persistence.repository;

import static java.util.function.Predicate.not;
import com.abservice.domain.model.aggregate.event.EventDay;
import com.abservice.domain.model.aggregate.event.EventOccurrence;
import com.abservice.domain.repository.event.EventOccurrenceRepository;
import com.abservice.infrastructure.persistence.datasource.EventOccurrenceDataSource;
import com.abservice.infrastructure.persistence.entity.EventDayTableRecord;
import com.abservice.infrastructure.persistence.entity.EventOccurrenceTableRecord;
import com.abservice.infrastructure.persistence.mapper.EventOccurrenceMapper;
import io.quarkus.hibernate.reactive.panache.common.WithSession;
import io.quarkus.hibernate.reactive.panache.common.WithTransaction;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.persistence.OptimisticLockException;
import java.util.Optional;
import java.util.Comparator;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

/** 開催回・全日程・編集世代を原子的に保存する。 */
@ApplicationScoped
public class EventOccurrenceRepositoryImpl implements EventOccurrenceRepository {
    private final EventOccurrenceDataSource dataSource;
    public EventOccurrenceRepositoryImpl(EventOccurrenceDataSource dataSource) {
        this.dataSource = dataSource;
    }
    @Override
    @WithTransaction
    public Uni<Revisioned> insert(EventOccurrence occurrence) {
        final var record = new EventOccurrenceTableRecord()
                .setDomainId(
                        occurrence.id()
                                .value())
                .setName(
                        occurrence.name()
                                .value());
        reconcileDays(record, occurrence);
        return dataSource.persistAndFlush(record)
                .map(EventOccurrenceRepositoryImpl::toRevisioned);
    }
    @Override
    @WithSession
    public Uni<Revisioned> findByIdWithRevision(EventOccurrence.Id id) {
        return dataSource.findByDomainId(id.value())
                .onItem()
                .ifNotNull()
                .transform(EventOccurrenceRepositoryImpl::toRevisioned);
    }
    @Override
    @WithTransaction
    public Uni<Revisioned> update(EventOccurrence occurrence, Revision expectedRevision) {
        return dataSource.claim(
                occurrence.id()
                        .value(),
                expectedRevision.value())
                .flatMap(updated -> afterClaim(occurrence, updated))
                .map(EventOccurrenceRepositoryImpl::toRevisioned);
    }
    private Uni<EventOccurrenceTableRecord> afterClaim(EventOccurrence occurrence, int updated) {
        return updated == 1
                ? updateClaimed(occurrence)
                : Uni.createFrom()
                        .failure(new OptimisticLockException("Event occurrence changed"));
    }
    private Uni<EventOccurrenceTableRecord> updateClaimed(EventOccurrence occurrence) {
        return dataSource.findByDomainId(
                occurrence.id()
                        .value())
                .flatMap(dataSource::refreshClaimed)
                .invoke(record -> {
                    record.setName(
                            occurrence.name()
                                    .value());
                    reconcileDays(record, occurrence);
                })
                .flatMap(dataSource::persistAndFlush);
    }
    private static void reconcileDays(EventOccurrenceTableRecord record, EventOccurrence occurrence) {
        final var desiredIds = occurrence.days()
                .stream()
                .map(EventDay::id)
                .map(EventDay.Id::value)
                .collect(Collectors.toSet());
        record.getDays()
                .removeIf(not(day -> desiredIds.contains(day.getDomainId())));
        final var existing = record.getDays()
                .stream()
                .collect(Collectors.toMap(EventDayTableRecord::getDomainId, Function.identity()));
        IntStream.range(
                0,
                occurrence.days()
                        .size())
                .forEach(position -> {
                    final var day = occurrence.days()
                            .get(position);
                    Optional.ofNullable(
                            existing.get(
                                    day.id()
                                            .value()))
                            .ifPresentOrElse(
                                    target -> EventOccurrenceMapper.copyDay(
                                            target,
                                            day,
                                            position),
                                    () -> record.getDays()
                                            .add(
                                                    EventOccurrenceMapper.copyDay(
                                                            new EventDayTableRecord()
                                                                    .setOccurrence(record),
                                                            day,
                                                            position)));
                });
        record.getDays()
                .sort(Comparator.comparingInt(EventDayTableRecord::getPosition));
    }
    private static Revisioned toRevisioned(EventOccurrenceTableRecord record) {
        return new Revisioned(EventOccurrenceMapper.toDomain(record), new Revision(record.getVersion()));
    }
}
