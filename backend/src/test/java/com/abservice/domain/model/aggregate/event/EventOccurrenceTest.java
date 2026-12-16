package com.abservice.domain.model.aggregate.event;

import static com.abservice.lib.Optionals.optionally;
import static java.util.stream.Collectors.toList;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.abservice.domain.model.vo.event.DayParticipation;
import com.abservice.domain.model.vo.event.DeclineReason;
import com.abservice.domain.model.vo.event.EventName;
import com.abservice.domain.model.vo.time.BusinessDate;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

class EventOccurrenceTest {
    private static final EventName NAME = new EventName("春の催事");
    private static final BusinessDate FIRST = BusinessDate.of(
            LocalDate.of(
                    2027,
                    4,
                    1));
    private static final BusinessDate SECOND = BusinessDate.of(
            LocalDate.of(
                    2027,
                    4,
                    2));

    @Test
    @DisplayName("同名かつ同日の開催回も独立した識別子を持つ")
    void sameNameAndDateDoNotMakeTwoOccurrencesIdentical() {
        final var first = EventOccurrence.create(NAME)
                .addDay(FIRST);
        final var second = EventOccurrence.create(NAME)
                .addDay(FIRST);
        assertThat(first.id())
                .isNotEqualTo(second.id());
        assertThat(first)
                .isNotEqualTo(second);
        assertThat(
                first.days()
                        .getFirst()
                        .id())
                .isNotEqualTo(
                        second.days()
                                .getFirst()
                                .id());
    }

    @Test
    @DisplayName("名称変更と後日の配置確定で開催回と開催日の識別子を維持する")
    void renameAndLaterPlacementPreserveIdentityAndOtherDays() {
        final var original = EventOccurrence.create(NAME)
                .addDay(FIRST)
                .addDay(SECOND);
        final var firstId = original.days()
                .getFirst()
                .id();
        final var applied = original.correctDay(
                firstId,
                FIRST,
                new DayParticipation.Applied(),
                true);
        final var selected = applied.correctDay(
                firstId,
                FIRST,
                new DayParticipation.Selected(),
                true);
        final var placed = selected.correctDay(
                firstId,
                FIRST,
                new DayParticipation.Confirmed("A-01"),
                true)
                .rename(new EventName("春の催事・正式名"));
        assertThat(placed.id())
                .isEqualTo(original.id());
        assertThat(
                placed.days()
                        .getFirst()
                        .id())
                .isEqualTo(firstId);
        assertThat(
                placed.days()
                        .getFirst()
                        .participation())
                .isEqualTo(new DayParticipation.Confirmed("A-01"));
        assertThat(
                placed.days()
                        .get(1))
                .isSameAs(
                        original.days()
                                .get(1));
        assertThat(
                original.days()
                        .getFirst()
                        .participation())
                .isInstanceOf(DayParticipation.None.class);
        assertThat(original.name())
                .isEqualTo(NAME);
    }

    @Test
    @DisplayName("一部落選の日と掲載希望を残し候補から除く")
    void partialSelectionKeepsDeclinedDayAndListingIntentWithoutListingIt() {
        final var original = EventOccurrence.create(NAME)
                .addDay(FIRST)
                .addDay(SECOND);
        final var firstId = original.days()
                .getFirst()
                .id();
        final var secondId = original.days()
                .get(1)
                .id();
        final var applied = original.correctDay(
                firstId,
                FIRST,
                new DayParticipation.Applied(),
                true)
                .correctDay(
                        secondId,
                        SECOND,
                        new DayParticipation.Applied(),
                        true);
        assertThat(applied.days())
                .allMatch(EventDay::isListingCandidate);
        final var decided = applied.correctDay(
                firstId,
                FIRST,
                new DayParticipation.Selected(),
                true)
                .correctDay(
                        secondId,
                        SECOND,
                        new DayParticipation.Declined(DeclineReason.NOT_SELECTED),
                        true);
        assertThat(decided.days())
                .hasSize(2);
        decided.days()
                .stream()
                .filter(EventDay::isListingCandidate)
                .map(EventDay::id)
                .collect(optionally(toList()))
                .ifPresent(ids -> assertThat(ids).containsExactly(firstId));
        assertThat(
                decided.days()
                        .get(1)
                        .id())
                .isEqualTo(secondId);
        assertThat(
                decided.days()
                        .get(1)
                        .listingRequested())
                .isTrue();
        assertThat(
                decided.days()
                        .get(1)
                        .participation())
                .isEqualTo(new DayParticipation.Declined(DeclineReason.NOT_SELECTED));
        final var withdrawn = decided.correctDay(
                firstId,
                FIRST,
                new DayParticipation.Declined(DeclineReason.CANCELLED_BY_USER),
                true);
        assertThat(withdrawn.days())
                .hasSize(2)
                .noneMatch(EventDay::isListingCandidate);
    }

