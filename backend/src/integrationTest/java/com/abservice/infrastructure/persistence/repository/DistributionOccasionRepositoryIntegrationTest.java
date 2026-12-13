package com.abservice.infrastructure.persistence.repository;

import static org.assertj.core.api.Assertions.assertThat;

import com.abservice.domain.model.aggregate.album.Album;
import com.abservice.domain.exception.EntityNotFoundException;
import com.abservice.domain.model.vo.time.BusinessDateTime;
import com.abservice.application.service.album.DeleteAlbumService;
import com.abservice.application.service.album.DeleteAlbumInput;
import com.abservice.domain.model.aggregate.distribution.DistributionLine;
import com.abservice.domain.model.aggregate.distribution.DistributionOccasion;
import com.abservice.domain.model.vo.album.AlbumTitle;
import com.abservice.domain.model.vo.credit.ArtistCredit;
import com.abservice.domain.model.vo.distribution.AcquisitionMethod;
import com.abservice.domain.model.vo.distribution.DistributionContext;
import com.abservice.domain.model.vo.distribution.DistributionPeriod;
import com.abservice.domain.model.vo.distribution.DistributionPrice;
import com.abservice.domain.model.vo.distribution.DistributionStatus;
import com.abservice.domain.model.vo.markup.MarkupContent;
import com.abservice.domain.model.vo.time.BusinessDate;
import com.abservice.domain.repository.distribution.DistributionOccasionRepository;
import com.abservice.domain.repository.distribution.DistributionOccasionRepository.Revision;
import com.abservice.domain.repository.distribution.DistributionOccasionRepository.Revisioned;
import com.abservice.test.CleanDatabase;
import io.quarkus.hibernate.reactive.panache.Panache;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.vertx.RunOnVertxContext;
import io.quarkus.test.vertx.UniAsserter;
import io.quarkus.vertx.core.runtime.context.VertxContextSafetyToggle;
import io.smallrye.common.vertx.VertxContext;
import io.smallrye.mutiny.Uni;
import io.vertx.core.Vertx;
import jakarta.inject.Inject;
import jakarta.persistence.OptimisticLockException;
import java.time.LocalDate;
import org.hibernate.exception.ConstraintViolationException;
import java.util.Currency;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

@QuarkusTest
@ExtendWith(CleanDatabase.class)
class DistributionOccasionRepositoryIntegrationTest {
    @Inject
    private DistributionOccasionRepository repository;
    @Inject
    private AlbumRepositoryImpl albums;
    @Inject
    private Vertx vertx;
    @Inject
    private DeleteAlbumService deleteAlbum;

    @Test
    @RunOnVertxContext
    @DisplayName("別トランザクションで未定・無料・小数通貨と明細順を復元する")
    void restoresDraftAndPrices(UniAsserter asserter) {
        final var a = album("A");
        final var b = album("B");
        final var c = album("C");
        final var d = album("D");
        final var original = draft()
                .addAlbum(
                        a.id(),
                        null,
                        null)
                .addAlbum(
                        b.id(),
                        price(0, "JPY"),
                        method())
                .addAlbum(
                        c.id(),
                        price(1234, "USD"),
                        method())
                .addAlbum(
                        d.id(),
                        price(1234, "KWD"),
                        method());
        asserter.execute(
                () -> Panache.withTransaction(
                        () -> albums.saveAll(
                                List.of(
                                        a,
                                        b,
                                        c,
                                        d))));
        asserter.execute(() -> repository.insert(original));
        asserter.assertThat(() -> repository.findByIdWithRevision(original.id()), found -> {
            assertThat(found).isNotNull();
            assertThat(snapshot(found.occasion()))
                    .isEqualTo(snapshot(original));
        });
        asserter.assertNull(() -> repository.findByIdWithRevision(DistributionOccasion.Id.generate()));
    }

