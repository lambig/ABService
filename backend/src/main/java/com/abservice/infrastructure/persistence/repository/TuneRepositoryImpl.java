package com.abservice.infrastructure.persistence.repository;
import static java.util.function.Predicate.not;
import java.util.Map;
import com.abservice.domain.model.aggregate.tune.TuneSynonyms;
import com.abservice.domain.exception.BusinessRuleViolationException;

import com.abservice.infrastructure.persistence.entity.TuneTableRecord;
import com.abservice.domain.exception.ValidationException;
import com.abservice.domain.model.aggregate.tune.TuneScore;
import org.jspecify.annotations.Nullable;
import jakarta.persistence.OptimisticLockException;
import java.util.Objects;

import static com.abservice.lib.Iterables.toList;

import com.abservice.domain.model.aggregate.tune.Tune;
import com.abservice.domain.model.vo.tune.TuneKind;
import com.abservice.domain.model.vo.tune.TuneTitle;
import com.abservice.domain.repository.tune.TuneRepository;
import com.abservice.infrastructure.persistence.datasource.TuneDataSource;
import com.abservice.infrastructure.persistence.mapper.TuneMapper;
import io.smallrye.mutiny.Multi;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;

import java.util.List;
import java.util.Optional;

/**
 * TuneRepository実装
 *
 * <p>
 * Panacheを使用した非同期リポジトリ実装。
 * </p>
 */
@ApplicationScoped
public class TuneRepositoryImpl implements TuneRepository {

    private final TuneDataSource dataSource;

    public TuneRepositoryImpl(TuneDataSource dataSource) {
        this.dataSource = dataSource;
    }

    @Override
    public Uni<Boolean> setPublished(
            Tune.Id id,
            boolean published,
            @Nullable Integer revision) {
        return dataSource.claimEdit(id.value())
                .onItem().ifNotNull()
                .transformToUni(
                        entity -> publish(
                                entity,
                                published,
                                revision))
                .map(Objects::nonNull);
    }

    private Uni<TuneTableRecord> publish(
            TuneTableRecord entity,
            boolean published,
            @Nullable Integer revision) {
        return Objects.equals(revision, entity.getVersion())
                ? applyPublication(entity, published)
                : stale();
    }

    private Uni<TuneTableRecord> applyPublication(TuneTableRecord entity, boolean published) {
        TuneScore.validate(
                published
                        ? entity.getScoreAbc()
                        : null,
                published)
                .resolve(ValidationException::new);
        return dataSource.persistAndFlush(entity.setPublished(published));
    }

    private static <T> Uni<T> stale() {
        return Uni.createFrom().failure(new OptimisticLockException("Tune changed"));
    }

    @Override
    public Uni<Void> claimForDeletion(Tune.Id id) {
        return dataSource.claimEdit(id.value()).replaceWithVoid();
    }

    @Override
    public Uni<List<TuneNames>> claimForReference(List<String> ids) {
        return dataSource.claimReferences(ids)
                .map(
                        toList(
                                row -> new TuneNames(
                                        row.getDomainId(),
                                        Optional.ofNullable(row.getTitle())
                                                .orElseGet(dataSource::unnamedLabel),
                                        row.getSynonyms())));
    }

    @Override
    public Uni<Tune> insertWithScore(Tune tune, @Nullable String score, @Nullable Map<String, String> synonyms,
            @Nullable List<String> newSynonyms) {
        TuneScore.validate(score, false)
                .resolve(ValidationException::new);
        return dataSource.persistAndFlush(
                TuneMapper.toEntity(tune)
                        .setSynonyms(
                                TuneSynonyms.replace(
                                        Map.of(),
                                        synonyms,
                                        newSynonyms)
                                        .resolve(ValidationException::new))
                        .setScoreAbc(score))
                .map(TuneMapper::toDomain);
    }

