package com.abservice.domain.model.aggregate.album;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;

import com.abservice.domain.exception.BusinessRuleViolationException;
import com.abservice.domain.model.vo.album.AlbumTitle;
import com.abservice.domain.model.vo.album.CatalogNumber;
import com.abservice.domain.model.vo.album.Isdn;
import com.abservice.domain.model.vo.album.OriginalWorkNote;
import com.abservice.domain.model.vo.album.Price;
import com.abservice.domain.model.vo.album.Publication;
import com.abservice.domain.model.vo.album.TrackTitle;
import com.abservice.domain.model.vo.credit.ArtistCredit;
import com.abservice.domain.model.vo.asset.AssetKey;
import com.abservice.domain.model.vo.time.BusinessDate;
import com.abservice.domain.model.vo.time.BusinessDateTime;
import com.abservice.domain.model.vo.album.EventReleasedAt;
import com.abservice.domain.model.vo.audio.ExternalAudioUrl;
import com.abservice.domain.model.vo.markup.MarkupContent;
import com.abservice.lib.Result;

import java.time.Instant;

@DisplayName("Album集約のテスト")
class AlbumTest {

    private static final String FIRST_AUDIO_URL = "https://soundcloud.com/example/first";
    private static final String SECOND_AUDIO_URL = "https://soundcloud.com/example/second";

    @Nested
    @DisplayName("生成テスト")
    class CreateTest {

        @Test
        @DisplayName("正常な値で生成できること")
        void createWithValidValuesShouldSucceed() {
            // Arrange
            final var title = AlbumTitle.of("Test Album");
            final var releaseDate = BusinessDate.of(
                    2024,
                    1,
                    15);
            final var artistCredit = ArtistCredit.of("Test Artist");

            // Act
            final var album = Album.create(
                    title,
                    releaseDate,
                    artistCredit,
                    MarkupContent.EMPTY,
                    null,
                    null,
                    null,
                    null,
                    null,
                    null);

            // Assert
            assertThat(album).isNotNull();
            assertThat(album.id()).isNotNull();
            assertThat(album.title()).isEqualTo(title);
            assertThat(album.releaseDate()).isEqualTo(releaseDate);
            assertThat(album.artistCredit()).isEqualTo(artistCredit);
            assertThat(album.eventReleasedAt()).isNull();
            assertThat(album.catalogNumber()).isNull();
            assertThat(album.isdn()).isNull();
            assertThat(album.basePrice()).isNull();
            assertThat(album.getTracks().isEmpty()).isTrue();
            assertThat(album.isPublished()).isFalse();
            assertThat(album.publication()).isEqualTo(Publication.draft());
        }

        @Test
        @DisplayName("すべてのフィールドを指定して生成できること")
        void createWithAllFieldsShouldSucceed() {
            // Arrange
            final var title = AlbumTitle.of("Complete Album");
            final var releaseDate = BusinessDate.of(
                    2024,
                    5,
                    1);
            final var artistCredit = ArtistCredit.of("Full Artist");
            final var eventReleasedAt = EventReleasedAt.atEvent(
                    "Test Event",
                    2024,
                    5,
                    1);
            final var catalogNumber = CatalogNumber.of("CAT-001");
            // 278-4-000000-00-7: チェックデジット計算 sum=43 -> (10-(43%10))%10 = 7
            final var isdn = Isdn.of("2784000000007");
            final var coverImageKey = AssetKey.of("01a0233d-d25a-7c3b-924f-236ee154fecc.png");
            final var basePrice = Price.of(1500);
            final var originalWorkNote = OriginalWorkNote.of("「○○」より各曲");

            // Act
            final var album = Album.create(
                    title,
                    releaseDate,
                    artistCredit,
                    MarkupContent.EMPTY,
                    eventReleasedAt,
                    catalogNumber,
                    isdn,
                    coverImageKey,
                    basePrice,
                    originalWorkNote);

            // Assert
            assertThat(album).isNotNull();
            assertThat(album.eventReleasedAt()).isEqualTo(eventReleasedAt);
            assertThat(album.catalogNumber()).isEqualTo(catalogNumber);
            assertThat(album.isdn()).isEqualTo(isdn);
            assertThat(album.coverImageKey()).isEqualTo(coverImageKey);
            assertThat(album.basePrice()).isEqualTo(basePrice);
            assertThat(album.originalWorkNote()).isEqualTo(originalWorkNote);
        }

        @Test
        @DisplayName("タイトルがnullの場合は例外が発生すること")
        void createWithNullTitleShouldThrowException() {
            // Arrange
            final var releaseDate = BusinessDate.of(
                    2024,
                    1,
                    15);
            final var artistCredit = ArtistCredit.of("Artist");

            // Act & Assert
            assertThatThrownBy(
                    () -> Album.create(
                            null,
                            releaseDate,
                            artistCredit,
                            MarkupContent.EMPTY,
                            null,
                            null,
                            null,
                            null,
                            null,
                            null))
                    .isInstanceOf(IllegalArgumentException.class).hasMessage("Album title cannot be null");
        }

        @Test
        @DisplayName("アーティストクレジットがnullの場合は例外が発生すること")
        void createWithNullArtistCreditShouldThrowException() {
            // Arrange
            final var title = AlbumTitle.of("Test Album");
            final var releaseDate = BusinessDate.of(
                    2024,
                    1,
                    15);

            // Act & Assert
            assertThatThrownBy(
                    () -> Album.create(
                            title,
                            releaseDate,
                            null,
                            MarkupContent.EMPTY,
                            null,
                            null,
                            null,
                            null,
                            null,
                            null))
                    .isInstanceOf(IllegalArgumentException.class).hasMessage("Artist credit cannot be null");
        }
    }

