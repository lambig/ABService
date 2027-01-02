package com.abservice.infrastructure.persistence.repository;

import static com.abservice.lib.Iterables.toList;
import static java.util.function.Predicate.not;

import com.abservice.domain.model.aggregate.album.Album;
import com.abservice.domain.model.aggregate.album.ExternalAudio;
import com.abservice.domain.model.aggregate.album.Track;
import com.abservice.domain.model.aggregate.album.TrackTune;
import com.abservice.domain.model.aggregate.tune.Tune;
import com.abservice.domain.model.vo.album.TrackTitle;
import com.abservice.domain.model.vo.album.TrackTuneTitle;
import com.abservice.domain.model.vo.credit.Credit;
import com.abservice.domain.model.vo.link.Url;
import com.abservice.domain.repository.album.AlbumRepository;
import com.abservice.infrastructure.persistence.datasource.AlbumDataSource;
import com.abservice.infrastructure.persistence.entity.AlbumExternalAudioTableRecord;
import com.abservice.infrastructure.persistence.entity.AlbumTableRecord;
import com.abservice.infrastructure.persistence.entity.TrackTableRecord;
import com.abservice.infrastructure.persistence.entity.TrackTuneTableRecord;
import com.abservice.infrastructure.persistence.mapper.AlbumMapper;
import io.smallrye.mutiny.Multi;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * AlbumRepository実装
 *
 * <p>
 * Panacheを使用した非同期リポジトリ実装。
 * </p>
 */
@ApplicationScoped
public class AlbumRepositoryImpl implements AlbumRepository {

    private final AlbumDataSource dataSource;

    public AlbumRepositoryImpl(AlbumDataSource dataSource) {
        this.dataSource = dataSource;
    }

    @Override
    public Uni<Album> save(Album aggregate) {
        return saved(aggregate)
                .map(AlbumMapper::toDomain);
    }

    @Override
    public Uni<Revisioned> saveWithRevision(Album aggregate) {
        return saved(aggregate)
                .map(AlbumRepositoryImpl::toRevisioned);
    }

    private Uni<AlbumTableRecord> saved(Album aggregate) {
        final var entity = AlbumMapper.toEntity(aggregate);
        return dataSource.findByIdWithTracks(entity.getDomainId())
                .onItem().ifNotNull().transformToUni(
                        existingEntity -> updateExisting(
                                existingEntity,
                                entity,
                                aggregate))
                .onItem().ifNull().switchTo(
                        () -> dataSource.persistAlbumWithRelations(entity)
                                .flatMap(saved -> applyTrackTunes(saved, aggregate.tracks())));
    }

    private static Revisioned toRevisioned(AlbumTableRecord entity) {
        return new Revisioned(
                AlbumMapper.toDomain(entity),
                new Revision(entity.getVersion()));
    }

    /**
     * 既存の作品を、届いた状態へ書き戻す。
     *
     * <p>
     * <b>子だけが変わった保存でも版を進める</b>（#391）。トラックと外部音源は {@code mappedBy} の逆側で、増減しても
     * 親行は汚れない。保存の口が集約ルートに1つである以上、曲目だけを直した保存も作品の更新である。進めないと、
     * 2つのタブが別々のトラックを直した保存が競合にならず、後の保存が前の変更を全項目置換で消す。
     * </p>
     *
     * <p>
     * 進める手段は親の列を汚すこと。行が汚れなければ {@code @Version} も {@code @PreUpdate} も動かないため、
     * 更新日時をここで明示的に置く。
     * </p>
     */
    private Uni<AlbumTableRecord> updateExisting(
            AlbumTableRecord existingEntity,
            AlbumTableRecord entity,
            Album aggregate) {
        reconcileTracks(existingEntity, aggregate.tracks());
        reconcileExternalAudios(existingEntity, aggregate.externalAudios());
        return dataSource.persistAndFlush(
                existingEntity
                        .setUpdatedAt(Instant.now())
                        .setTitle(entity.getTitle())
                        .setReleaseDate(entity.getReleaseDate())
                        .setArtistDisplayName(entity.getArtistDisplayName())
                        .setArtistSortKey(entity.getArtistSortKey())
                        .setEventName(entity.getEventName())
                        .setEventDate(entity.getEventDate())
                        .setEventPlace(entity.getEventPlace())
                        .setEventSpaceNumber(entity.getEventSpaceNumber())
                        .setEventCircleName(entity.getEventCircleName())
                        .setEventNote(entity.getEventNote())
                        .setDescription(entity.getDescription())
                        .setDescriptionFormat(entity.getDescriptionFormat())
                        .setCatalogNumber(entity.getCatalogNumber())
                        .setIsdn(entity.getIsdn())
                        .setCoverImageKey(entity.getCoverImageKey())
                        .setBasePriceAmount(entity.getBasePriceAmount())
                        .setBasePriceCurrency(entity.getBasePriceCurrency())
                        .setOriginalWorkNote(entity.getOriginalWorkNote())
                        .setStoreLinks(entity.getStoreLinks())
                        .setPublishedAt(entity.getPublishedAt()))
                .flatMap(saved -> applyTrackTunes(saved, aggregate.tracks()));
    }