    @Test
    @RunOnVertxContext
    @DisplayName("明細だけの訂正で親の世代が進み、他明細・別機会・作品は維持される")
    void advancesParentRevisionForLineOnlyEdit(UniAsserter asserter) {
        final var a = album("A");
        final var b = album("B");
        final var original = draft()
                .addAlbum(
                        a.id(),
                        price(500, "JPY"),
                        method())
                .addAlbum(
                        b.id(),
                        price(700, "JPY"),
                        method())
                .confirm();
        final var other = draft()
                .addAlbum(
                        a.id(),
                        price(200, "JPY"),
                        method());
        final var saved = new AtomicReference<Revisioned>();
        asserter.execute(() -> Panache.withTransaction(() -> albums.saveAll(List.of(a, b))));
        asserter.execute(
                () -> repository.insert(original)
                        .invoke(saved::set));
        asserter.execute(() -> repository.insert(other));
        asserter.assertThat(
                () -> Panache.withTransaction(
                        () -> repository.findByIdWithRevision(original.id())
                                .flatMap(
                                        loaded -> repository.update(
                                                loaded.occasion()
                                                        .correctLine(
                                                                original.lines()
                                                                        .getFirst()
                                                                        .id(),
                                                                price(600, "JPY"),
                                                                method()),
                                                saved.get()
                                                        .revision()))),
                updated -> {
                    assertThat(
                            updated.revision()
                                    .value() > saved.get()
                                            .revision()
                                            .value())
                            .isTrue();
                    saved.set(updated);
                });
        asserter.assertThat(() -> repository.findByIdWithRevision(original.id()), found -> {
            assertThat(found.revision())
                    .isEqualTo(
                            saved.get()
                                    .revision());
            assertThat(
                    found.occasion()
                            .lines()
                            .getFirst()
                            .price()
                            .amount())
                    .isEqualTo(600);
            assertThat(
                    found.occasion()
                            .lines()
                            .getFirst()
                            .id())
                    .isEqualTo(
                            original.lines()
                                    .getFirst()
                                    .id());
            assertThat(
                    lineSnapshot(
                            found.occasion()
                                    .lines()
                                    .getLast()))
                    .isEqualTo(
                            lineSnapshot(
                                    original.lines()
                                            .getLast()));
        });
        asserter.assertThat(
                () -> repository.findByIdWithRevision(other.id()),
                found -> assertThat(snapshot(found.occasion()))
                        .isEqualTo(snapshot(other)));
        asserter.assertThat(() -> Panache.withSession(() -> albums.findById(a.id())), found -> {
            assertThat(found.releaseDate())
                    .isEqualTo(a.releaseDate());
            assertThat(found.basePrice())
                    .isEqualTo(a.basePrice());
        });
    }

    @Test
    @RunOnVertxContext
    @DisplayName("古い世代からの取消を拒み、最新の訂正を保持する")
    void rejectsStaleCancellation(UniAsserter asserter) {
        final var a = album("A");
        final var original = draft()
                .addAlbum(
                        a.id(),
                        price(500, "JPY"),
                        method())
                .confirm();
        final var initial = new AtomicReference<Revisioned>();
        final var latest = new AtomicReference<Revisioned>();
        asserter.execute(() -> Panache.withTransaction(() -> albums.save(a)));
        asserter.execute(
                () -> repository.insert(original)
                        .invoke(initial::set));
        asserter.execute(
                () -> repository.update(
                        original.correctLine(
                                original.lines()
                                        .getFirst()
                                        .id(),
                                price(800, "JPY"),
                                method()),
                        initial.get()
                                .revision())
                        .invoke(latest::set));
        asserter.assertFailedWith(
                () -> repository.update(
                        original.cancel(),
                        initial.get()
                                .revision()),
                OptimisticLockException.class);
        asserter.assertThat(() -> repository.findByIdWithRevision(original.id()), found -> {
            assertThat(found.revision())
                    .isEqualTo(
                            latest.get()
                                    .revision());
            assertThat(snapshot(found.occasion()))
                    .isEqualTo(
                            snapshot(
                                    latest.get()
                                            .occasion()));
        });
        asserter.execute(
                () -> repository.update(
                        latest.get()
                                .occasion()
                                .cancel(),
                        latest.get()
                                .revision()));
        asserter.assertThat(() -> repository.findByIdWithRevision(original.id()), found -> {
            assertThat(
                    found.occasion()
                            .status())
                    .isEqualTo(new DistributionStatus.Cancelled());
            assertThat(
                    found.occasion()
                            .lines()
                            .getFirst()
                            .id())
                    .isEqualTo(
                            latest.get()
                                    .occasion()
                                    .lines()
                                    .getFirst()
                                    .id());
        });
    }