    @Nested
    @DisplayName("タイトル変更テスト")
    class ChangeTitleTest {

        @Test
        @DisplayName("タイトルを変更できること")
        void changeTitleWithValidTitleShouldSucceed() {
            // Arrange
            final var album = createTestAlbum();
            final var newTitle = AlbumTitle.of("Updated Album Title");

            // Act
            final var updated = album.changeTitle(newTitle);

            // Assert
            assertThat(updated.title()).isEqualTo(newTitle);
            assertThat(updated.id()).isEqualTo(album.id()); // IDは変わらない
        }

        @Test
        @DisplayName("nullのタイトルに変更しようとすると例外が発生すること")
        void changeTitleWithNullShouldThrowException() {
            // Arrange
            final var album = createTestAlbum();

            // Act & Assert
            assertThatThrownBy(() -> album.changeTitle(null)).isInstanceOf(IllegalArgumentException.class)
                    .hasMessage("Album title cannot be null");
        }
    }

    @Nested
    @DisplayName("原作の出典の記述の変更テスト")
    class ChangeOriginalWorkNoteTest {

        @Test
        @DisplayName("原作の出典の記述を変更できること")
        void changeOriginalWorkNoteShouldSucceed() {
            // Arrange
            final var album = createTestAlbum();
            final var note = OriginalWorkNote.of("「○○」より各曲");

            // Act
            final var updated = album.changeOriginalWorkNote(note);

            // Assert
            assertThat(updated.originalWorkNote()).isEqualTo(note);
            assertThat(updated.id()).isEqualTo(album.id());
        }

        @Test
        @DisplayName("nullを渡すと記述なしへ戻せること")
        void changeOriginalWorkNoteToNullShouldClearIt() {
            // Arrange
            final var album = createTestAlbum()
                    .changeOriginalWorkNote(OriginalWorkNote.of("「○○」より各曲"));

            // Act
            final var updated = album.changeOriginalWorkNote(null);

            // Assert
            assertThat(updated.originalWorkNote()).isNull();
        }
    }

    @Nested
    @DisplayName("アーティストクレジット変更テスト")
    class ChangeArtistCreditTest {

        @Test
        @DisplayName("アーティストクレジットを変更できること")
        void changeArtistCreditWithValidCreditShouldSucceed() {
            // Arrange
            final var album = createTestAlbum();
            final var newCredit = ArtistCredit.of("New Artist");

            // Act
            final var updated = album.changeArtistCredit(newCredit);

            // Assert
            assertThat(updated.artistCredit()).isEqualTo(newCredit);
        }

        @Test
        @DisplayName("nullのアーティストクレジットに変更しようとすると例外が発生すること")
        void changeArtistCreditWithNullShouldThrowException() {
            // Arrange
            final var album = createTestAlbum();

            // Act & Assert
            assertThatThrownBy(() -> album.changeArtistCredit(null)).isInstanceOf(IllegalArgumentException.class)
                    .hasMessage("Artist credit cannot be null");
        }
    }

    @Nested
    @DisplayName("公開/非公開テスト")
    class PublicationTest {

        @Test
        @DisplayName("公開すると公開情報が設定されること")
        void publishShouldMarkAlbumAsPublished() {
            // Arrange
            final var album = createTestAlbum();
            final var currentDateTime = BusinessDateTime.of(Instant.parse("2024-06-01T00:00:00Z"));

            // Act
            final var published = album.publish(currentDateTime);

            // Assert
            assertThat(published.isPublished()).isTrue();
            assertThat(published.publication()).isEqualTo(Publication.published(currentDateTime));
        }

        @Test
        @DisplayName("既に公開中のアルバムを再度公開しても最初の公開日時が据え置かれること")
        void publishTwiceShouldKeepOriginalPublishedAt() {
            // Arrange
            final var firstPublishedAt = BusinessDateTime.of(Instant.parse("2024-06-01T00:00:00Z"));
            final var republishedAt = BusinessDateTime.of(Instant.parse("2024-07-01T00:00:00Z"));
            final var published = createTestAlbum().publish(firstPublishedAt);

            // Act
            final var republished = published.publish(republishedAt);

            // Assert
            assertThat(republished.publication()).isEqualTo(Publication.published(firstPublishedAt));
        }

        @Test
        @DisplayName("非公開化すると公開情報が下書きに戻ること")
        void unpublishShouldMarkAlbumAsDraft() {
            // Arrange
            final var currentDateTime = BusinessDateTime.of(Instant.parse("2024-06-01T00:00:00Z"));
            final var published = createTestAlbum().publish(currentDateTime);

            // Act
            final var unpublished = published.unpublish();

            // Assert
            assertThat(unpublished.isPublished()).isFalse();
            assertThat(unpublished.publication()).isEqualTo(Publication.draft());
        }
    }

    @Nested
    @DisplayName("トラック追加テスト")
    class AddTrackTest {