    @Test
    @DisplayName("掲載候補には掲載希望と対象の参加状態の両方を必要とする")
    void listingRequiresBothIntentAndAnEligibleParticipationState() {
        final var original = EventOccurrence.create(NAME)
                .addDay(FIRST);
        final var id = original.days()
                .getFirst()
                .id();
        List.<DayParticipation>of(
                new DayParticipation.Applied(),
                new DayParticipation.Selected(),
                new DayParticipation.Confirmed("A-01"))
                .forEach(state -> {
                    assertThat(
                            original.correctDay(
                                    id,
                                    FIRST,
                                    state,
                                    true)
                                    .days()
                                    .getFirst()
                                    .isListingCandidate())
                            .isTrue();
                    assertThat(
                            original.correctDay(
                                    id,
                                    FIRST,
                                    state,
                                    false)
                                    .days()
                                    .getFirst()
                                    .isListingCandidate())
                            .isFalse();
                });
        List.<DayParticipation>of(
                new DayParticipation.None(),
                new DayParticipation.Considering(),
                new DayParticipation.Applying(),
                new DayParticipation.Declined(DeclineReason.NOT_SELECTED),
                new DayParticipation.Declined(DeclineReason.CANCELLED_BY_USER),
                new DayParticipation.Declined(DeclineReason.EVENT_CANCELLED))
                .forEach(
                        state -> assertThat(
                                original.correctDay(
                                        id,
                                        FIRST,
                                        state,
                                        true)
                                        .days()
                                        .getFirst()
                                        .isListingCandidate())
                                .isFalse());
    }

    @Test
    @DisplayName("日付未定の申込に同じ識別子のまま日付を補完する")
    void undatedApplicationCanBeDatedLaterWithoutInventingAnotherOccurrence() {
        final var original = EventOccurrence.create(NAME)
                .addDay(null)
                .addDay(null);
        final var firstId = original.days()
                .getFirst()
                .id();
        final var applied = original.correctDay(
                firstId,
                null,
                new DayParticipation.Applied(),
                true);
        assertThat(
                applied.days()
                        .getFirst()
                        .isListingCandidate())
                .isFalse();
        final var dated = applied.correctDay(
                firstId,
                FIRST,
                new DayParticipation.Applied(),
                true);
        assertThat(dated.id())
                .isEqualTo(original.id());
        assertThat(
                dated.days()
                        .getFirst()
                        .id())
                .isEqualTo(firstId);
        assertThat(
                dated.days()
                        .getFirst()
                        .isListingCandidate())
                .isTrue();
        assertThat(
                dated.days()
                        .get(1))
                .isSameAs(
                        original.days()
                                .get(1));
        assertThat(
                dated.correctDay(
                        firstId,
                        null,
                        new DayParticipation.Applied(),
                        true)
                        .days()
                        .getFirst()
                        .isListingCandidate())
                .isFalse();
    }

    @Test
    @DisplayName("別開催回の日を訂正できない")
    void anotherOccurrencesDayCannotBeCorrected() {
        final var first = EventOccurrence.create(NAME)
                .addDay(FIRST);
        final var otherId = EventOccurrence.create(NAME)
                .addDay(FIRST)
                .days()
                .getFirst()
                .id();
        assertThatThrownBy(
                () -> first.correctDay(
                        otherId,
                        SECOND,
                        new DayParticipation.Applied(),
                        true))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("does not belong");
        assertThat(
                first.days()
                        .getFirst()
                        .date())
                .isEqualTo(FIRST);
    }

    @Test
    @DisplayName("同じ開催回に確定日付の重複を認めない")
    void duplicateKnownDatesAreRejectedOnAdditionAndCorrection() {
        final var first = EventOccurrence.create(NAME)
                .addDay(FIRST);
        assertThatThrownBy(() -> first.addDay(FIRST))
                .isInstanceOf(IllegalArgumentException.class);
        final var withSecond = first.addDay(SECOND);
        assertThatThrownBy(
                () -> withSecond.correctDay(
                        withSecond.days()
                                .get(1)
                                .id(),
                        FIRST,
                        new DayParticipation.Applied(),
                        true))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(
                withSecond.days()
                        .get(1)
                        .date())
                .isEqualTo(SECOND);
    }