    @Test
    @RunOnVertxContext
    @DisplayName("確定後の構成訂正と同じ作品の再追加を一意制約に反せず保存する")
    void reconcilesConfirmedComposition(UniAsserter asserter) {
        final var a = album("A");
        final var b = album("B");
        final var original = draft()
                .addAlbum(
                        a.id(),
                        price(500, "JPY"),
                        method())
                .addAlbum(
                        b.id(),
                        price(700, "JPY"),
                        method())
                .confirm();
        final var replaced = original.removeLine(
                original.lines()
                        .getFirst()
                        .id())
                .addAlbum(
                        a.id(),
                        price(800, "JPY"),
                        method());
        final var saved = new AtomicReference<Revisioned>();
        asserter.execute(() -> Panache.withTransaction(() -> albums.saveAll(List.of(a, b))));
        asserter.execute(
                () -> repository.insert(original)
                        .invoke(saved::set));
        asserter.execute(
                () -> repository.update(
                        replaced,
                        saved.get()
                                .revision()));
        asserter.assertThat(() -> repository.findByIdWithRevision(original.id()), found -> {
            assertThat(snapshot(found.occasion()))
                    .isEqualTo(snapshot(replaced));
            assertThat(
                    found.occasion()
                            .lines()
                            .getFirst()
                            .id())
                    .isEqualTo(
                            original.lines()
                                    .getLast()
                                    .id());
            assertThat(
                    found.occasion()
                            .lines()
                            .getLast()
                            .id())
                    .isNotEqualTo(
                            original.lines()
                                    .getFirst()
                                    .id());
        });
    }

    @Test
    @RunOnVertxContext
    @DisplayName("存在しない作品への訂正を拒否し、元の明細と世代を維持する")
    void rollsBackWholeOccasion(UniAsserter asserter) {
        final var a = album("A");
        final var original = draft()
                .addAlbum(
                        a.id(),
                        price(500, "JPY"),
                        method());
        final var invalidReference = original.removeLine(
                original.lines()
                        .getFirst()
                        .id())
                .addAlbum(
                        Album.Id.generate(),
                        price(600, "JPY"),
                        method());
        final var saved = new AtomicReference<Revisioned>();
        asserter.execute(() -> Panache.withTransaction(() -> albums.save(a)));
        asserter.execute(
                () -> repository.insert(original)
                        .invoke(saved::set));
        asserter.assertFailedWith(
                () -> repository.update(
                        invalidReference,
                        saved.get()
                                .revision()),
                EntityNotFoundException.class);
        asserter.assertThat(() -> repository.findByIdWithRevision(original.id()), found -> {
            assertThat(found.revision())
                    .isEqualTo(
                            saved.get()
                                    .revision());
            assertThat(snapshot(found.occasion()))
                    .isEqualTo(snapshot(original));
        });
    }

    @Test
    @RunOnVertxContext
    @DisplayName("独立した同時トランザクションで別明細を編集しても一方だけが保存される")
    void rejectsOneConcurrentWriter(UniAsserter asserter) {
        final var a = album("A");
        final var b = album("B");
        final var original = draft()
                .addAlbum(
                        a.id(),
                        price(500, "JPY"),
                        method())
                .addAlbum(
                        b.id(),
                        price(700, "JPY"),
                        method());
        final var first = original.correctLine(
                original.lines()
                        .getFirst()
                        .id(),
                price(600, "JPY"),
                method());
        final var second = original.correctLine(
                original.lines()
                        .getLast()
                        .id(),
                price(800, "JPY"),
                method());
        final var saved = new AtomicReference<Revisioned>();
        final var winner = new AtomicReference<Revisioned>();
        asserter.execute(() -> Panache.withTransaction(() -> albums.saveAll(List.of(a, b))));
        asserter.execute(
                () -> repository.insert(original)
                        .invoke(saved::set));
        asserter.assertThat(
                () -> Uni.combine()
                        .all()
                        .unis(
                                independent(
                                        () -> tryUpdate(
                                                first,
                                                saved.get()
                                                        .revision())),
                                independent(
                                        () -> tryUpdate(
                                                second,
                                                saved.get()
                                                        .revision())))
                        .asTuple(),
                results -> {
                    assertThat(results.getItem1().isPresent())
                            .isNotEqualTo(results.getItem2().isPresent());
                    winner.set(results.getItem1().or(results::getItem2).orElseThrow());
                });
        asserter.assertThat(
                () -> repository.findByIdWithRevision(original.id()),
                found -> {
                    assertThat(snapshot(found.occasion()))
                            .isEqualTo(snapshot(winner.get().occasion()));
                    assertThat(found.revision())
                            .isEqualTo(winner.get().revision());
                });
    }

