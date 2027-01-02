package com.abservice.application.service.album;
import com.abservice.domain.service.TuneReferenceService;

import static org.assertj.core.api.Assertions.assertThat;

import com.abservice.application.service.album.UpdateAlbumInput.EventInput;
import com.abservice.domain.model.aggregate.album.Album;
import com.abservice.domain.model.aggregate.album.ExternalAudio;
import com.abservice.domain.model.aggregate.album.Track;
import com.abservice.domain.model.vo.album.AlbumTitle;
import com.abservice.domain.model.vo.album.TrackTitle;
import com.abservice.domain.model.vo.credit.ArtistCredit;
import com.abservice.domain.model.vo.asset.AssetKey;
import com.abservice.domain.model.vo.time.BusinessDate;
import com.abservice.domain.model.vo.markup.MarkupContent;
import com.abservice.domain.model.vo.markup.MarkupFormat;
import com.abservice.lib.ErrorResult;
import com.abservice.lib.Result;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

@DisplayName("UpdateAlbumService.validateAndApply（更新差分適用の集約）のテスト")
class UpdateAlbumServiceTest {

    /**
     * 編集を始めた時点の世代。
     *
     * <p>
     * 本テストの対象（{@code validateAndApply}）は世代を見ない。世代の突き合わせは集約を掴む側の責務で、
     * 経路ごと（未指定は400・不一致は409）に統合テストが固定している。
     * </p>
     */
    private static final Integer REVISION_UNUSED = 0;

    /**
     * 検証と適用だけを見る対象。
     *
     * <p>
     * 集約を掴む側（リポジトリ・{@code AlbumAccessService}）はこの経路に現れないため渡さない。組み立ての
     * ドメインサービスは実物を使う——曲目と外部音源の位置つきエラーは、この経路が返すものそのものである。
     * </p>
     */
    private static final UpdateAlbumService SERVICE = new UpdateAlbumService(
            null,
            null, new TuneReferenceService(null));

    private static Album existingAlbum() {
        return Album.create(
                AlbumTitle.of("元のタイトル"),
                BusinessDate.of(
                        2025,
                        1,
                        1),
                ArtistCredit.of("元のアーティスト"),
                MarkupContent.EMPTY,
                null,
                null,
                null,
                null,
                null,
                null);
    }

    @Test
    @DisplayName("正常な入力は成功しCreate相当フィールドを置換する")
    void validInputSucceeds() {
        final var updated = SERVICE.validateAndApply(
                existingAlbum(),
                new UpdateAlbumInput(
                        null,
                        REVISION_UNUSED,
                        "新タイトル",
                        "2026-01-01",
                        "新アーティスト",
                        null,
                        "ABC-0001",
                        null,
                        "01a0233d-d25a-7c3b-924f-236ee154fecc.png",
                        null,
                        null,
                        null,
                        null,
                        null, null, null, null, null))
                .resolve();

        assertThat(updated.title().value()).isEqualTo("新タイトル");
        assertThat(updated.releaseDate().asLocalDate().toString()).isEqualTo("2026-01-01");
        assertThat(updated.artistCredit().displayName().value()).isEqualTo("新アーティスト");
        assertThat(updated.catalogNumber().value()).isEqualTo("ABC-0001");
        assertThat(updated.coverImageKey().value()).isEqualTo("01a0233d-d25a-7c3b-924f-236ee154fecc.png");
    }

    @Test
    @DisplayName("概要説明は形式とともに置換される")
    void descriptionIsReplacedWithFormat() {
        final var updated = SERVICE.validateAndApply(
                existingAlbum(),
                new UpdateAlbumInput(
                        null,
                        REVISION_UNUSED,
                        "新タイトル",
                        "2026-01-01",
                        "新アーティスト",
                        null,
                        null,
                        null,
                        null,
                        "## 概要\n\n新しい説明",
                        "MARKDOWN",
                        null,
                        null,
                        null, null, null, null, null))
                .resolve();

        assertThat(updated.description().content()).isEqualTo("## 概要\n\n新しい説明");
        assertThat(updated.description().format()).isEqualTo(MarkupFormat.MARKDOWN);
    }

    @Test
    @DisplayName("概要説明を省略した更新は既存の説明を外す（全項目置換）")
    void omittedDescriptionIsCleared() {
        final var existing = existingAlbum()
                .changeDescription(MarkupContent.markdown("消される説明"));

        final var updated = SERVICE.validateAndApply(
                existing,
                new UpdateAlbumInput(
                        null,
                        REVISION_UNUSED,
                        "新タイトル",
                        "2026-01-01",
                        "新アーティスト",
                        null,
                        null,
                        null,
                        null,
                        null,
                        null,
                        null,
                        null,
                        null, null, null, null, null))
                .resolve();

        assertThat(updated.description().isEmpty()).isTrue();
    }

