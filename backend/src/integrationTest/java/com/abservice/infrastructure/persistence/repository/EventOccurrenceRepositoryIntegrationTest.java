package com.abservice.infrastructure.persistence.repository;

import static org.assertj.core.api.Assertions.assertThat;
import com.abservice.domain.model.aggregate.event.EventOccurrence;
import com.abservice.domain.model.aggregate.event.EventDay;
import com.abservice.domain.model.vo.event.EventName;
import com.abservice.domain.model.vo.event.EventLocation;
import com.abservice.domain.model.vo.event.DayParticipation;
import com.abservice.domain.model.vo.event.DeclineReason;
import com.abservice.domain.model.vo.time.BusinessDate;
import com.abservice.domain.repository.event.EventOccurrenceRepository;
import com.abservice.domain.repository.event.EventOccurrenceRepository.Revision;
import com.abservice.domain.repository.event.EventOccurrenceRepository.Revisioned;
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
import java.util.List;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;
import org.hibernate.exception.ConstraintViolationException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

@QuarkusTest
@ExtendWith(CleanDatabase.class)
class EventOccurrenceRepositoryIntegrationTest {
    @Inject
    private EventOccurrenceRepository repository;
    @Inject
    private Vertx vertx;

    @Test
    @RunOnVertxContext
    void correctsAndClearsLocationWithoutChangingEventDays(UniAsserter asserter) {
        final var domestic = new EventLocation(
                "JP",
                "北海道",
                "釧路市");
        final var overseas = new EventLocation(
                "IE",
                "County Clare",
                "Ennis");
        final var original = twoDays().changeLocation(domestic);
        final var saved = new AtomicReference<Revisioned>();
        final var corrected = original.changeLocation(overseas)
                .rename(new EventName("Corrected"))
                .addDay(null);
        asserter.execute(
                () -> repository.insert(original)
                        .invoke(saved::set));
        asserter.assertThat(
                () -> repository.findByIdWithRevision(original.id()),
                found -> assertThat(found.occurrence().location()).isEqualTo(domestic));
        asserter.execute(() -> repository.update(corrected, saved.get().revision()));
        asserter.assertFailedWith(
                () -> repository.update(original.changeLocation(null), saved.get().revision()),
                OptimisticLockException.class);
        asserter.assertThat(
                () -> repository.findByIdWithRevision(original.id()).invoke(saved::set),
                found -> {
                    assertThat(found.occurrence().location()).isEqualTo(overseas);
                    assertThat(snapshot(found.occurrence())).isEqualTo(snapshot(corrected));
                });
        asserter.execute(() -> repository.update(corrected.changeLocation(null), saved.get().revision()));
        asserter.assertThat(
                () -> repository.findByIdWithRevision(original.id()),
                found -> {
                    assertThat(found.occurrence().location()).isNull();
                    assertThat(found.occurrence().days()).containsExactlyElementsOf(corrected.days());
                });
    }

    @Test
    @RunOnVertxContext
    void restoresAllStatesAndUnknownDatesInOrder(UniAsserter asserter) {
        final var states = List.of(
                new DayParticipation.None(),
                new DayParticipation.Considering(),
                new DayParticipation.Applying(),
                new DayParticipation.Applied(),
                new DayParticipation.Selected(),
                new DayParticipation.Confirmed("Synthetic A-01"),
                new DayParticipation.Declined(DeclineReason.NOT_SELECTED),
                new DayParticipation.Declined(DeclineReason.CANCELLED_BY_USER),
                new DayParticipation.Declined(DeclineReason.EVENT_CANCELLED));
        final var days = states.stream()
                .map(
                        state -> EventDay.reconstruct(
                                EventDay.Id.generate(),
                                null,
                                state,
                                true))
                .toList();
        final var original = EventOccurrence.reconstruct(
                EventOccurrence.Id.generate(),
                new EventName("Synthetic event"),
                null,
                days);
        asserter.execute(() -> repository.insert(original));
        asserter.assertThat(
                () -> repository.findByIdWithRevision(original.id()),
                found -> assertThat(snapshot(found.occurrence()))
                        .isEqualTo(snapshot(original)));
        asserter.assertNull(() -> repository.findByIdWithRevision(EventOccurrence.Id.generate()));
    }