    @Test
    @RunOnVertxContext
    @DisplayName("空の草案を保存でき、同じIDの新規登録で上書きしない")
    void insertsEmptyDraftWithoutUpsert(UniAsserter asserter) {
        final var original = draft();
        final var saved = new AtomicReference<Revisioned>();
        asserter.execute(
                () -> repository.insert(original)
                        .invoke(saved::set));
        asserter.assertFailedWith(() -> repository.insert(original.cancel()), ConstraintViolationException.class);
        asserter.assertThat(() -> repository.findByIdWithRevision(original.id()), found -> {
            assertThat(snapshot(found.occasion()))
                    .isEqualTo(snapshot(original));
            assertThat(found.revision())
                    .isEqualTo(saved.get().revision());
        });
        asserter.assertFailedWith(() -> repository.update(draft(), new Revision(0)), OptimisticLockException.class);
    }

    @Test
    @RunOnVertxContext
    @DisplayName("通常の作品削除で全状態の明細を残して参照と世代を更新し、再削除は何も変えない")
    void deletionInvalidatesAllOccasionsAndPreservesConditions(UniAsserter asserter) {
        final var a = album("Deleted sample");
        final var b = album("Remaining sample");
        final var original = draft()
                .addAlbum(
                        a.id(),
                        price(500, "JPY"),
                        method())
                .addAlbum(
                        b.id(),
                        price(700, "JPY"),
                        method());
        final var saved = new AtomicReference<Revisioned>();
        final var lost = new AtomicReference<Revisioned>();
        asserter.execute(() -> Panache.withTransaction(() -> albums.saveAll(List.of(a, b))));
        asserter.execute(
                () -> repository.insert(original.confirm())
                        .invoke(saved::set));
        final var cancelled = draft()
                .addAlbum(
                        a.id(),
                        price(300, "JPY"),
                        method())
                .cancel();
        final var incomplete = draft()
                .addAlbum(
                        a.id(),
                        null,
                        null);
        asserter.execute(() -> repository.insert(cancelled));
        asserter.execute(() -> repository.insert(incomplete));
        asserter.execute(() -> deleteAlbum.execute(new DeleteAlbumInput(a.id().value())));
        asserter.assertNull(() -> albums.findById(a.id()));
        asserter.assertThat(() -> repository.findByIdWithRevision(original.id()), found -> {
            lost.set(found);
            assertThat(found.revision())
                    .isNotEqualTo(saved.get().revision());
            assertThat(found.occasion().status()).isInstanceOf(DistributionStatus.Confirmed.class);
            final var first = found.occasion().lines().getFirst();
            assertThat(first.hasActiveAlbumReference()).isFalse();
            assertThat(first.albumReferenceLostAt()).isNotNull();
            assertThat(snapshot(found.occasion()))
                    .isEqualTo(
                            snapshot(
                                    original.confirm().loseAlbumReference(a.id(), first.albumReferenceLostAt())));
            assertThat(found.occasion().lines().getLast().hasActiveAlbumReference()).isTrue();
        });
        asserter.assertThat(() -> repository.findByIdWithRevision(cancelled.id()), found -> {
            assertThat(found.occasion().status()).isInstanceOf(DistributionStatus.Cancelled.class);
            assertThat(found.occasion().lines().getFirst().hasActiveAlbumReference()).isFalse();
            assertThat(found.occasion().lines().getFirst().price())
                    .isEqualTo(price(300, "JPY"));
        });
        asserter.assertThat(() -> repository.findByIdWithRevision(incomplete.id()), found -> {
            assertThat(found.occasion().status()).isInstanceOf(DistributionStatus.Draft.class);
            assertThat(found.occasion().lines().getFirst().hasActiveAlbumReference()).isFalse();
            assertThat(found.occasion().lines().getFirst().price()).isNull();
        });
        asserter.assertFailedWith(
                () -> repository.update(original.confirm(), saved.get().revision()),
                OptimisticLockException.class);
        asserter.execute(() -> deleteAlbum.execute(new DeleteAlbumInput(a.id().value())));
        asserter.assertThat(() -> repository.findByIdWithRevision(original.id()), found -> {
            assertThat(found.revision())
                    .isEqualTo(lost.get().revision());
            assertThat(snapshot(found.occasion()))
                    .isEqualTo(snapshot(lost.get().occasion()));
        });
        asserter.execute(
                () -> repository.update(
                        lost.get().occasion().changeContext(
                                new DistributionContext(
                                        "Corrected sample",
                                        "Online",
                                        "",
                                        "")),
                        lost.get().revision()));
        asserter.assertThat(
                () -> repository.findByIdWithRevision(original.id()),
                found -> assertThat(found.occasion().lines().getFirst().albumReferenceLostAt())
                        .isEqualTo(lost.get().occasion().lines().getFirst().albumReferenceLostAt()));
    }

