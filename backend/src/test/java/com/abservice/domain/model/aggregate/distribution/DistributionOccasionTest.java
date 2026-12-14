package com.abservice.domain.model.aggregate.distribution;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.abservice.domain.model.aggregate.album.Album;
import com.abservice.domain.model.vo.distribution.AcquisitionMethod;
import com.abservice.domain.model.vo.distribution.DistributionContext;
import com.abservice.domain.model.vo.distribution.DistributionPeriod;
import com.abservice.domain.model.vo.time.BusinessDate;
import com.abservice.domain.model.vo.distribution.DistributionPrice;
import com.abservice.domain.model.vo.distribution.DistributionStatus;
import java.util.ArrayList;
import java.time.Instant;
import com.abservice.domain.model.vo.time.BusinessDateTime;
import java.util.Currency;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

class DistributionOccasionTest {
    @Test
    @DisplayName("確定後の作品構成訂正は全明細の条件と継続する明細のIDを保つ")
    void confirmedCompositionCorrectionPreservesCompleteConditionsAndContinuingIds() {
        final var original = DistributionOccasion.create(CONTEXT)
                .addAlbum(
                        Album.Id.generate(),
                        PRICE,
                        METHOD)
                .addAlbum(
                        Album.Id.generate(),
                        PRICE,
                        METHOD)
                .confirm();
        final var retained = original.lines()
                .get(1);
        final var albumC = Album.Id.generate();
        final var corrected = original.removeLine(
                original.lines()
                        .getFirst()
                        .id())
                .addAlbum(
                        albumC,
                        PRICE,
                        METHOD);

        assertThat(corrected.status())
                .isInstanceOf(DistributionStatus.Confirmed.class);
        assertThat(corrected.id())
                .isEqualTo(original.id());
        assertThat(corrected.lines())
                .hasSize(2)
                .allMatch(DistributionLine::isComplete);
        assertThat(
                corrected.lines()
                        .getFirst())
                .isSameAs(retained);
        assertThat(
                corrected.lines()
                        .get(1)
                        .albumId())
                .isEqualTo(albumC);
        assertThat(original.lines())
                .hasSize(2);
    }

    @Test
    @DisplayName("作品削除は全状態で参照だけを失効させ、旧IDと条件および初回の失効日時を保持する")
    void albumDeletionPreservesConditionsInEveryState() {
        final var albumId = Album.Id.generate();
        final var draft = DistributionOccasion.create(CONTEXT)
                .addAlbum(
                        albumId,
                        PRICE,
                        METHOD);
        final var now = BusinessDateTime.of(Instant.parse("2026-04-01T00:00:00Z"));
        List.of(
                draft,
                draft.confirm(),
                draft.cancel()).forEach(original -> {
                    final var lost = original.loseAlbumReference(albumId, now);
                    final var line = lost.lines().getFirst();
                    assertThat(lost.id())
                            .isEqualTo(original.id());
                    assertThat(lost.status())
                            .isEqualTo(original.status());
                    assertThat(lost.context())
                            .isEqualTo(original.context());
                    assertThat(line.id())
                            .isEqualTo(original.lines().getFirst().id());
                    assertThat(line.albumId())
                            .isEqualTo(albumId);
                    assertThat(line.price())
                            .isEqualTo(PRICE);
                    assertThat(line.acquisitionMethod())
                            .isEqualTo(METHOD);
                    assertThat(line.isComplete()).isTrue();
                    assertThat(line.hasActiveAlbumReference()).isFalse();
                    assertThat(line.albumReferenceLostAt())
                            .isEqualTo(now);
                    assertThat(
                            lost.loseAlbumReference(
                                    albumId,
                                    BusinessDateTime.of(Instant.parse("2026-04-02T00:00:00Z"))).lines().getFirst())
                            .isSameAs(line);
                    assertThat(original.lines().getFirst().hasActiveAlbumReference()).isTrue();
                });
        final var lost = draft.loseAlbumReference(albumId, now);
        assertThat(
                lost.correctLine(
                        lost.lines().getFirst().id(),
                        new DistributionPrice(2000, Currency.getInstance("JPY")),
                        METHOD).lines().getFirst().albumReferenceLostAt())
                .isEqualTo(now);
    }