        @Test
        @DisplayName("トラックを追加できること")
        void addTrackWithValidTrackShouldSucceed() {
            // Arrange
            final var album = createTestAlbum();
            final var track = createTestTrack(1, "First Track");

            // Act
            final var updated = album.addTrack(track);

            // Assert
            assertThat(updated.getTrackCount()).isEqualTo(1);
            assertThat(updated.getTracks().contains(track)).isTrue();
        }

        @Test
        @DisplayName("複数のトラックを追加できること")
        void addTrackWithMultipleTracksShouldSucceed() {
            // Arrange
            final var album = createTestAlbum();
            final var track1 = createTestTrack(1, "Track 1");
            final var track2 = createTestTrack(2, "Track 2");
            final var track3 = createTestTrack(3, "Track 3");

            // Act
            final var updated = album.addTrack(track1).addTrack(track2).addTrack(track3);

            // Assert
            assertThat(updated.getTrackCount()).isEqualTo(3);
            assertThat(updated.getTracks()).isEqualTo(
                    List.of(
                            track1,
                            track2,
                            track3));
        }

        @Test
        @DisplayName("nullのトラックを追加しようとすると例外が発生すること")
        void addTrackWithNullShouldThrowException() {
            // Arrange
            final var album = createTestAlbum();

            // Act & Assert
            assertThatThrownBy(() -> album.addTrack(null)).isInstanceOf(IllegalArgumentException.class)
                    .hasMessage("Track cannot be null");
        }

        @Test
        @DisplayName("重複するトラック番号を追加しようとすると例外が発生すること")
        void addTrackWithDuplicateTrackNumberShouldThrowException() {
            // Arrange
            var album = createTestAlbum();
            final var track1 = createTestTrack(1, "Track 1");
            final var track2 = createTestTrack(1, "Track 2"); // 同じトラック番号
            album = album.addTrack(track1);

            // Act & Assert
            final var finalAlbum = album;
            assertThatThrownBy(() -> finalAlbum.addTrack(track2)).isInstanceOf(BusinessRuleViolationException.class)
                    .hasMessage("Track number 1 already exists");
        }
    }

    @Nested
    @DisplayName("トラック削除テスト")
    class RemoveTrackTest {

        @Test
        @DisplayName("トラックを削除できること")
        void removeTrackWithExistingTrackShouldSucceed() {
            // Arrange
            var album = createTestAlbum();
            final var track = createTestTrack(1, "Track to Remove");
            album = album.addTrack(track);

            // Act
            final var updated = album.removeTrack(track.id());

            // Assert
            assertThat(updated.getTrackCount()).isEqualTo(0);
            assertThat(updated.getTracks().contains(track)).isFalse();
        }

        @Test
        @DisplayName("複数のトラックから特定のトラックを削除できること")
        void removeTrackFromMultipleTracksShouldSucceed() {
            // Arrange
            var album = createTestAlbum();
            final var track1 = createTestTrack(1, "Track 1");
            final var track2 = createTestTrack(2, "Track 2");
            final var track3 = createTestTrack(3, "Track 3");
            album = album.addTrack(track1).addTrack(track2).addTrack(track3);

            // Act
            final var updated = album.removeTrack(track2.id());

            // Assert
            assertThat(updated.getTrackCount()).isEqualTo(2);
            assertThat(updated.getTracks().contains(track1)).isTrue();
            assertThat(updated.getTracks().contains(track2)).isFalse();
            assertThat(updated.getTracks().contains(track3)).isTrue();
        }

        @Test
        @DisplayName("存在しないトラックを削除しようとすると例外が発生すること")
        void removeTrackWithNonExistentTrackShouldThrowException() {
            // Arrange
            final var album = createTestAlbum();
            final var nonExistentId = Track.Id.generate();

            // Act & Assert
            assertThatThrownBy(() -> album.removeTrack(nonExistentId))
                    .isInstanceOf(BusinessRuleViolationException.class)
                    .hasMessageContaining("not found");
        }

        @Test
        @DisplayName("nullのIDでトラックを削除しようとすると例外が発生すること")
        void removeTrackWithNullIdShouldThrowException() {
            // Arrange
            final var album = createTestAlbum();

            // Act & Assert
            assertThatThrownBy(() -> album.removeTrack(null)).isInstanceOf(IllegalArgumentException.class)
                    .hasMessage("Track ID cannot be null");
        }
    }

    @Nested
    @DisplayName("トラック更新テスト")
    class UpdateTrackTest {

        @Test
        @DisplayName("トラックを更新できること")
        void updateTrackWithValidTrackShouldSucceed() {
            // Arrange
            var album = createTestAlbum();
            final var originalTrack = createTestTrack(1, "Original Title");
            album = album.addTrack(originalTrack);

            final var updatedTrack = Track.reconstruct(
                    originalTrack.id(),
                    1,
                    TrackTitle.of("Updated Title"),
                    originalTrack.artistCredit(),
                    originalTrack.section(),
                    originalTrack.tunes());

            // Act
            final var updated = album.updateTrack(updatedTrack);

            // Assert
            final var resultTrack = updated.getTrack(originalTrack.id());
            assertThat(resultTrack.title().value()).isEqualTo("Updated Title");
        }

        @Test
        @DisplayName("nullのトラックで更新しようとすると例外が発生すること")
        void updateTrackWithNullShouldThrowException() {
            // Arrange
            final var album = createTestAlbum();

            // Act & Assert
            assertThatThrownBy(() -> album.updateTrack(null)).isInstanceOf(IllegalArgumentException.class)
                    .hasMessage("Updated track cannot be null");
        }