    @Test
    @RunOnVertxContext
    @DisplayName("削除トランザクション失敗は作品・参照・条件・世代をまとめて復元する")
    void rollsBackDeletionWithReferences(UniAsserter asserter) {
        final var a = album("Rollback sample");
        final var original = draft()
                .addAlbum(
                        a.id(),
                        price(500, "JPY"),
                        method())
                .confirm();
        final var saved = new AtomicReference<Revisioned>();
        asserter.execute(() -> Panache.withTransaction(() -> albums.save(a)));
        asserter.execute(
                () -> repository.insert(original)
                        .invoke(saved::set));
        asserter.assertFailedWith(
                () -> Panache.withTransaction(() -> deleteAndFail(a.id())),
                IllegalStateException.class);
        asserter.assertThat(() -> albums.findById(a.id()), found -> assertThat(found).isNotNull());
        asserter.assertThat(() -> repository.findByIdWithRevision(original.id()), found -> {
            assertThat(snapshot(found.occasion()))
                    .isEqualTo(snapshot(original));
            assertThat(found.revision())
                    .isEqualTo(saved.get().revision());
        });
    }

    @Test
    @RunOnVertxContext
    @DisplayName("独立した作品削除と明細訂正が競合しても削除後に有効参照を残さない")
    void concurrentDeletionAndCorrectionCannotRestoreReference(UniAsserter asserter) {
        final var a = album("Concurrent sample");
        final var original = draft()
                .addAlbum(
                        a.id(),
                        price(500, "JPY"),
                        method());
        final var corrected = original.correctLine(
                original.lines().getFirst().id(),
                price(600, "JPY"),
                method());
        final var saved = new AtomicReference<Revisioned>();
        final var edited = new AtomicReference<Boolean>();
        asserter.execute(() -> Panache.withTransaction(() -> albums.save(a)));
        asserter.execute(
                () -> repository.insert(original)
                        .invoke(saved::set));
        asserter.execute(
                () -> Uni.combine().all().unis(
                        independent(() -> deleteAlbum.execute(new DeleteAlbumInput(a.id().value()))),
                        independent(
                                () -> repository.update(corrected, saved.get().revision())
                                        .replaceWith(true)
                                        .onFailure(OptimisticLockException.class)
                                        .recoverWithItem(false)
                                        .invoke(edited::set)))
                        .asTuple());
        asserter.assertNull(() -> albums.findById(a.id()));
        asserter.assertThat(() -> repository.findByIdWithRevision(original.id()), found -> {
            assertThat(found.occasion().lines().getFirst().hasActiveAlbumReference()).isFalse();
            assertThat(found.occasion().lines().getFirst().price())
                    .isEqualTo(
                            price(
                                    edited.get()
                                            ? 600
                                            : 500,
                                    "JPY"));
        });
    }

    private Uni<Void> deleteAndFail(Album.Id id) {
        return deleteAlbum.execute(new DeleteAlbumInput(id.value()))
                .chain(DistributionOccasionRepositoryIntegrationTest::syntheticRollback);
    }

    private static Uni<Void> syntheticRollback() {
        return Uni.createFrom().failure(new IllegalStateException("Synthetic rollback"));
    }

    private Uni<Optional<Revisioned>> tryUpdate(DistributionOccasion occasion, Revision expected) {
        return repository.update(occasion, expected)
                .map(Optional::of)
                .onFailure(OptimisticLockException.class)
                .recoverWithItem(Optional.empty());
    }