    /**
     * トラックの主キーが確定した後に、各トラックのチューン構成を反映する。
     *
     * <p>
     * チューン構成の複合IDはトラックIDを含むため、新規トラックでは flush 前に組み立てられない （{@code @MapsId}
     * は明示設定された複合IDを埋め直さないため、cascade に任せると null が insert
     * される）。トラックを永続化して主キーが確定してから反映する。
     * </p>
     *
     * @param album
     *            永続化済みのアルバムエンティティ（管理下）
     * @param desiredTracks
     *            アルバム集約が保持する望ましいトラック一覧
     * @return 反映後のアルバムエンティティ
     */
    private Uni<AlbumTableRecord> applyTrackTunes(AlbumTableRecord album, List<Track> desiredTracks) {
        final var existingByDomainId = album.getTracks().stream()
                .collect(Collectors.toMap(TrackTableRecord::getDomainId, Function.identity()));
        desiredTracks.forEach(
                track -> Optional.ofNullable(existingByDomainId.get(track.id().value()))
                        .ifPresent(entity -> reconcileTrackTunes(entity, track.tunes())));
        return dataSource.persistAndFlush(album);
    }

    /**
     * アルバムのトラック一覧を、既存行の内部ID・監査カラムを保ったまま反映する。
     *
     * <p>
     * {@code AlbumMapper.toEntity} を都度呼ぶと毎回新規エンティティが生成され、 {@code orphanRemoval}
     * により既存行が全削除・全件再insertされてしまう（#90）。 {@code domain_id}
     * で既存行を引き当てて差分のみ反映する（{@code AlbumArticleRepositoryImpl} の 入手経路の差分反映と同型）。
     * {@code orphanRemoval} 下ではコレクション参照そのものを差し替えることはできず（Hibernateが
     * dereferenceとして例外を送出する）、同一のコレクションインスタンスをインプレースで書き換える必要がある。
     * </p>
     *
     * @param album
     *            永続化済みのアルバムエンティティ（管理下）
     * @param desiredTracks
     *            アルバム集約が保持する望ましいトラック一覧
     */
    private static void reconcileTracks(AlbumTableRecord album, List<Track> desiredTracks) {
        final var existingByDomainId = album.getTracks().stream()
                .collect(Collectors.toMap(TrackTableRecord::getDomainId, Function.identity()));
        final var desiredIds = desiredTracks.stream()
                .map(t -> t.id().value())
                .collect(Collectors.toSet());

        album.getTracks().removeIf(not(e -> desiredIds.contains(e.getDomainId())));

        desiredTracks.forEach(
                track -> Optional.ofNullable(existingByDomainId.get(track.id().value()))
                        .ifPresentOrElse(
                                existing -> copyTrackScalarFields(existing, track),
                                () -> album.getTracks().add(AlbumMapper.trackToEntity(track, album))));
    }