    @Test
    @RunOnVertxContext
    void retainsIdentitiesAndOtherDaysDuringCorrections(UniAsserter asserter) {
        final var original = twoDays();
        final var other = twoDays();
        final var saved = new AtomicReference<Revisioned>();
        final var latest = new AtomicReference<Revisioned>();
        final var corrected = original.rename(new EventName("Corrected synthetic event"))
                .correctDay(
                        original.days()
                                .getFirst()
                                .id(),
                        date(1),
                        new DayParticipation.Confirmed("Synthetic B-02"),
                        true);
        asserter.execute(
                () -> repository.insert(original)
                        .invoke(saved::set));
        asserter.execute(() -> repository.insert(other));
        asserter.execute(
                () -> Panache.withTransaction(
                        () -> repository.findByIdWithRevision(original.id())
                                .flatMap(loaded -> repository.update(corrected, loaded.revision()))
                                .invoke(latest::set)));
        asserter.assertThat(() -> repository.findByIdWithRevision(original.id()), found -> {
            assertThat(snapshot(found.occurrence()))
                    .isEqualTo(snapshot(corrected));
            assertThat(found.revision())
                    .isEqualTo(
                            latest.get()
                                    .revision());
            assertThat(
                    found.revision()
                            .value())
                    .isGreaterThan(
                            saved.get()
                                    .revision()
                                    .value());
            assertThat(
                    daySnapshot(
                            found.occurrence()
                                    .days()
                                    .getLast()))
                    .isEqualTo(
                            daySnapshot(
                                    original.days()
                                            .getLast()));
        });
        asserter.assertThat(
                () -> repository.findByIdWithRevision(other.id()),
                found -> assertThat(snapshot(found.occurrence()))
                        .isEqualTo(snapshot(other)));
    }

    @Test
    @RunOnVertxContext
    void dayOnlyEditAdvancesRevisionAndRejectsStaleOtherDay(UniAsserter asserter) {
        final var original = twoDays();
        final var saved = new AtomicReference<Revisioned>();
        final var latest = new AtomicReference<Revisioned>();
        final var corrected = original.correctDay(
                original.days()
                        .getFirst()
                        .id(),
                date(1),
                new DayParticipation.Selected(),
                true);
        asserter.execute(
                () -> repository.insert(original)
                        .invoke(saved::set));
        asserter.execute(
                () -> repository.update(
                        corrected,
                        saved.get()
                                .revision())
                        .invoke(latest::set));
        asserter.assertFailedWith(
                () -> repository.update(
                        original.correctDay(
                                original.days()
                                        .getLast()
                                        .id(),
                                date(2),
                                new DayParticipation.Applied(),
                                false),
                        saved.get()
                                .revision()),
                OptimisticLockException.class);
        asserter.assertThat(() -> repository.findByIdWithRevision(original.id()), found -> {
            assertThat(snapshot(found.occurrence()))
                    .isEqualTo(snapshot(corrected));
            assertThat(
                    found.revision()
                            .value())
                    .isGreaterThan(
                            saved.get()
                                    .revision()
                                    .value());
            assertThat(found.revision())
                    .isEqualTo(
                            latest.get()
                                    .revision());
        });
        asserter.assertFailedWith(() -> repository.update(twoDays(), new Revision(0)), OptimisticLockException.class);
    }