    @SuppressWarnings("PMD.ForbiddenUnusedLambdaParameter") // VERTX-CALLBACK: Void通知は値を持たず、処理は新しい文脈で開始する
    private <T> Uni<T> independent(Supplier<Uni<T>> operation) {
        return Uni.createFrom()
                .emitter(emitter -> {
                    final var context = VertxContext.createNewDuplicatedContext(vertx.getOrCreateContext());
                    VertxContextSafetyToggle.setContextSafe(context, true);
                    context.runOnContext(
                            _ -> operation.get()
                                    .subscribe()
                                    .with(emitter::complete, emitter::fail));
                });
    }

    @Test
    @RunOnVertxContext
    @DisplayName("未指定・片側未指定・同日・複数日の期間を別トランザクションで復元する")
    void restoresOptionalAndBoundedPeriods(UniAsserter asserter) {
        final var first = BusinessDate.of(
                2026,
                3,
                30);
        final var last = BusinessDate.of(
                2026,
                4,
                5);
        List.of(
                DistributionPeriod.unspecified(),
                new DistributionPeriod(first, null),
                new DistributionPeriod(null, last),
                new DistributionPeriod(first, first),
                new DistributionPeriod(first, last)).forEach(period -> {
                    final var original = draft().changeContext(contextWithPeriod(period));
                    asserter.execute(() -> repository.insert(original));
                    asserter.assertThat(
                            () -> repository.findByIdWithRevision(original.id()),
                            found -> assertThat(found.occasion().context().period())
                                    .isEqualTo(period));
                });
    }

    @Test
    @RunOnVertxContext
    @DisplayName("期間だけの訂正も世代を進め、古い期間の上書きを拒否し、取消後も期間を保持する")
    void periodCorrectionUsesAggregateRevisionAndSurvivesCancellation(UniAsserter asserter) {
        final var a = album("Period sample");
        final var original = draft()
                .addAlbum(
                        a.id(),
                        price(500, "JPY"),
                        method())
                .confirm();
        final var other = draft()
                .addAlbum(
                        a.id(),
                        price(700, "JPY"),
                        method());
        final var originalVersion = new AtomicReference<Revisioned>();
        final var correctedVersion = new AtomicReference<Revisioned>();
        final var period = new DistributionPeriod(BusinessDate.of(
                2025,
                12,
                30),
                BusinessDate.of(
                        2026,
                        1,
                        5));
        asserter.execute(() -> Panache.withTransaction(() -> albums.save(a)));
        asserter.execute(
                () -> repository.insert(original)
                        .invoke(originalVersion::set));
        asserter.execute(() -> repository.insert(other));
        asserter.execute(
                () -> repository
                        .update(original.changeContext(contextWithPeriod(period)), originalVersion.get().revision())
                        .invoke(correctedVersion::set));
        asserter.assertThat(() -> repository.findByIdWithRevision(original.id()), found -> {
            assertThat(found.revision())
                    .isEqualTo(correctedVersion.get().revision())
                    .isNotEqualTo(originalVersion.get().revision());
            assertThat(found.occasion().context().period())
                    .isEqualTo(period);
            assertThat(found.occasion().status())
                    .isEqualTo(original.status());
            assertThat(snapshot(found.occasion()))
                    .isEqualTo(snapshot(original.changeContext(contextWithPeriod(period))));
        });
        asserter.assertFailedWith(
                () -> repository.update(original, originalVersion.get().revision()),
                OptimisticLockException.class);
        asserter.assertThat(
                () -> repository.findByIdWithRevision(other.id()),
                found -> assertThat(snapshot(found.occasion()))
                        .isEqualTo(snapshot(other)));
        asserter.assertThat(
                () -> albums.findById(a.id()),
                found -> assertThat(found.releaseDate())
                        .isEqualTo(a.releaseDate()));
        asserter.execute(
                () -> repository.update(correctedVersion.get().occasion().cancel(), correctedVersion.get().revision()));
        asserter.assertThat(() -> repository.findByIdWithRevision(original.id()), found -> {
            assertThat(found.occasion().status()).isInstanceOf(DistributionStatus.Cancelled.class);
            assertThat(found.occasion().context().period())
                    .isEqualTo(period);
        });
    }