    @Override
    public Uni<Tune> replaceWithScore(
            Tune tune,
            @Nullable String score,
            @Nullable Integer revision, @Nullable Map<String, String> synonyms, @Nullable List<String> newSynonyms) {
        final var replacement = TuneMapper.toEntity(tune);
        return dataSource.claimEdit(replacement.getDomainId())
                .onItem().ifNull().failWith(() -> new OptimisticLockException("Tune removed"))
                .flatMap(
                        current -> replace(
                                current,
                                replacement,
                                score,
                                revision,
                                synonyms,
                                newSynonyms))
                .map(TuneMapper::toDomain);
    }

    private Uni<TuneTableRecord> replace(TuneTableRecord current, TuneTableRecord replacement,
            @Nullable String score, @Nullable Integer revision, @Nullable Map<String, String> synonyms,
            @Nullable List<String> newSynonyms) {
        return Objects.equals(revision, current.getVersion())
                ? applySynonyms(
                        current,
                        replacement,
                        score,
                        TuneSynonyms.replace(
                                current.getSynonyms(),
                                synonyms,
                                newSynonyms)

                                .resolve(ValidationException::new))
                : stale();
    }

    private Uni<TuneTableRecord> applySynonyms(TuneTableRecord current, TuneTableRecord replacement,
            @Nullable String score, Map<String, String> names) {
        final var removed = current.getSynonyms().keySet().stream().filter(not(names::containsKey)).toList();
        return (removed.isEmpty()
                ? Uni.createFrom().item(0L)
                : dataSource.countSynonymUses(current.getDomainId(), removed))
                .flatMap(
                        count -> checkedEdit(
                                count,
                                current,
                                replacement,
                                score,
                                names));
    }

    private Uni<TuneTableRecord> checkedEdit(long count, TuneTableRecord current, TuneTableRecord replacement,
            @Nullable String score, Map<String, String> names) {
        return Boolean.logicalAnd(Objects.isNull(replacement.getTitle()), names.size() > 0)
                ? Uni.createFrom().failure(new BusinessRuleViolationException("無名曲に変更するには別名を明示的に削除してください"))
                : count > 0
                        ? Uni.createFrom().failure(new BusinessRuleViolationException("作品で使用中の別名は削除できません"))
                        : applyEdit(
                                current.setSynonyms(names),
                                replacement,
                                score);
    }

    private Uni<TuneTableRecord> applyEdit(TuneTableRecord current, TuneTableRecord replacement,
            @Nullable String score) {
        TuneScore.validate(score, current.isPublished())
                .resolve(ValidationException::new);
        return dataSource.persistAndFlush(
                copyFields(current, replacement)
                        .setScoreAbc(score));
    }

    @Override
    public Uni<Void> deleteAtRevision(Tune.Id id, @Nullable Integer revision) {
        return dataSource.delete(
                "domainId = ?1 and version = ?2",
                id.value(),
                revision)
                .flatMap(
                        count -> count == 0
                                ? existsById(id)
                                        .flatMap(
                                                found -> found
                                                        ? stale()
                                                        : Uni.createFrom().voidItem())
                                : Uni.createFrom().voidItem());
    }

    private static TuneTableRecord copyFields(TuneTableRecord current, TuneTableRecord replacement) {
        return current.setTitle(replacement.getTitle())
                .setTuneKind(replacement.getTuneKind())
                .setDefaultComposerCredit(replacement.getDefaultComposerCredit())
                .setDefaultArrangerCredit(replacement.getDefaultArrangerCredit())
                .setOriginalWorkTitle(replacement.getOriginalWorkTitle())
                .setOriginalWorkCredit(replacement.getOriginalWorkCredit())
                .setTuneType(replacement.getTuneType())
                .setDefaultKey(replacement.getDefaultKey())
                .setDefaultTempo(replacement.getDefaultTempo());
    }

    @Override
    public Uni<Tune> save(Tune aggregate) {
        final var entity = TuneMapper.toEntity(aggregate);
        return dataSource.find("domainId", entity.getDomainId()).firstResult()
                .onItem().ifNotNull().transformToUni(
                        existingEntity -> dataSource.persistAndFlush(
                                copyFields(existingEntity, entity)))
                .onItem().ifNull().switchTo(() -> dataSource.persistAndFlush(entity))
                .map(TuneMapper::toDomain);
    }