    @Test
    @RunOnVertxContext
    void clearsSupersededPlacementAndReasonAndRetainsDeclinedDay(UniAsserter asserter) {
        final var original = twoDays();
        final var confirmed = original.correctDay(
                original.days()
                        .getFirst()
                        .id(),
                date(1),
                new DayParticipation.Confirmed("Synthetic C-03"),
                true);
        final var declined = confirmed.correctDay(
                original.days()
                        .getFirst()
                        .id(),
                date(1),
                new DayParticipation.Declined(DeclineReason.CANCELLED_BY_USER),
                true);
        final var reset = declined.correctDay(
                original.days()
                        .getFirst()
                        .id(),
                null,
                new DayParticipation.None(),
                false);
        final var saved = new AtomicReference<Revisioned>();
        asserter.execute(
                () -> repository.insert(confirmed)
                        .invoke(saved::set));
        asserter.execute(
                () -> repository.update(
                        declined,
                        saved.get()
                                .revision())
                        .invoke(saved::set));
        asserter.assertThat(
                () -> repository.findByIdWithRevision(original.id()),
                found -> assertThat(snapshot(found.occurrence()))
                        .isEqualTo(snapshot(declined)));
        asserter.execute(
                () -> repository.update(
                        reset,
                        saved.get()
                                .revision()));
        asserter.assertThat(
                () -> repository.findByIdWithRevision(original.id()),
                found -> assertThat(snapshot(found.occurrence()))
                        .isEqualTo(snapshot(reset)));
    }

    @Test
    @RunOnVertxContext
    void insertsEmptyOccurrenceWithoutUpsert(UniAsserter asserter) {
        final var original = EventOccurrence.create(new EventName("Synthetic empty event"));
        final var saved = new AtomicReference<Revisioned>();
        asserter.execute(
                () -> repository.insert(original)
                        .invoke(saved::set));
        asserter.assertFailedWith(
                () -> repository.insert(original.rename(new EventName("Duplicate"))),
                ConstraintViolationException.class);
        asserter.assertThat(() -> repository.findByIdWithRevision(original.id()), found -> {
            assertThat(snapshot(found.occurrence()))
                    .isEqualTo(snapshot(original));
            assertThat(found.revision())
                    .isEqualTo(
                            saved.get()
                                    .revision());
        });
    }

    @Test
    @RunOnVertxContext
    void savesDateSwapDayOrderAndNewDayAtomically(UniAsserter asserter) {
        final var source = twoDays();
        final var original = source.correctDay(
                source.days()
                        .getFirst()
                        .id(),
                date(1),
                new DayParticipation.Applied(),
                true);
        final var a = original.days()
                .getFirst();
        final var b = original.days()
                .getLast();
        final var swapped = EventOccurrence.reconstruct(
                original.id(),
                original.name(),
                null,
                List.of(
                        EventDay.reconstruct(
                                b.id(),
                                date(1),
                                b.participation(),
                                b.listingRequested()),
                        EventDay.reconstruct(
                                a.id(),
                                date(2),
                                a.participation(),
                                a.listingRequested())))
                .addDay(null);
        asserter.assertThat(
                () -> repository.insert(original)
                        .flatMap(saved -> repository.update(swapped, saved.revision())),
                updated -> assertThat(snapshot(updated.occurrence()))
                        .isEqualTo(snapshot(swapped)));
        asserter.assertThat(
                () -> repository.findByIdWithRevision(original.id()),
                found -> assertThat(snapshot(found.occurrence()))
                        .isEqualTo(snapshot(swapped)));
    }