    @Test
    @RunOnVertxContext
    @DisplayName("期間列を省略した既存形式を未指定として読み、逆転期間はDBでも拒否する")
    void legacyShapeAndDatabaseConstraint(UniAsserter asserter) {
        final var id = DistributionOccasion.Id.generate();
        asserter.execute(
                () -> Panache.withTransaction(
                        () -> Panache.getSession()
                                .flatMap(
                                        session -> session.createNativeMutationQuery(
                                                """
                                                                    INSERT INTO distribution_occasion
                                                        (
                                                                domain_id,
                                                                name,
                                                                channel,
                                                                distributor,
                                                                region,
                                                                status)
                                                                    VALUES (
                                                                            :id,
                                                                            'Legacy sample',
                                                                            'Online',
                                                                            '',
                                                                            '',
                                                                            'DRAFT')
                                                                    """)
                                                .setParameter("id", id.value()).executeUpdate())));
        asserter.assertThat(
                () -> repository.findByIdWithRevision(id),
                found -> assertThat(found.occasion().context().period())
                        .isEqualTo(DistributionPeriod.unspecified()));
        asserter.assertFailedWith(
                () -> Panache.withTransaction(
                        () -> Panache.getSession()
                                .flatMap(
                                        session -> session.createNativeMutationQuery(
                                                """
                                                        UPDATE distribution_occasion
                                                        SET starts_on=DATE '2026-04-05', ends_on=DATE '2026-03-30'
                                                        WHERE domain_id=:id
                                                        """)
                                                .setParameter("id", id.value()).executeUpdate())),
                ConstraintViolationException.class);
        asserter.assertThat(
                () -> repository.findByIdWithRevision(id),
                found -> assertThat(found.occasion().context().period())
                        .isEqualTo(DistributionPeriod.unspecified()));
    }

    @Test
    @RunOnVertxContext
    @DisplayName("指定済みの両端を未指定へ訂正すると保存済みの日付も消える")
    void clearsPreviouslyStoredPeriod(UniAsserter asserter) {
        final var original = draft().changeContext(
                contextWithPeriod(
                        new DistributionPeriod(BusinessDate.of(
                                2026,
                                3,
                                30),
                                BusinessDate.of(
                                        2026,
                                        4,
                                        5))));
        asserter.execute(
                () -> repository.insert(original)
                        .flatMap(
                                saved -> repository.update(
                                        original.changeContext(contextWithPeriod(DistributionPeriod.unspecified())),
                                        saved.revision())));
        asserter.assertThat(
                () -> repository.findByIdWithRevision(original.id()),
                found -> assertThat(found.occasion().context().period())
                        .isEqualTo(DistributionPeriod.unspecified()));
    }

    private static DistributionContext contextWithPeriod(DistributionPeriod period) {
        return new DistributionContext(
                "Synthetic occasion",
                "Online",
                "",
                "",
                period);
    }

    private static Album album(String title) {
        return Album.create(
                new AlbumTitle(title),
                BusinessDate.of(
                        LocalDate.of(
                                2026,
                                1,
                                1)),
                ArtistCredit.of("Synthetic Artist"),
                MarkupContent.EMPTY,
                null,
                null,
                null,
                null,
                null,
                null);
    }

    private static DistributionOccasion draft() {
        return DistributionOccasion.create(
                new DistributionContext(
                        "Synthetic occasion",
                        "Online",
                        "",
                        ""));
    }

    private static DistributionPrice price(int amount, String currency) {
        return new DistributionPrice(amount, Currency.getInstance(currency));
    }

    private static AcquisitionMethod method() {
        return new AcquisitionMethod("Synthetic pickup instructions");
    }

    private static OccasionSnapshot snapshot(DistributionOccasion occasion) {
        return new OccasionSnapshot(
                occasion.id(),
                occasion.context(),
                occasion.status(),
                occasion.lines()
                        .stream()
                        .map(DistributionOccasionRepositoryIntegrationTest::lineSnapshot)
                        .toList());
    }

    private static LineSnapshot lineSnapshot(DistributionLine line) {
        return new LineSnapshot(
                line.id(),
                line.albumId(),
                line.price(),
                line.acquisitionMethod(),
                line.albumReferenceLostAt());
    }

    private record OccasionSnapshot(
            DistributionOccasion.Id id,
            DistributionContext context,
            DistributionStatus status,
            List<LineSnapshot> lines) {
    }

    private record LineSnapshot(
            DistributionLine.Id id,
            Album.Id albumId,
            DistributionPrice price,
            AcquisitionMethod method,
            BusinessDateTime lostAt) {
    }
}