        @Test
        @DisplayName("存在しないトラックを更新しようとすると例外が発生すること")
        void updateTrackWithNonExistentTrackShouldThrowException() {
            // Arrange
            var album = createTestAlbum();
            final var track1 = createTestTrack(1, "Track 1");
            album = album.addTrack(track1);

            final var nonExistentTrack = createTestTrack(2, "Non Existent");

            // Act & Assert
            final var finalAlbum = album;
            assertThatThrownBy(() -> finalAlbum.updateTrack(nonExistentTrack))
                    .isInstanceOf(BusinessRuleViolationException.class).hasMessageContaining("not found");
        }

        @Test
        @DisplayName("他のトラックと重複するトラック番号に更新しようとすると例外が発生すること")
        void updateTrackWithDuplicateTrackNumberShouldThrowException() {
            // Arrange
            var album = createTestAlbum();
            final var track1 = createTestTrack(1, "Track 1");
            final var track2 = createTestTrack(2, "Track 2");
            album = album.addTrack(track1).addTrack(track2);

            // track2のトラック番号を1に変更しようとする（track1と重複）
            final var updatedTrack = Track.reconstruct(
                    track2.id(),
                    1, // 重複するトラック番号
                    track2.title(),
                    track2.artistCredit(),
                    track2.section(),
                    track2.tunes());

            // Act & Assert
            final var finalAlbum = album;
            assertThatThrownBy(() -> finalAlbum.updateTrack(updatedTrack))
                    .isInstanceOf(BusinessRuleViolationException.class)
                    .hasMessage("Track number 1 already exists");
        }
    }

    @Nested
    @DisplayName("トラック並び替えテスト")
    class ReorderTracksTest {

        @Test
        @DisplayName("トラック順序を変更できること")
        void reorderTracksWithValidOrderShouldSucceed() {
            // Arrange
            var album = createTestAlbum();
            final var track1 = createTestTrack(1, "Track 1");
            final var track2 = createTestTrack(2, "Track 2");
            final var track3 = createTestTrack(3, "Track 3");
            album = album.addTrack(track1).addTrack(track2).addTrack(track3);

            // 順序を逆にする
            final var newOrder = List.of(
                    track3.id(),
                    track2.id(),
                    track1.id());

            // Act
            final var updated = album.reorderTracks(newOrder);

            // Assert
            final var sortedTracks = updated.getTracksSortedByTrackNo();
            assertThat(sortedTracks.size()).isEqualTo(3);
            assertThat(sortedTracks.get(0).id()).isEqualTo(track3.id());
            assertThat(sortedTracks.get(0).trackNo()).isEqualTo(1);
            assertThat(sortedTracks.get(1).id()).isEqualTo(track2.id());
            assertThat(sortedTracks.get(1).trackNo()).isEqualTo(2);
            assertThat(sortedTracks.get(2).id()).isEqualTo(track1.id());
            assertThat(sortedTracks.get(2).trackNo()).isEqualTo(3);
        }

        @Test
        @DisplayName("トラック数が一致しない場合は例外が発生すること")
        void reorderTracksWithMismatchedCountShouldThrowException() {
            // Arrange
            var album = createTestAlbum();
            final var track1 = createTestTrack(1, "Track 1");
            album = album.addTrack(track1);

            final var invalidOrder = List.of(track1.id(), Track.Id.generate()); // 2つ指定

            // Act & Assert
            final var finalAlbum = album;
            assertThatThrownBy(() -> finalAlbum.reorderTracks(invalidOrder))
                    .isInstanceOf(BusinessRuleViolationException.class)
                    .hasMessage("Ordered track IDs must match the number of tracks");
        }

        @Test
        @DisplayName("存在しないトラックIDを含む場合は例外が発生すること")
        void reorderTracksWithNonExistentIdShouldThrowException() {
            // Arrange
            var album = createTestAlbum();
            final var track1 = createTestTrack(1, "Track 1");
            album = album.addTrack(track1);

            final var invalidOrder = List.of(Track.Id.generate()); // 存在しないID

            // Act & Assert
            final var finalAlbum = album;
            assertThatThrownBy(() -> finalAlbum.reorderTracks(invalidOrder))
                    .isInstanceOf(BusinessRuleViolationException.class).hasMessageContaining("not found");
        }
    }

    @Nested
    @DisplayName("トラック置き換えテスト")
    class ReplaceTracksTest {

        /** 新しい行（IDを持たない） */
        private Track.Row newRow(String title) {
            return new Track.Row(
                    null,
                    TrackTitle.of(title),
                    ArtistCredit.of("Test Artist"),
                    null,
                    List.of());
        }

        /** 既にある行として指す（そのIDが自分の子かは集約が確かめる） */
        private Track.Row claiming(Track.Id trackId, String title) {
            return new Track.Row(
                    trackId,
                    TrackTitle.of(title),
                    ArtistCredit.of("Test Artist"),
                    null,
                    List.of());
        }

        /** 2件持つ作品。置き換えの起点として使う */
        private Album albumWithTwoTracks() {
            return createTestAlbum()
                    .replaceTracks(
                            List.of(
                                    newRow("Track 1"),
                                    newRow("Track 2")));
        }