    @Test
    @DisplayName("復元時に識別子と日付の重複と必須値を検証する")
    void reconstructValidatesIdsDatesAndNullElements() {
        final var original = EventOccurrence.create(NAME)
                .addDay(FIRST);
        final var day = original.days()
                .getFirst();
        assertThatThrownBy(
                () -> EventOccurrence.reconstruct(
                        original.id(),
                        NAME,
                        null,
                        List.of(day, day)))
                .isInstanceOf(IllegalArgumentException.class);
        final var duplicateDate = EventDay
                .reconstruct(
                        EventDay.Id.generate(),
                        FIRST,
                        new DayParticipation.Applied(),
                        true);
        assertThatThrownBy(
                () -> EventOccurrence.reconstruct(
                        original.id(),
                        NAME,
                        null,
                        List.of(day, duplicateDate)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(
                () -> EventOccurrence.reconstruct(
                        original.id(),
                        NAME,
                        null,
                        Arrays.asList(day, null)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(
                () -> EventOccurrence.reconstruct(
                        null,
                        NAME,
                        null,
                        List.of(day)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(
                () -> EventOccurrence.reconstruct(
                        original.id(),
                        null,
                        null,
                        List.of(day)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(
                () -> EventOccurrence.reconstruct(
                        original.id(),
                        NAME,
                        null,
                        null))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(
                () -> EventDay.reconstruct(
                        null,
                        FIRST,
                        new DayParticipation.Applied(),
                        true))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(
                () -> EventDay.reconstruct(
                        day.id(),
                        FIRST,
                        null,
                        true))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("復元後は落選状態を保持し入力リストの変更から保護する")
    // why not immutable: mutate the caller-owned collection to verify defensive
    // copying.
    @SuppressWarnings("PMD.ForbiddenMutableCollectionMutation") // Mutate only the caller-owned input to verify
                                                                // defensive copying.
    void reconstructionPreservesDeclineAndDefensivelyCopiesDays() {
        final var day = EventDay.reconstruct(
                EventDay.Id.generate(),
                FIRST,
                new DayParticipation.Declined(DeclineReason.NOT_SELECTED),
                true);
        final var source = new ArrayList<>(List.of(day));
        final var occurrence = EventOccurrence.reconstruct(
                EventOccurrence.Id.generate(),
                NAME,
                null,
                source);
        source.clear();
        assertThat(occurrence.days())
                .containsExactly(day);
        assertThat(
                occurrence.days()
                        .getFirst()
                        .isListingCandidate())
                .isFalse();
        assertThatThrownBy(
                () -> occurrence.days()
                        .clear())
                .isInstanceOf(UnsupportedOperationException.class);
    }

    @Test
    @DisplayName("配置確定のスペース番号と辞退理由を必須とする")
    void placementAndDeclineReasonsCannotBeMissing() {
        List.of(
                "",
                " ",
                "\t")
                .forEach(
                        space -> assertThatThrownBy(() -> new DayParticipation.Confirmed(space))
                                .isInstanceOf(IllegalArgumentException.class));
        assertThatThrownBy(() -> new DayParticipation.Confirmed(null))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new DayParticipation.Declined(null))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("本人参加や作品登録なしで開催回を登録できる")
    void eventCanExistWithoutPersonalParticipationOrWorks() {
        final var event = EventOccurrence.create(NAME);
        assertThat(event.days())
                .isEmpty();
        final var scheduled = event.addDay(FIRST);
        assertThat(
                scheduled.days()
                        .getFirst()
                        .participation())
                .isInstanceOf(DayParticipation.None.class);
        assertThat(
                scheduled.days()
                        .getFirst()
                        .isListingCandidate())
                .isFalse();
    }

    @Test
    @DisplayName("識別子は不正値を拒否し文字列表現から復元できる")
    void identifiersRejectMalformedValuesAndPreserveRoundTrips() {
        final var event = EventOccurrence.Id.generate();
        final var day = EventDay.Id.generate();
        assertThat(new EventOccurrence.Id(event.value()))
                .isEqualTo(event);
        assertThat(new EventDay.Id(day.value()))
                .isEqualTo(day);
        assertThatThrownBy(() -> new EventOccurrence.Id("invalid"))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new EventDay.Id("invalid"))
                .isInstanceOf(IllegalArgumentException.class);
    }
}