    private static final DistributionContext CONTEXT = new DistributionContext(
            "春の通販",
            "通販",
            "",
            "");
    private static final AcquisitionMethod METHOD = new AcquisitionMethod("通販ページから注文");
    private static final DistributionPrice PRICE = new DistributionPrice(1000, Currency.getInstance("JPY"));

    @Test
    @DisplayName("催事と記事なしで未確定の草案を作れる")
    void draftCanExistWithoutEventArticleOrCompleteLines() {
        final var draft = DistributionOccasion.create(CONTEXT);
        final var incomplete = draft.addAlbum(
                Album.Id.generate(),
                null,
                null);

        assertThat(draft.status())
                .isInstanceOf(DistributionStatus.Draft.class);
        assertThat(draft.lines())
                .isEmpty();
        assertThat(
                incomplete.lines()
                        .getFirst()
                        .isComplete())
                .isFalse();
        assertThatThrownBy(draft::confirm)
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(incomplete::confirm)
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("無料と未定額を区別して確定する")
    void explicitFreePriceCanBeConfirmedButUnknownPriceOrMethodCannot() {
        final var free = new DistributionPrice(0, Currency.getInstance("JPY"));
        final var complete = DistributionOccasion.create(CONTEXT)
                .addAlbum(
                        Album.Id.generate(),
                        free,
                        METHOD);
        final var missingPrice = DistributionOccasion.create(CONTEXT)
                .addAlbum(
                        Album.Id.generate(),
                        null,
                        METHOD);
        final var missingMethod = DistributionOccasion.create(CONTEXT)
                .addAlbum(
                        Album.Id.generate(),
                        free,
                        null);

        assertThat(
                complete.confirm()
                        .status())
                .isInstanceOf(DistributionStatus.Confirmed.class);
        assertThatThrownBy(missingPrice::confirm)
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(missingMethod::confirm)
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("訂正は識別子を保ち別作品と別機会へ波及しない")
    void correctionKeepsIdsAndDoesNotChangeOtherLinesOrOccasions() {
        final var albumA = Album.Id.generate();
        final var original = DistributionOccasion.create(CONTEXT)
                .addAlbum(
                        albumA,
                        PRICE,
                        METHOD)
                .addAlbum(
                        Album.Id.generate(),
                        PRICE,
                        METHOD)
                .addAlbum(
                        Album.Id.generate(),
                        PRICE,
                        METHOD)
                .confirm();
        final var other = DistributionOccasion.create(CONTEXT)
                .addAlbum(
                        albumA,
                        PRICE,
                        METHOD)
                .confirm();
        final var target = original.lines()
                .getFirst();
        final var correctedPrice = new DistributionPrice(800, Currency.getInstance("JPY"));
        final var corrected = original.correctLine(
                target.id(),
                correctedPrice,
                METHOD);

        assertThat(corrected.id())
                .isEqualTo(original.id());
        assertThat(corrected.status())
                .isEqualTo(original.status());
        assertThat(
                corrected.lines()
                        .getFirst()
                        .id())
                .isEqualTo(target.id());
        assertThat(
                corrected.lines()
                        .getFirst()
                        .albumId())
                .isEqualTo(albumA);
        assertThat(
                corrected.lines()
                        .getFirst()
                        .price())
                .isEqualTo(correctedPrice);
        assertThat(
                corrected.lines()
                        .get(1))
                .isSameAs(
                        original.lines()
                                .get(1));
        assertThat(
                corrected.lines()
                        .get(2))
                .isSameAs(
                        original.lines()
                                .get(2));
        assertThat(
                original.lines()
                        .getFirst()
                        .price())
                .isEqualTo(PRICE);
        assertThat(
                other.lines()
                        .getFirst()
                        .price())
                .isEqualTo(PRICE);
        assertThatThrownBy(
                () -> other.correctLine(
                        target.id(),
                        correctedPrice,
                        METHOD))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> other.removeLine(target.id()))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("同じ機会の作品重複を拒否する")
    void sameAlbumRequiresAnotherOccasion() {
        final var album = Album.Id.generate();
        final var original = DistributionOccasion.create(CONTEXT)
                .addAlbum(
                        album,
                        PRICE,
                        METHOD);

        assertThatThrownBy(
                () -> original.addAlbum(
                        album,
                        PRICE,
                        METHOD))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(
                DistributionOccasion.create(CONTEXT)
                        .addAlbum(
                                album,
                                PRICE,
                                METHOD)
                        .id())
                .isNotEqualTo(original.id());
    }

    @Test
    @DisplayName("確定後の訂正も全明細の完全性を守る")
    void confirmedCorrectionsCannotInvalidateWholeOccasion() {
        final var confirmed = DistributionOccasion.create(CONTEXT)
                .addAlbum(
                        Album.Id.generate(),
                        PRICE,
                        METHOD)
                .confirm();
        final var lineId = confirmed.lines()
                .getFirst()
                .id();

        assertThatThrownBy(
                () -> confirmed.correctLine(
                        lineId,
                        null,
                        METHOD))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(
                () -> confirmed.correctLine(
                        lineId,
                        PRICE,
                        null))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(
                () -> confirmed.addAlbum(
                        Album.Id.generate(),
                        null,
                        null))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> confirmed.removeLine(lineId))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(
                confirmed.confirm()
                        .lines())
                .containsExactlyElementsOf(confirmed.lines());
    }

    @Test
    @DisplayName("状態に応じて明細を削除する")
    void draftMayRemoveLastLineAndConfirmedMayRemoveOneOfSeveral() {
        final var draft = DistributionOccasion.create(CONTEXT)
                .addAlbum(
                        Album.Id.generate(),
                        null,
                        null);
        final var confirmed = DistributionOccasion.create(CONTEXT)
                .addAlbum(
                        Album.Id.generate(),
                        PRICE,
                        METHOD)
                .addAlbum(
                        Album.Id.generate(),
                        PRICE,
                        METHOD)
                .confirm();

        assertThat(
                draft.removeLine(
                        draft.lines()
                                .getFirst()
                                .id())
                        .lines())
                .isEmpty();
        assertThat(
                confirmed.removeLine(
                        confirmed.lines()
                                .getFirst()
                                .id())
                        .lines())
                .containsExactly(
                        confirmed.lines()
                                .get(1));
    }

    @Test
    @DisplayName("取消は明細を保持して後続編集を拒否する")
    void cancellationPreservesAllLinesAndPreventsAnyFurtherEditing() {
        final var original = DistributionOccasion.create(CONTEXT)
                .addAlbum(
                        Album.Id.generate(),
                        PRICE,
                        METHOD)
                .addAlbum(
                        Album.Id.generate(),
                        PRICE,
                        METHOD)
                .confirm();
        final var cancelled = original.cancel();
        final var lineId = cancelled.lines()
                .getFirst()
                .id();

        assertThat(cancelled.id())
                .isEqualTo(original.id());
        assertThat(cancelled.status())
                .isInstanceOf(DistributionStatus.Cancelled.class);
        assertThat(cancelled.lines())
                .containsExactlyElementsOf(original.lines());
        assertThat(
                cancelled.cancel()
                        .lines())
                .containsExactlyElementsOf(original.lines());
        assertThatThrownBy(cancelled::confirm)
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(
                () -> cancelled.correctLine(
                        lineId,
                        PRICE,
                        METHOD))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(
                () -> cancelled.addAlbum(
                        Album.Id.generate(),
                        PRICE,
                        METHOD))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> cancelled.removeLine(lineId))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> cancelled.changeContext(CONTEXT))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(
                DistributionOccasion.create(CONTEXT)
                        .cancel()
                        .lines())
                .isEmpty();
    }

    @Test
    @DisplayName("共通条件の訂正で識別子と明細を保つ")
    void commonConditionCorrectionKeepsIdentityAndLines() {
        final var original = DistributionOccasion.create(CONTEXT)
                .addAlbum(
                        Album.Id.generate(),
                        PRICE,
                        METHOD);
        final var correctedContext = new DistributionContext(
                "春の会場頒布",
                "会場直販",
                "サークル",
                "国内",
                new DistributionPeriod(BusinessDate.of(
                        2026,
                        3,
                        30),
                        BusinessDate.of(
                                2026,
                                4,
                                5)));
        final var corrected = original.changeContext(correctedContext);

        assertThat(corrected.id())
                .isEqualTo(original.id());
        assertThat(corrected.context())
                .isEqualTo(correctedContext);
        assertThat(corrected.lines())
                .containsExactlyElementsOf(original.lines());
        assertThat(original.context())
                .isEqualTo(CONTEXT);
    }

    @Test
    @DisplayName("再構成でも重複と確定条件を検証する")
    void reconstitutionChecksDuplicateIdsAlbumsAndConfirmedCompleteness() {
        final var line = DistributionLine.reconstruct(
                DistributionLine.Id.generate(),
                Album.Id.generate(),
                PRICE,
                METHOD);
        final var duplicateId = DistributionLine.reconstruct(
                line.id(),
                Album.Id.generate(),
                PRICE,
                METHOD);
        final var duplicateAlbum = DistributionLine.reconstruct(
                DistributionLine.Id.generate(),
                line.albumId(),
                PRICE,
                METHOD);
        final var incomplete = DistributionLine.reconstruct(
                line.id(),
                line.albumId(),
                null,
                METHOD);
        final var id = DistributionOccasion.Id.generate();

        assertThatThrownBy(
                () -> DistributionOccasion.reconstruct(
                        id,
                        null,
                        CONTEXT,
                        new DistributionStatus.Draft(),
                        List.of(line, duplicateId)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(
                () -> DistributionOccasion.reconstruct(
                        id,
                        null,
                        CONTEXT,
                        new DistributionStatus.Draft(),
                        List.of(line, duplicateAlbum)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(
                () -> DistributionOccasion.reconstruct(
                        id,
                        null,
                        CONTEXT,
                        new DistributionStatus.Confirmed(),
                        List.of(incomplete)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(
                () -> DistributionOccasion.reconstruct(
                        id,
                        null,
                        CONTEXT,
                        new DistributionStatus.Confirmed(),
                        List.of()))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("コレクションの外部変更で検証を迂回できない")
    @SuppressWarnings("PMD.ForbiddenMutableCollectionMutation") // MUTATION-TEST: 外部変更による検証迂回を試みる
    void reconstitutionAndReturnedCollectionsCannotBypassAggregateValidation() {
        final var line = DistributionLine.reconstruct(
                DistributionLine.Id.generate(),
                Album.Id.generate(),
                PRICE,
                METHOD);
        final var source = new ArrayList<>(List.of(line));
        final var restored = DistributionOccasion.reconstruct(
                DistributionOccasion.Id.generate(),
                null,
                CONTEXT,
                new DistributionStatus.Confirmed(),
                source);
        source.clear();

        assertThat(restored.lines())
                .containsExactly(line);
        assertThatThrownBy(
                () -> restored.lines()
                        .clear())
                .isInstanceOf(UnsupportedOperationException.class);
        assertThatThrownBy(
                () -> DistributionOccasion.reconstruct(
                        restored.id(),
                        null,
                        CONTEXT,
                        null,
                        List.of(line)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(
                () -> DistributionOccasion.reconstruct(
                        restored.id(),
                        null,
                        null,
                        restored.status(),
                        List.of(line)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(
                () -> DistributionOccasion.reconstruct(
                        null,
                        null,
                        CONTEXT,
                        restored.status(),
                        List.of(line)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(
                () -> DistributionOccasion.reconstruct(
                        restored.id(),
                        null,
                        CONTEXT,
                        restored.status(),
                        null))
                .isInstanceOf(IllegalArgumentException.class);
        source.add(null);
        assertThatThrownBy(
                () -> DistributionOccasion.reconstruct(
                        restored.id(),
                        null,
                        CONTEXT,
                        restored.status(),
                        source))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("明細の識別子と作品参照を必須にする")
    void lineRequiresItsOwnIdentityAndAnAlbum() {
        assertThatThrownBy(
                () -> DistributionLine.reconstruct(
                        null,
                        Album.Id.generate(),
                        null,
                        null))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(
                () -> DistributionLine.reconstruct(
                        DistributionLine.Id.generate(),
                        null,
                        null,
                        null))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(
                DistributionLine.Id.fromInput("invalid")
                        .errors())
                .isNotEmpty();
        assertThat(
                DistributionOccasion.Id.fromInput(null)
                        .errors())
                .isNotEmpty();
    }
}