        @Test
        @DisplayName("受け取った並びの順にトラック番号が1から振り直されること")
        void replaceTracksRenumbersByGivenOrder() {
            // Act
            final var updated = albumWithTwoTracks();

            // Assert
            assertThat(updated.getTracks())
                    .extracting(Track::trackNo)
                    .containsExactly(1, 2);
            assertThat(updated.getTracks())
                    .extracting(track -> track.title().value())
                    .containsExactly("Track 1", "Track 2");
        }

        @Test
        @DisplayName("IDを持たない行には、新しいIDが振られること")
        void rowsWithoutIdGetFreshIds() {
            // Act
            final var updated = albumWithTwoTracks();

            // Assert
            assertThat(updated.getTracks().getFirst().id())
                    .isNotEqualTo(updated.getTracks().getLast().id());
        }

        @Test
        @DisplayName("IDを持つ行は、そのトラックとして残ること")
        void rowsWithOwnedIdKeepTheirIdentity() {
            // Arrange
            final var album = albumWithTwoTracks();
            final var kept = album.getTracks().getFirst().id();

            // Act
            final var updated = album.replaceTracks(List.of(claiming(kept, "組み直したトラック")));

            // Assert
            assertThat(updated.getTracks()).hasSize(1);
            assertThat(updated.getTracks().getFirst().id()).isEqualTo(kept);
            assertThat(updated.getTracks().getFirst().title().value()).isEqualTo("組み直したトラック");
        }

        @Test
        @DisplayName("一覧に含まれない既存のトラックが消えること")
        void replaceTracksDropsTracksNotGiven() {
            // Arrange
            final var album = albumWithTwoTracks();
            final var kept = album.getTracks().getFirst().id();

            // Act
            final var updated = album.replaceTracks(List.of(claiming(kept, "Kept")));

            // Assert
            assertThat(updated.getTracks())
                    .extracting(Track::id)
                    .containsExactly(kept);
        }

        @Test
        @DisplayName("空の一覧で置き換えるとトラックが無くなること")
        void replaceTracksWithEmptyListClearsTracks() {
            // Arrange
            final var album = albumWithTwoTracks();

            // Act
            final var updated = album.replaceTracks(List.of());

            // Assert
            assertThat(updated.getTracks()).isEmpty();
        }

        @Test
        @DisplayName("この作品が持たないIDを指すと例外が発生すること")
        void unknownTrackIdIsRejected() {
            // Arrange
            final var album = albumWithTwoTracks();
            final var rows = List.of(claiming(Track.Id.generate(), "よそのトラック"));

            // Act & Assert
            assertThatThrownBy(() -> album.replaceTracks(rows))
                    .isInstanceOf(BusinessRuleViolationException.class)
                    .hasMessageContaining("does not belong to this album");
        }

        @Test
        @DisplayName("別の作品が持つIDも、この作品の子としては受け付けないこと")
        void trackIdOfAnotherAlbumIsRejected() {
            // Arrange
            final var other = albumWithTwoTracks();
            final var album = albumWithTwoTracks();
            final var rows = List.of(claiming(other.getTracks().getFirst().id(), "よその作品のトラック"));

            // Act & Assert
            assertThatThrownBy(() -> album.replaceTracks(rows))
                    .isInstanceOf(BusinessRuleViolationException.class)
                    .hasMessageContaining("does not belong to this album");
        }

        @Test
        @DisplayName("まだ子を持たない作品は、IDを持つ行を受け付けないこと")
        void draftAlbumRejectsClaimedTrackIds() {
            // Arrange
            final var album = createTestAlbum();
            final var rows = List.of(claiming(Track.Id.generate(), "指定されたID"));

            // Act & Assert
            assertThatThrownBy(() -> album.replaceTracks(rows))
                    .isInstanceOf(BusinessRuleViolationException.class)
                    .hasMessageContaining("does not belong to this album");
        }

        @Test
        @DisplayName("同じトラックを2度指すと例外が発生すること")
        void theSameTrackCannotAppearTwice() {
            // Arrange
            final var album = albumWithTwoTracks();
            final var twice = album.getTracks().getFirst().id();
            final var rows = List.of(claiming(twice, "1度目"), claiming(twice, "2度目"));

            // Act & Assert
            assertThatThrownBy(() -> album.replaceTracks(rows))
                    .isInstanceOf(BusinessRuleViolationException.class)
                    .hasMessageContaining("cannot appear twice");
        }

        @Test
        @DisplayName("外部音源は置き換えの影響を受けないこと")
        void replaceTracksPreservesExternalAudios() {
            // Arrange
            final var album = createTestAlbum().addExternalAudio(ExternalAudioUrl.of(FIRST_AUDIO_URL)).album();

            // Act
            final var updated = album.replaceTracks(List.of(newRow("Track 1")));

            // Assert
            assertThat(updated.getExternalAudios())
                    .extracting(audio -> audio.url().value().value())
                    .containsExactly(FIRST_AUDIO_URL);
        }
    }

    @Nested
    @DisplayName("トラック取得テスト")
    class GetTrackTest {

        @Test
        @DisplayName("特定のトラックを取得できること")
        void getTrackWithExistingIdShouldReturnTrack() {
            // Arrange
            var album = createTestAlbum();
            final var track = createTestTrack(1, "Target Track");
            album = album.addTrack(track);

            // Act
            final var result = album.getTrack(track.id());

            // Assert
            assertThat(result).isNotNull();
            assertThat(result.id()).isEqualTo(track.id());
            assertThat(result.title()).isEqualTo(track.title());
        }