    @Override
    public Uni<List<Tune>> saveAll(Iterable<Tune> aggregates) {
        return Multi.createFrom().iterable(aggregates)
                .onItem().transformToUniAndConcatenate(this::save)
                .collect().asList();
    }

    @Override
    public Uni<Tune> findById(Tune.Id id) {
        return Optional.ofNullable(id)
                .map(List::of)
                .map(this::findAllById)
                .orElseGet(() -> Uni.createFrom().item(List.of()))
                .map(tunes -> tunes.stream().findFirst().orElse(null));
    }

    @Override
    public Uni<List<Tune>> findAllById(Iterable<Tune.Id> ids) {
        return Optional.ofNullable(ids)
                .map(toList(Tune.Id::value))
                .map(dataSource::findByIds)
                .orElseGet(() -> Uni.createFrom().item(List.of()))
                .map(toList(TuneMapper::toDomain));
    }

    @Override
    public Uni<List<Tune>> findAll() {
        return dataSource.listAll()
                .map(toList(TuneMapper::toDomain));
    }

    @Override
    public Uni<Void> delete(Tune aggregate) {
        return Optional.ofNullable(aggregate)
                .map(a -> deleteById(a.id()))
                .orElseGet(() -> Uni.createFrom().voidItem());
    }

    @Override
    public Uni<Void> deleteAll(Iterable<Tune> aggregates) {
        return Optional.ofNullable(aggregates)
                .map(toList(Tune::id))
                .map(this::deleteAllById)
                .orElseGet(() -> Uni.createFrom().voidItem());
    }

    @Override
    public Uni<Void> deleteById(Tune.Id id) {
        return Optional.ofNullable(id)
                .map(i -> dataSource.deleteByTuneId(i.value()).replaceWithVoid())
                .orElseGet(() -> Uni.createFrom().voidItem());
    }

    @Override
    public Uni<Void> deleteAllById(Iterable<Tune.Id> ids) {
        return Optional.ofNullable(ids)
                .map(toList(Tune.Id::value))
                .map(dataSource::deleteByTuneIds)
                .orElseGet(() -> Uni.createFrom().voidItem());
    }

    @Override
    public Uni<Boolean> existsById(Tune.Id id) {
        return Optional.ofNullable(id)
                .map(i -> dataSource.existsByTuneId(i.value()))
                .orElseGet(() -> Uni.createFrom().item(false));
    }

    @Override
    public Uni<Long> count() {
        return dataSource.count();
    }

    @Override
    public Uni<List<Tune>> findByTitle(TuneTitle title) {
        return Optional.ofNullable(title)
                .map(TuneTitle::value)
                .map(dataSource::findByTitle)
                .orElseGet(() -> Uni.createFrom().item(List.of()))
                .map(toList(TuneMapper::toDomain));
    }

    @Override
    public Uni<List<Tune>> findByTuneKind(TuneKind tuneKind) {
        return Optional.ofNullable(tuneKind)
                .map(TuneKind::name)
                .map(dataSource::findByTuneKind)
                .orElseGet(() -> Uni.createFrom().item(List.of()))
                .map(toList(TuneMapper::toDomain));
    }

    @Override
    public Uni<List<Tune>> findByTuneType(String tuneType) {
        return Optional.ofNullable(tuneType)
                .map(dataSource::findByTuneType)
                .orElseGet(() -> Uni.createFrom().item(List.of()))
                .map(toList(TuneMapper::toDomain));
    }

    @Override
    public Uni<List<Tune>> findByDefaultKey(String defaultKey) {
        return Optional.ofNullable(defaultKey)
                .map(dataSource::findByDefaultKey)
                .orElseGet(() -> Uni.createFrom().item(List.of()))
                .map(toList(TuneMapper::toDomain));
    }
}