    @Test
    @RunOnVertxContext
    void childConstraintFailureRollsBackNameDaysAndRevision(UniAsserter asserter) {
        final var original = twoDays();
        final var other = twoDays();
        final var saved = new AtomicReference<Revisioned>();
        final var colliding = EventOccurrence.reconstruct(
                original.id(),
                new EventName("Must roll back"),
                null,
                List.of(
                        original.days()
                                .getFirst(),
                        original.days()
                                .getLast(),
                        EventDay.reconstruct(
                                other.days()
                                        .getLast()
                                        .id(),
                                date(3),
                                other.days()
                                        .getLast()
                                        .participation(),
                                true)));
        asserter.execute(
                () -> repository.insert(original)
                        .invoke(saved::set));
        asserter.execute(() -> repository.insert(other));
        asserter.assertFailedWith(
                () -> repository.update(
                        colliding,
                        saved.get()
                                .revision()),
                ConstraintViolationException.class);
        asserter.assertThat(() -> repository.findByIdWithRevision(original.id()), found -> {
            assertThat(snapshot(found.occurrence()))
                    .isEqualTo(snapshot(original));
            assertThat(found.revision())
                    .isEqualTo(
                            saved.get()
                                    .revision());
        });
        asserter.assertThat(
                () -> repository.findByIdWithRevision(other.id()),
                found -> assertThat(snapshot(found.occurrence()))
                        .isEqualTo(snapshot(other)));
        asserter.execute(
                () -> repository.update(
                        original.rename(new EventName("Retry after rollback")),
                        saved.get()
                                .revision()));
    }

    @Test
    @RunOnVertxContext
    void outerFailureRollsBackAlreadyFlushedAggregate(UniAsserter asserter) {
        final var original = twoDays();
        final var saved = new AtomicReference<Revisioned>();
        asserter.execute(
                () -> repository.insert(original)
                        .invoke(saved::set));
        asserter.assertFailedWith(
                () -> Panache.withTransaction(
                        () -> repository.update(
                                original.rename(new EventName("Must roll back"))
                                        .addDay(null),
                                saved.get()
                                        .revision())
                                .chain(EventOccurrenceRepositoryIntegrationTest::syntheticFailure)),
                IllegalStateException.class);
        asserter.assertThat(() -> repository.findByIdWithRevision(original.id()), found -> {
            assertThat(snapshot(found.occurrence()))
                    .isEqualTo(snapshot(original));
            assertThat(found.revision())
                    .isEqualTo(
                            saved.get()
                                    .revision());
        });
    }