    @Test
    @DisplayName("概要説明のマークアップ形式が不正なら検証エラーを集約する")
    void invalidDescriptionFormatAggregatesError() {
        final var result = SERVICE.validateAndApply(
                existingAlbum(),
                new UpdateAlbumInput(
                        null,
                        REVISION_UNUSED,
                        "新タイトル",
                        "2026-01-01",
                        "新アーティスト",
                        null,
                        null,
                        null,
                        null,
                        "説明",
                        "MARKDOWNN",
                        null,
                        null,
                        null, null, null, null, null));

        assertThat(result).isInstanceOf(Result.Failure.class);
        assertThat(((Result.Failure<?>) result).errors().stream().map(ErrorResult::code).toList())
                .contains("MARKUP_FORMAT_INVALID");
    }

    @Test
    @DisplayName("カバー画像を省略した更新は既存のカバー画像を外す（全項目置換）")
    void omittedCoverImageIsCleared() {
        final var existing = existingAlbum()
                .changeCoverImageKey(AssetKey.of("01a0233d-d25a-7c3b-924f-236ee154fecc.png"));

        final var updated = SERVICE.validateAndApply(
                existing,
                new UpdateAlbumInput(
                        null,
                        REVISION_UNUSED,
                        "新タイトル",
                        "2026-01-01",
                        "新アーティスト",
                        null,
                        null,
                        null,
                        null,
                        null,
                        null,
                        null,
                        null,
                        null, null, null, null, null))
                .resolve();

        assertThat(updated.coverImageKey()).isNull();
    }

    @Test
    @DisplayName("カバー画像のキーが配信URLの形なら検証エラーにする")
    void invalidCoverImageKeyFails() {
        final var result = SERVICE.validateAndApply(
                existingAlbum(),
                new UpdateAlbumInput(
                        null,
                        REVISION_UNUSED,
                        "新タイトル",
                        "2026-01-01",
                        "新アーティスト",
                        null,
                        null,
                        null,
                        "/assets/01a0233d-d25a-7c3b-924f-236ee154fecc.png",
                        null,
                        null,
                        null,
                        null,
                        null, null, null, null, null));

        assertThat(result).isInstanceOf(Result.Failure.class);
        assertThat(((Result.Failure<?>) result).errors().stream().map(ErrorResult::code).toList())
                .contains("ASSET_KEY_INVALID_FORMAT");
    }

    @Test
    @DisplayName("idは更新の対象外のため維持され、送られなかった曲目は消える")
    void idIsKeptWhileAbsentTracksAreDropped() {
        final var existing = existingAlbum()
                .addTrack(
                        Track.create(
                                1,
                                TrackTitle.of("既存トラック"),
                                ArtistCredit.of("既存アーティスト")));

        final var updated = SERVICE.validateAndApply(
                existing,
                new UpdateAlbumInput(
                        null,
                        REVISION_UNUSED,
                        "新タイトル",
                        "2026-01-01",
                        "新アーティスト",
                        null,
                        null,
                        null,
                        null,
                        null,
                        null,
                        null,
                        null,
                        null, null, null, null, null))
                .resolve();

        assertThat(updated.id()).isEqualTo(existing.id());
        assertThat(updated.getTracks()).isEmpty();
    }

    @Test
    @DisplayName("曲目は送られた並びで置き換わり、トラック番号は1から振り直される")
    void tracksAreReplacedInTheGivenOrder() {
        final var existing = existingAlbum()
                .addTrack(
                        Track.create(
                                1,
                                TrackTitle.of("既存トラック"),
                                ArtistCredit.of("既存アーティスト")));

        final var updated = SERVICE.validateAndApply(
                existing,
                updateWithChildren(
                        List.of(
                                new TrackInput(
                                        existing.getTracks().getFirst().id().value(),
                                        "組み直したトラック",
                                        null,
                                        null,
                                        null,
                                        null,
                                        null),
                                new TrackInput(
                                        null,
                                        "足したトラック",
                                        null,
                                        null,
                                        null,
                                        null,
                                        null)),
                        null))
                .resolve();

        assertThat(updated.getTracks())
                .extracting(Track::trackNo)
                .containsExactly(1, 2);
        assertThat(updated.getTracks().getFirst().id())
                .isEqualTo(existing.getTracks().getFirst().id());
        assertThat(updated.getTracks().getFirst().title().value()).isEqualTo("組み直したトラック");
    }

    @Test
    @DisplayName("外部音源も送られた並びで置き換わり、表示順は1から振り直される")
    void externalAudiosAreReplacedInTheGivenOrder() {
        final var updated = SERVICE.validateAndApply(
                existingAlbum(),
                updateWithChildren(
                        null,
                        List.of(
                                new ExternalAudioInput(null, "https://soundcloud.com/example/first"),
                                new ExternalAudioInput(null, "https://soundcloud.com/example/second"))))
                .resolve();

        assertThat(updated.getExternalAudios())
                .extracting(ExternalAudio::displayOrder)
                .containsExactly(1, 2);
    }