    /**
     * アルバムの外部音源一覧を、既存行の内部ID・監査カラムを保ったまま反映する。
     *
     * <p>
     * 反映方針は {@link #reconcileTracks} と同じ（{@code domain_id} で引き当て、インプレースで差分反映）。
     * 表示順の入れ替えは既存行の {@code display_order} を書き換えるため、トランザクション内の中間状態で
     * 一意制約に触れる。テーブル側の制約を遅延検証にしてコミット時に判定する（{@code V32}）。
     * </p>
     *
     * @param album
     *            永続化済みのアルバムエンティティ（管理下）
     * @param desiredExternalAudios
     *            アルバム集約が保持する望ましい外部音源一覧
     */
    private static void reconcileExternalAudios(AlbumTableRecord album, List<ExternalAudio> desiredExternalAudios) {
        final var existingByDomainId = album.getExternalAudios().stream()
                .collect(Collectors.toMap(AlbumExternalAudioTableRecord::getDomainId, Function.identity()));
        final var desiredIds = desiredExternalAudios.stream()
                .map(a -> a.id().value())
                .collect(Collectors.toSet());

        album.getExternalAudios().removeIf(not(e -> desiredIds.contains(e.getDomainId())));

        desiredExternalAudios.forEach(
                externalAudio -> Optional.ofNullable(existingByDomainId.get(externalAudio.id().value()))
                        .ifPresentOrElse(
                                existing -> copyExternalAudioFields(existing, externalAudio),
                                () -> album.getExternalAudios()
                                        .add(AlbumMapper.externalAudioToEntity(externalAudio, album))));
    }

    private static void copyExternalAudioFields(AlbumExternalAudioTableRecord target, ExternalAudio source) {
        target.setDisplayOrder(source.displayOrder());
        target.setUrl(source.url().value().value());
    }

    private static void copyTrackScalarFields(TrackTableRecord target, Track source) {
        target.setTrackNo(source.trackNo());
        AlbumMapper.setTrackSection(target, source);
        /* 名は導出せず、入力されたタイトルだけを書く（#360）。落としたときは列もNULLへ戻す */
        target.setTitle(
                Optional.ofNullable(source.title())
                        .map(TrackTitle::value)
                        .orElse(null));
        Optional.ofNullable(source.artistCredit())
                .ifPresentOrElse(
                        ac -> target.setArtistDisplayName(ac.displayName().value())
                                .setArtistSortKey(ac.sortKey()),
                        () -> target.setArtistDisplayName(null)
                                .setArtistSortKey(null));
    }

    /**
     * トラック内のチューン構成一覧を、既存行の内部ID・監査カラムを保ったまま反映する。
     *
     * @param trackEntity
     *            永続化済みのトラックエンティティ（管理下）
     * @param desiredTunes
     *            トラックが保持する望ましいチューン構成一覧
     */
    private static void reconcileTrackTunes(TrackTableRecord trackEntity, List<TrackTune> desiredTunes) {
        final var existingBySeq = trackEntity.getTrackTunes().stream()
                .collect(Collectors.toMap(e -> e.getId().getSeq(), Function.identity()));
        final var desiredSeqs = desiredTunes.stream()
                .map(TrackTune::seq)
                .collect(Collectors.toSet());

        trackEntity.getTrackTunes().removeIf(not(e -> desiredSeqs.contains(e.getId().getSeq())));

        desiredTunes.forEach(
                tune -> Optional.ofNullable(existingBySeq.get(tune.seq()))
                        .ifPresentOrElse(
                                existing -> copyTrackTuneFields(existing, tune),
                                () -> trackEntity.getTrackTunes()
                                        .add(AlbumMapper.trackTuneToEntity(tune, trackEntity))));
    }

    private static void copyTrackTuneFields(TrackTuneTableRecord target, TrackTune source) {
        target.setSynonymId(source.synonymId()).setTuneId(
                Optional.ofNullable(source.tuneId())
                        .map(Tune.Id::value)
                        .orElse(null));
        target.setTuneTitle(
                Optional.ofNullable(source.tuneTitle())
                        .map(TrackTuneTitle::value)
                        .orElse(null));
        target.setComposerCreditOverride(
                Optional.ofNullable(source.composerCreditOverride())
                        .map(Credit::value)
                        .orElse(null));
        target.setArrangerCreditOverride(
                Optional.ofNullable(source.arrangerCreditOverride())
                        .map(Credit::value)
                        .orElse(null));
        target.setSourcePerformerCredit(
                Optional.ofNullable(source.sourcePerformerCredit())
                        .map(Credit::value)
                        .orElse(null));
        target.setLinkUrl(
                Optional.ofNullable(source.linkUrl())
                        .map(Url::value)
                        .orElse(null));
    }