    @Test
    @RunOnVertxContext
    void independentConcurrentDayEditsHaveOneWinner(UniAsserter asserter) {
        final var original = twoDays();
        final var first = original.correctDay(
                original.days()
                        .getFirst()
                        .id(),
                date(1),
                new DayParticipation.Confirmed("Synthetic D-04"),
                true);
        final var second = original.correctDay(
                original.days()
                        .getLast()
                        .id(),
                date(2),
                new DayParticipation.Applied(),
                false);
        final var saved = new AtomicReference<Revisioned>();
        final var winner = new AtomicReference<Revisioned>();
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
                result -> {
                    assertThat(
                            result.getItem1()
                                    .isPresent())
                            .isNotEqualTo(
                                    result.getItem2()
                                            .isPresent());
                    winner.set(
                            result.getItem1()
                                    .or(result::getItem2)
                                    .orElseThrow());
                });
        asserter.assertThat(() -> repository.findByIdWithRevision(original.id()), found -> {
            assertThat(snapshot(found.occurrence()))
                    .isEqualTo(
                            snapshot(
                                    winner.get()
                                            .occurrence()));
            assertThat(found.revision())
                    .isEqualTo(
                            winner.get()
                                    .revision());
        });
    }

    @Test
    @RunOnVertxContext
    void rejectsMissingSavedDayEvenAtCurrentRevision(UniAsserter asserter) {
        rejectMissingSavedDays(false, asserter);
    }

    @Test
    @RunOnVertxContext
    void rejectsOmittingAllSavedDaysEvenAtCurrentRevision(UniAsserter asserter) {
        rejectMissingSavedDays(true, asserter);
    }

    private void rejectMissingSavedDays(boolean omitAll, UniAsserter asserter) {
        final var original = twoDays();
        final var saved = new AtomicReference<Revisioned>();
        final var missingDays = EventOccurrence.reconstruct(
                original.id(),
                new EventName("Must remain unchanged"),
                null,
                omitAll
                        ? List.of()
                        : List.of(
                                original.days()
                                        .getFirst()));
        asserter.execute(
                () -> repository.insert(original)
                        .invoke(saved::set));
        asserter.assertFailedWith(
                () -> repository.update(
                        missingDays,
                        saved.get()
                                .revision()),
                IllegalArgumentException.class);
        asserter.assertThat(() -> repository.findByIdWithRevision(original.id()), found -> {
            assertThat(snapshot(found.occurrence()))
                    .isEqualTo(snapshot(original));
            assertThat(found.revision())
                    .isEqualTo(
                            saved.get()
                                    .revision());
        });
        asserter.execute(
                () -> repository.update(
                        original.rename(new EventName("Valid correction")),
                        saved.get()
                                .revision()));
    }

    @Test
    @RunOnVertxContext
    void recoveredInvalidUpdateInOuterTransactionKeepsRevision(UniAsserter asserter) {
        final var original = twoDays();
        final var saved = new AtomicReference<Revisioned>();
        final var missingDays = EventOccurrence.reconstruct(
                original.id(),
                new EventName("Must remain unchanged"),
                null,
                List.of());
        asserter.execute(() -> repository.insert(original).invoke(saved::set));
        asserter.assertEquals(
                () -> Panache.withTransaction(
                        () -> repository.update(missingDays, saved.get().revision())
                                .replaceWith(false)
                                .onFailure(IllegalArgumentException.class).recoverWithItem(true)),
                true);
        asserter.assertThat(() -> repository.findByIdWithRevision(original.id()), found -> {
            assertThat(snapshot(found.occurrence())).isEqualTo(snapshot(original));
            assertThat(found.revision()).isEqualTo(saved.get().revision());
        });
        asserter.execute(
                () -> repository.update(
                        original.rename(new EventName("Valid correction after recovered failure")),
                        saved.get().revision()));
    }

    private static Uni<Void> syntheticFailure() {
        return Uni.createFrom()
                .failure(new IllegalStateException("Synthetic rollback"));
    }
    private Uni<Optional<Revisioned>> tryUpdate(EventOccurrence occurrence, Revision expected) {
        return repository.update(occurrence, expected)
                .map(Optional::of)
                .onFailure(OptimisticLockException.class)
                .recoverWithItem(Optional.empty());
    }
    @SuppressWarnings("PMD.ForbiddenUnusedLambdaParameter") // VERTX-CALLBACK: Void notification has no value; start in
                                                            // an independent context.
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
    private static BusinessDate date(int day) {
        return BusinessDate.of(
                2026,
                4,
                day);
    }
    private static EventOccurrence twoDays() {
        final var original = EventOccurrence.create(new EventName("Synthetic event"))
                .addDay(null)
                .addDay(date(2));
        return original.correctDay(
                original.days()
                        .getFirst()
                        .id(),
                null,
                new DayParticipation.Applied(),
                true)
                .correctDay(
                        original.days()
                                .getLast()
                                .id(),
                        date(2),
                        new DayParticipation.Declined(DeclineReason.NOT_SELECTED),
                        true);
    }
    private static OccurrenceSnapshot snapshot(EventOccurrence occurrence) {
        return new OccurrenceSnapshot(
                occurrence.id(),
                occurrence.name(),
                occurrence.days()
                        .stream()
                        .map(EventOccurrenceRepositoryIntegrationTest::daySnapshot)
                        .toList());
    }
    private static DaySnapshot daySnapshot(EventDay day) {
        return new DaySnapshot(
                day.id(),
                day.date(),
                day.participation(),
                day.listingRequested());
    }
    private record OccurrenceSnapshot(
            EventOccurrence.Id id,
            EventName name,
            List<DaySnapshot> days) {
    }
    private record DaySnapshot(
            EventDay.Id id,
            BusinessDate date,
            DayParticipation participation,
            boolean listingRequested) {
    }
}