    @Test
    @DisplayName("曲目の誤りは、その行の位置で本体の誤りと並べて返る")
    void childErrorsCarryTheirRowPosition() {
        final var result = SERVICE.validateAndApply(
                existingAlbum(),
                new UpdateAlbumInput(
                        null,
                        REVISION_UNUSED,
                        "   ",
                        "2026-01-01",
                        "新アーティスト",
                        null,
                        null,
                        null,
                        null,
                        null,
                        null,
                        null,
                        null,
                        null,
                        List.of(
                                new TrackInput(
                                        null,
                                        null,
                                        null,
                                        null,
                                        null,
                                        null,
                                        null)),
                        null,
                        null, null));

        assertThat(result).isInstanceOf(Result.Failure.class);
        assertThat(result.errors().stream().map(ErrorResult::field).toList())
                .contains("title", "tracks[0].title");
    }

    /** 本体は通る値で固め、曲目と外部音源だけを変える入力。 */
    private static UpdateAlbumInput updateWithChildren(
            List<TrackInput> tracks,
            List<ExternalAudioInput> externalAudios) {
        return new UpdateAlbumInput(
                null,
                REVISION_UNUSED,
                "新タイトル",
                "2026-01-01",
                "新アーティスト",
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                tracks, null,
                externalAudios, null);
    }

    @Test
    @DisplayName("タイトル・リリース日・アーティスト名が不正なら全てのエラーを集約する")
    void invalidRequiredFieldsAggregatesErrors() {
        final var result = SERVICE.validateAndApply(
                existingAlbum(),
                new UpdateAlbumInput(
                        null,
                        REVISION_UNUSED,
                        "   ",
                        "not-a-date",
                        "   ",
                        null,
                        null,
                        null,
                        null,
                        null,
                        null,
                        null,
                        null,
                        null, null, null, null, null));

        assertThat(result.errors().stream().map(ErrorResult::field).toList())
                .contains(
                        "title",
                        "releaseDate",
                        "artistDisplayName");
        assertThat(result).isInstanceOf(Result.Failure.class);
        assertThat(((Result.Failure<?>) result).errors().stream().map(ErrorResult::code).toList())
                .contains(
                        "ALBUM_TITLE_REQUIRED",
                        "ALBUM_RELEASE_DATE_INVALID",
                        "ARTIST_CREDIT_NAME_REQUIRED");
    }

    @Test
    @DisplayName("必須項目とISDNの両方が不正なら両方のエラーを集約する（zipによる独立検証の集約）")
    void invalidRequiredFieldAndIsdnAggregatesErrorsAcrossGroups() {
        final var result = SERVICE.validateAndApply(
                existingAlbum(),
                new UpdateAlbumInput(
                        null,
                        REVISION_UNUSED,
                        "   ",
                        "2026-01-01",
                        "新アーティスト",
                        null,
                        null,
                        "0000000000000",
                        null,
                        null,
                        null,
                        null,
                        null,
                        null, null, null, null, null));

        assertThat(result).isInstanceOf(Result.Failure.class);
        assertThat(((Result.Failure<?>) result).errors().stream().map(ErrorResult::code).toList())
                .contains("ALBUM_TITLE_REQUIRED", "ISDN_INVALID_FORMAT");
    }

    @Test
    @DisplayName("会場がありイベント名が未入力ならevent.nameの位置に必須エラーを返す")
    void missingEventNameWithPlaceCarriesNestedField() {
        final var result = SERVICE.validateAndApply(
                existingAlbum(),
                new UpdateAlbumInput(
                        null,
                        REVISION_UNUSED,
                        "新タイトル",
                        "2026-01-01",
                        "新アーティスト",
                        null,
                        null,
                        null,
                        null,
                        null,
                        null,
                        new EventInput(
                                "",
                                null,
                                "試験会場",
                                null,
                                null,
                                null),
                        null,
                        null, null, null, null, null));

        assertThat(result).isInstanceOf(Result.Failure.class);
        assertThat(result.errors()).singleElement().satisfies(error -> {
            assertThat(error.field()).isEqualTo("event.name");
            assertThat(error.code()).isEqualTo("EVENT_NAME_REQUIRED");
        });
    }

    @Test
    @DisplayName("ISDN・初出イベント情報を指定すると成功し置換される")
    void validIsdnAndEventSucceeds() {
        final var updated = SERVICE.validateAndApply(
                existingAlbum(),
                new UpdateAlbumInput(
                        null,
                        REVISION_UNUSED,
                        "新タイトル",
                        "2026-01-01",
                        "新アーティスト",
                        null,
                        null,
                        "2784702901978",
                        null,
                        null,
                        null,
                        new EventInput(
                                "コミックマーケット104",
                                "2026-01-01",
                                "東京ビッグサイト",
                                "東ホ-01a",
                                "合同サークル",
                                "新譜あります"),
                        null,
                        null, null, null, null, null))
                .resolve();

        assertThat(updated.isdn().value()).isEqualTo("2784702901978");
        final var event = updated.eventReleasedAt();
        assertThat(event).isNotNull();
        assertThat(event.name().value()).isEqualTo("コミックマーケット104");
    }
}