        @Test
        @DisplayName("存在しないトラックを取得しようとすると例外が発生すること")
        void getTrackWithNonExistentIdShouldThrowException() {
            // Arrange
            final var album = createTestAlbum();
            final var nonExistentId = Track.Id.generate();

            // Act & Assert
            assertThatThrownBy(() -> album.getTrack(nonExistentId)).isInstanceOf(BusinessRuleViolationException.class)
                    .hasMessageContaining("not found");
        }

        @Test
        @DisplayName("トラックをトラック番号順にソートして取得できること")
        void getTracksSortedByTrackNoShouldReturnSortedList() {
            // Arrange
            var album = createTestAlbum();
            final var track3 = createTestTrack(3, "Track 3");
            final var track1 = createTestTrack(1, "Track 1");
            final var track2 = createTestTrack(2, "Track 2");
            // わざと順不同で追加
            album = album.addTrack(track3).addTrack(track1).addTrack(track2);

            // Act
            final var sorted = album.getTracksSortedByTrackNo();

            // Assert
            assertThat(sorted.size()).isEqualTo(3);
            assertThat(sorted.get(0).trackNo()).isEqualTo(1);
            assertThat(sorted.get(1).trackNo()).isEqualTo(2);
            assertThat(sorted.get(2).trackNo()).isEqualTo(3);
        }
    }

    @Nested
    @DisplayName("外部音源テスト")
    class ExternalAudioTest {

        /** 新しい行（IDを持たない） */
        private ExternalAudio.Row newAudioRow(String url) {
            return new ExternalAudio.Row(null, ExternalAudioUrl.of(url));
        }

        /** 既にある行として指す（そのIDが自分の子かは集約が確かめる） */
        private ExternalAudio.Row claimingAudio(ExternalAudio.Id externalAudioId, String url) {
            return new ExternalAudio.Row(externalAudioId, ExternalAudioUrl.of(url));
        }

        /** 2件持つ作品。置き換えの起点として使う */
        private Album albumWithTwoAudios() {
            return createTestAlbum()
                    .replaceExternalAudios(
                            List.of(
                                    newAudioRow(FIRST_AUDIO_URL),
                                    newAudioRow(SECOND_AUDIO_URL)));
        }

        @Test
        @DisplayName("外部音源を追加すると表示順が末尾に採番されること")
        void addExternalAudioAppendsWithNextDisplayOrder() {
            // Arrange
            final var album = createTestAlbum();

            // Act
            final var first = album.addExternalAudio(ExternalAudioUrl.of(FIRST_AUDIO_URL));
            final var second = first.album().addExternalAudio(ExternalAudioUrl.of(SECOND_AUDIO_URL));

            // Assert
            assertThat(first.externalAudio().displayOrder()).isEqualTo(1);
            assertThat(second.externalAudio().displayOrder()).isEqualTo(2);
            assertThat(second.album().getExternalAudiosSortedByDisplayOrder())
                    .extracting(audio -> audio.url().value().value())
                    .containsExactly(FIRST_AUDIO_URL, SECOND_AUDIO_URL);
        }

        @Test
        @DisplayName("同じURLの外部音源を追加すると例外が発生すること")
        void addDuplicateUrlShouldThrowException() {
            // Arrange
            final var album = createTestAlbum().addExternalAudio(ExternalAudioUrl.of(FIRST_AUDIO_URL)).album();

            // Act & Assert
            assertThatThrownBy(() -> album.addExternalAudio(ExternalAudioUrl.of(FIRST_AUDIO_URL)))
                    .isInstanceOf(BusinessRuleViolationException.class)
                    .hasMessageContaining("already exists");
        }

        @Test
        @DisplayName("外部音源を削除すると残りの表示順が詰め直されること")
        void removeExternalAudioRenumbersRemaining() {
            // Arrange
            final var first = createTestAlbum().addExternalAudio(ExternalAudioUrl.of(FIRST_AUDIO_URL));
            final var second = first.album().addExternalAudio(ExternalAudioUrl.of(SECOND_AUDIO_URL));

            // Act
            final var updated = second.album().removeExternalAudio(first.externalAudio().id());

            // Assert
            assertThat(updated.getExternalAudios()).hasSize(1);
            assertThat(updated.getExternalAudios().getFirst().id()).isEqualTo(second.externalAudio().id());
            assertThat(updated.getExternalAudios().getFirst().displayOrder()).isEqualTo(1);
        }

        @Test
        @DisplayName("存在しない外部音源を削除しようとすると例外が発生すること")
        void removeNonExistentExternalAudioShouldThrowException() {
            // Arrange
            final var album = createTestAlbum();

            // Act & Assert
            assertThatThrownBy(() -> album.removeExternalAudio(ExternalAudio.Id.generate()))
                    .isInstanceOf(BusinessRuleViolationException.class)
                    .hasMessageContaining("not found");
        }

        @Test
        @DisplayName("外部音源の表示順を変更できること")
        void reorderExternalAudiosChangesDisplayOrder() {
            // Arrange
            final var first = createTestAlbum().addExternalAudio(ExternalAudioUrl.of(FIRST_AUDIO_URL));
            final var second = first.album().addExternalAudio(ExternalAudioUrl.of(SECOND_AUDIO_URL));

            // Act
            final var updated = second.album().reorderExternalAudios(
                    List.of(
                            second.externalAudio().id(),
                            first.externalAudio().id()));

            // Assert
            assertThat(updated.getExternalAudiosSortedByDisplayOrder())
                    .extracting(audio -> audio.url().value().value())
                    .containsExactly(SECOND_AUDIO_URL, FIRST_AUDIO_URL);
            assertThat(updated.getExternalAudiosSortedByDisplayOrder())
                    .extracting(ExternalAudio::displayOrder)
                    .containsExactly(1, 2);
        }