    @Override
    public Uni<List<Album>> saveAll(Iterable<Album> aggregates) {
        return Multi.createFrom().iterable(aggregates)
                .onItem().transformToUniAndConcatenate(this::save)
                .collect().asList();
    }

    @Override
    public Uni<Album> findById(Album.Id id) {
        return Optional.ofNullable(id)
                .map(List::of)
                .map(this::findAllById)
                .orElseGet(() -> Uni.createFrom().item(List.of()))
                .map(albums -> albums.stream().findFirst().orElse(null));
    }

    @Override
    public Uni<Album> findByIdExclusively(Album.Id id) {
        return lockedEntity(id)
                .onItem().ifNotNull().transform(AlbumMapper::toDomain);
    }

    @Override
    public Uni<Revisioned> findByIdExclusivelyWithRevision(Album.Id id) {
        return lockedEntity(id)
                .onItem().ifNotNull().transform(AlbumRepositoryImpl::toRevisioned);
    }

    private Uni<AlbumTableRecord> lockedEntity(Album.Id id) {
        return Optional.ofNullable(id)
                .map(Album.Id::value)
                .map(this::lockedThenLoaded)
                .orElseGet(() -> Uni.createFrom().nullItem());
    }

    @Override
    public Uni<Boolean> existsTrackTuneReferencing(Tune.Id tuneId) {
        return Optional.ofNullable(tuneId)
                .map(Tune.Id::value)
                .map(dataSource::existsTrackTuneReferencing)
                .orElseGet(() -> Uni.createFrom().item(false));
    }

    private Uni<AlbumTableRecord> lockedThenLoaded(String domainId) {
        return dataSource.lockByDomainId(domainId)
                .onItem().ifNotNull().transformToUni(locked -> dataSource.findByIdWithTracks(locked.getDomainId()));
    }

    @Override
    public Uni<List<Album>> findAllById(Iterable<Album.Id> ids) {
        return Optional.ofNullable(ids)
                .map(toList(Album.Id::value))
                .map(dataSource::findByIdsWithTracks)
                .orElseGet(() -> Uni.createFrom().item(List.of()))
                .map(toList(AlbumMapper::toDomain));
    }

    @Override
    public Uni<List<Album>> findAll() {
        return dataSource.listAll()
                .map(toList(AlbumMapper::toDomain));
    }

    @Override
    public Uni<Void> delete(Album aggregate) {
        return Optional.ofNullable(aggregate)
                .map(a -> deleteById(a.id()))
                .orElseGet(() -> Uni.createFrom().voidItem());
    }

    @Override
    public Uni<Void> deleteAll(Iterable<Album> aggregates) {
        return Optional.ofNullable(aggregates)
                .map(toList(Album::id))
                .map(this::deleteAllById)
                .orElseGet(() -> Uni.createFrom().voidItem());
    }

    @Override
    public Uni<Void> deleteById(Album.Id id) {
        return Optional.ofNullable(id)
                .map(i -> dataSource.deleteByAlbumId(i.value()).replaceWithVoid())
                .orElseGet(() -> Uni.createFrom().voidItem());
    }

    @Override
    public Uni<Void> deleteAllById(Iterable<Album.Id> ids) {
        return Optional.ofNullable(ids)
                .map(toList(Album.Id::value))
                .map(dataSource::deleteByAlbumIds)
                .orElseGet(() -> Uni.createFrom().voidItem());
    }

    @Override
    public Uni<Boolean> existsById(Album.Id id) {
        return Optional.ofNullable(id)
                .map(i -> dataSource.existsByAlbumId(i.value()))
                .orElseGet(() -> Uni.createFrom().item(false));
    }

    @Override
    public Uni<Long> count() {
        return dataSource.count();
    }

}