        @Test
        @DisplayName("件数が一致しない順序指定は例外が発生すること")
        void reorderExternalAudiosWithMismatchedCountShouldThrowException() {
            // Arrange
            final var album = createTestAlbum().addExternalAudio(ExternalAudioUrl.of(FIRST_AUDIO_URL)).album();
            final var invalidOrder = List.of(
                    ExternalAudio.Id.generate(),
                    ExternalAudio.Id.generate());

            // Act & Assert
            assertThatThrownBy(() -> album.reorderExternalAudios(invalidOrder))
                    .isInstanceOf(BusinessRuleViolationException.class)
                    .hasMessage("Ordered external audio IDs must match the number of external audios");
        }

        @Test
        @DisplayName("存在しないIDを含む順序指定は例外が発生すること")
        void reorderExternalAudiosWithNonExistentIdShouldThrowException() {
            // Arrange
            final var album = createTestAlbum().addExternalAudio(ExternalAudioUrl.of(FIRST_AUDIO_URL)).album();
            final var invalidOrder = List.of(ExternalAudio.Id.generate());

            // Act & Assert
            assertThatThrownBy(() -> album.reorderExternalAudios(invalidOrder))
                    .isInstanceOf(BusinessRuleViolationException.class)
                    .hasMessageContaining("not found");
        }

        @Test
        @DisplayName("トラック操作は外部音源を保持すること")
        void trackOperationsPreserveExternalAudios() {
            // Arrange
            final var album = createTestAlbum().addExternalAudio(ExternalAudioUrl.of(FIRST_AUDIO_URL)).album();

            // Act
            final var updated = album.addTrack(createTestTrack(1, "Track 1"))
                    .publish(BusinessDateTime.of(Instant.parse("2026-01-01T00:00:00Z")));

            // Assert
            assertThat(updated.getExternalAudios()).hasSize(1);
        }

        @Test
        @DisplayName("受け取った並びの順に表示順が1から振り直されること")
        void replaceExternalAudiosRenumbersByGivenOrder() {
            // Act
            final var updated = albumWithTwoAudios();

            // Assert
            assertThat(updated.getExternalAudios())
                    .extracting(ExternalAudio::displayOrder)
                    .containsExactly(1, 2);
            assertThat(updated.getExternalAudios())
                    .extracting(audio -> audio.url().value().value())
                    .containsExactly(FIRST_AUDIO_URL, SECOND_AUDIO_URL);
        }

        @Test
        @DisplayName("IDを持つ行は、その音源として残ること")
        void audioRowsWithOwnedIdKeepTheirIdentity() {
            // Arrange
            final var album = albumWithTwoAudios();
            final var kept = album.getExternalAudios().getFirst().id();

            // Act
            final var updated = album.replaceExternalAudios(
                    List.of(claimingAudio(kept, FIRST_AUDIO_URL)));

            // Assert
            assertThat(updated.getExternalAudios())
                    .extracting(ExternalAudio::id)
                    .containsExactly(kept);
        }

        @Test
        @DisplayName("一覧に含まれない既存の外部音源が消えること")
        void replaceExternalAudiosDropsAudiosNotGiven() {
            // Arrange
            final var album = albumWithTwoAudios();
            final var kept = album.getExternalAudios().getLast().id();

            // Act
            final var updated = album.replaceExternalAudios(
                    List.of(claimingAudio(kept, SECOND_AUDIO_URL)));

            // Assert
            assertThat(updated.getExternalAudios())
                    .extracting(ExternalAudio::id)
                    .containsExactly(kept);
        }

        @Test
        @DisplayName("同じURLを2つ並べると例外が発生すること")
        void replaceExternalAudiosWithDuplicateUrlShouldThrowException() {
            // Arrange
            final var album = createTestAlbum();
            final var rows = List.of(
                    newAudioRow(FIRST_AUDIO_URL),
                    newAudioRow(FIRST_AUDIO_URL));

            // Act & Assert
            assertThatThrownBy(() -> album.replaceExternalAudios(rows))
                    .isInstanceOf(BusinessRuleViolationException.class)
                    .hasMessageContaining("unique");
        }

        @Test
        @DisplayName("この作品が持たないIDを指すと例外が発生すること")
        void unknownExternalAudioIdIsRejected() {
            // Arrange
            final var album = albumWithTwoAudios();
            final var rows = List.of(claimingAudio(ExternalAudio.Id.generate(), FIRST_AUDIO_URL));

            // Act & Assert
            assertThatThrownBy(() -> album.replaceExternalAudios(rows))
                    .isInstanceOf(BusinessRuleViolationException.class)
                    .hasMessageContaining("does not belong to this album");
        }

        @Test
        @DisplayName("別の作品が持つIDも、この作品の子としては受け付けないこと")
        void externalAudioIdOfAnotherAlbumIsRejected() {
            // Arrange
            final var other = albumWithTwoAudios();
            final var album = albumWithTwoAudios();
            final var rows = List.of(
                    claimingAudio(other.getExternalAudios().getFirst().id(), FIRST_AUDIO_URL));

            // Act & Assert
            assertThatThrownBy(() -> album.replaceExternalAudios(rows))
                    .isInstanceOf(BusinessRuleViolationException.class)
                    .hasMessageContaining("does not belong to this album");
        }

        @Test
        @DisplayName("同じ音源を2度指すと例外が発生すること")
        void theSameExternalAudioCannotAppearTwice() {
            // Arrange
            final var album = albumWithTwoAudios();
            final var twice = album.getExternalAudios().getFirst().id();
            final var rows = List.of(
                    claimingAudio(twice, FIRST_AUDIO_URL),
                    claimingAudio(twice, SECOND_AUDIO_URL));

            // Act & Assert
            assertThatThrownBy(() -> album.replaceExternalAudios(rows))
                    .isInstanceOf(BusinessRuleViolationException.class)
                    .hasMessageContaining("cannot appear twice");
        }

        @Test
        @DisplayName("空の一覧で置き換えると外部音源が無くなること")
        void replaceExternalAudiosWithEmptyListClearsAudios() {
            // Arrange
            final var album = albumWithTwoAudios();

            // Act
            final var updated = album.replaceExternalAudios(List.of());

            // Assert
            assertThat(updated.getExternalAudios()).isEmpty();
        }

        @Test
        @DisplayName("トラックは外部音源の置き換えの影響を受けないこと")
        void replaceExternalAudiosPreservesTracks() {
            // Arrange
            final var album = createTestAlbum().addTrack(createTestTrack(1, "Track 1"));

            // Act
            final var updated = album.replaceExternalAudios(List.of(newAudioRow(FIRST_AUDIO_URL)));

            // Assert
            assertThat(updated.getTracks()).hasSize(1);
        }
    }

    @Nested
    @DisplayName("Album.Idのテスト")
    class IdTest {

        @Test
        @DisplayName("IDを生成できること")
        void generateShouldCreateValidId() {
            // Act
            final var id = Album.Id.generate();

            // Assert
            assertThat(id).isNotNull();
            assertThat(id.value()).isNotNull();
            assertThat(id.value().isBlank()).isFalse();
        }

        @Test
        @DisplayName("文字列からIDを生成できること")
        void ofWithValidUuidShouldSucceed() {
            // Arrange
            final var validUuid = Album.Id.generate().value();

            // Act
            final var id = Album.Id.of(validUuid);

            // Assert
            assertThat(id.value()).isEqualTo(validUuid);
        }

        @Test
        @DisplayName("空文字列からIDを生成しようとすると例外が発生すること")
        void ofWithBlankStringShouldThrowException() {
            // Act & Assert
            assertThatThrownBy(() -> Album.Id.of("")).isInstanceOf(IllegalArgumentException.class);
        }

        @Test
        @DisplayName("不正なUUID形式の文字列からIDを生成しようとすると例外が発生すること")
        void ofWithInvalidUuidShouldThrowException() {
            // Act & Assert
            assertThatThrownBy(() -> Album.Id.of("invalid-uuid")).isInstanceOf(IllegalArgumentException.class);
        }

        @Test
        @DisplayName("同じ値のIDは等しいこと")
        void equalsWithSameValueShouldBeEqual() {
            // Arrange
            final var value = Album.Id.generate().value();
            final var id1 = Album.Id.of(value);
            final var id2 = Album.Id.of(value);

            // Act & Assert
            assertThat(id2).isEqualTo(id1);
            assertThat(id2.hashCode()).isEqualTo(id1.hashCode());
        }

        @Test
        @DisplayName("fromInputは有効なUUID文字列で成功すること")
        void fromInputWithValidUuidShouldSucceed() {
            // Arrange
            final var validUuid = Album.Id.generate().value();

            // Act
            final var result = Album.Id.fromInput(validUuid);

            // Assert
            assertThat(result.resolve().value()).isEqualTo(validUuid);
        }

        @Test
        @DisplayName("fromInputはnullでは例外を投げず失敗を返すこと")
        void fromInputWithNullShouldFail() {
            // Act
            final var result = Album.Id.fromInput(null);

            // Assert
            assertThat(result).isInstanceOf(Result.Failure.class);
            assertThat(((Result.Failure<Album.Id>) result).errors())
                    .anySatisfy(e -> assertThat(e.code()).isEqualTo("ID_BLANK"));
        }

        @Test
        @DisplayName("fromInputは不正なUUID形式では例外を投げず失敗を返すこと")
        void fromInputWithInvalidUuidShouldFail() {
            // Act
            final var result = Album.Id.fromInput("invalid-uuid");

            // Assert
            assertThat(result).isInstanceOf(Result.Failure.class);
            assertThat(((Result.Failure<Album.Id>) result).errors())
                    .anySatisfy(e -> assertThat(e.code()).isEqualTo("ID_INVALID_UUID"));
        }
    }

    // テストヘルパーメソッド

    private Album createTestAlbum() {
        return Album.create(
                AlbumTitle.of("Test Album"),
                BusinessDate.of(
                        2024,
                        1,
                        1),
                ArtistCredit.of("Test Artist"),
                MarkupContent.EMPTY,
                null,
                null,
                null,
                null,
                null,
                null);
    }

    private Track createTestTrack(int trackNo, String title) {
        return Track.create(
                trackNo,
                TrackTitle.of(title),
                ArtistCredit.of("Test Artist"));
    }
}
