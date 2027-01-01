package com.abservice.presentation.rest.album;

import static com.abservice.presentation.rest.AdminAuth.authorized;
import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.hasKey;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.nullValue;

import com.abservice.test.CleanDatabase;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/**
 * アルバム管理向け Query REST エンドポイントの E2E 統合テスト
 *
 * <p>
 * {@code GET /api/v1/admin/albums}（一覧）と {@code GET
 * /api/v1/admin/albums/{id}}（詳細）が下書き
 * （未公開）アルバムを返し、同じアルバムが公開向け（{@code /api/v1/albums}）からは見えないことを確認する。実 DB （Flyway
 * migrate-at-start）で動作する。
 * </p>
 */
@QuarkusTest
@ExtendWith(CleanDatabase.class)
@DisplayName("アルバム管理向け Query REST エンドポイントの統合テスト")
class AlbumAdminQueryRestIntegrationTest {

    @Test
    @DisplayName("下書きアルバムは管理向け詳細では取得できるが公開向けでは404になる")
    void draftIsVisibleOnlyToAdminDetail() {
        final var albumId = createDraftAlbum("管理Query下書き詳細");

        authorized().when().get("/api/v1/admin/albums/" + albumId).then().statusCode(200)
                .body("albumId", equalTo(albumId)).body("title", equalTo("管理Query下書き詳細"))
                .body("publishedAt", nullValue());

        given().when().get("/api/v1/albums/" + albumId).then().statusCode(404)
                .contentType("application/problem+json");
    }

    @Test
    @DisplayName("下書きアルバムは管理向け一覧には含まれるが公開向け一覧には含まれない")
    void draftIsVisibleOnlyToAdminList() {
        final var albumId = createDraftAlbum("管理Query下書き一覧");

        authorized().when().get("/api/v1/admin/albums?page=0&size=100").then().statusCode(200)
                .body("items.albumId", hasItem(albumId));

        given().when().get("/api/v1/albums?page=0&size=100").then().statusCode(200)
                .body("items.albumId", not(hasItem(albumId)));
    }

    @Test
    @DisplayName("公開後のアルバムは管理向け詳細でも公開日時付きで取得できる")
    void publishedAlbumHasPublishedAtInAdminDetail() {
        final var albumId = createDraftAlbum("管理Query公開後");

        authorized().when().post("/api/v1/albums/" + albumId + "/publish").then().statusCode(200);

        authorized().when().get("/api/v1/admin/albums/" + albumId).then().statusCode(200)
                .body("publishedAt", notNullValue());

        given().when().get("/api/v1/albums/" + albumId).then().statusCode(200)
                .body("publishedAt", notNullValue());
    }

    @Test
    @DisplayName("管理向け詳細は下書きのまま曲目をチューン構成つきで返す")
    void adminDetailReturnsTracksWithTunes() {
        final String albumId = authorized().contentType(ContentType.JSON)
                .body(
                        "{\"title\":\"管理Query曲目\",\"releaseDate\":\"2026-01-01\","
                                + "\"artistDisplayName\":\"テストアーティスト\",\"tracks\":["
                                + "{\"title\":\"1曲目\",\"tunes\":["
                                + "{\"tuneTitle\":\"チューン1\",\"arrangerCreditOverride\":\"Arranger\","
                                + "\"sourcePerformerCredit\":\"Source A\"}]}]}")
                .when().post("/api/v1/albums/with-tracks").then().statusCode(201)
                .extract().path("albumId");

        final var detail = authorized().when().get("/api/v1/admin/albums/" + albumId).then().statusCode(200)
                .body("publishedAt", nullValue()).body("tracks[0].title", equalTo("1曲目"))
                .body("tracks[0].tunes[0].tuneTitle", equalTo("チューン1"))
                .body("tracks[0].tunes[0].arrangerCreditOverride", equalTo("Arranger"))
                .body("tracks[0].tunes[0].composerCreditOverride", nullValue())
                .body("tracks[0].tunes[0].sourcePerformerCredit", equalTo("Source A"))
                .extract().jsonPath();

        authorized().contentType(ContentType.JSON)
                .body("""
                        {"expectedRevision":%d,"title":"管理Query曲目","releaseDate":"2026-01-01",
                         "artistDisplayName":"今回の演奏者","tracks":[
                           {"trackId":"%s","title":"1曲目","tunes":[
                             {"tuneTitle":"チューン1","sourcePerformerCredit":"Source B"}]},
                           {"title":"2曲目","tunes":[
                             {"tuneTitle":"チューン1","sourcePerformerCredit":"Source A"}]}]}
                        """.formatted(detail.getInt("revision"), detail.getString("tracks[0].trackId")))
                .when().put("/api/v1/albums/" + albumId).then().statusCode(200);
        authorized().when().post("/api/v1/albums/" + albumId + "/publish").then().statusCode(200);
        given().when().get("/api/v1/albums/" + albumId).then().statusCode(200)
                .body("artistDisplayName", equalTo("今回の演奏者"))
                .body("tracks[0].tunes[0].sourcePerformerCredit", equalTo("Source B"))
                .body("tracks[1].tunes[0].sourcePerformerCredit", equalTo("Source A"))
                .body("tracks[0].tunes[0].composerCreditOverride", nullValue());
    }

    @ParameterizedTest
    @ValueSource(strings = {"1.9", "\"1\"", "2147483648", "true", "blank"})
    @DisplayName("整数以外や範囲外の所属・空白だけの見出しを拒み、元の所属と編集世代を保つ")
    void invalidSectionDoesNotReplaceAlbum(String input) {
        final String rows = """
                "title":"見出しのある作品","releaseDate":"2026-01-01","artistDisplayName":"演奏者",
                "tracks":[{"title":"A","sectionKey":1,"sectionTitle":"港"},
                          {"title":"B","sectionKey":2,"sectionTitle":"港"}]
                """;
        final String albumId = authorized().contentType(ContentType.JSON)
                .body("{" + rows + "}").post("/api/v1/albums/with-tracks").then().statusCode(201)
                .extract().path("albumId");
        final String path = "/api/v1/admin/albums/" + albumId;
        final int revision = authorized().get(path).then().statusCode(200)
                .extract().jsonPath().getInt("revision");
        final String invalid = "blank".equals(input)
                ? rows.replace("港", "\u00a0")
                : rows.replace("\"sectionKey\":2", "\"sectionKey\":" + input);
        authorized().contentType(ContentType.JSON).body("{" + invalid + "}")
                .post("/api/v1/albums/with-tracks").then().statusCode(400);
        authorized().contentType(ContentType.JSON)
                .body("{\"expectedRevision\":" + revision + "," + invalid + "}")
                .put("/api/v1/albums/" + albumId).then().statusCode(400);
        authorized().get(path).then().statusCode(200)
                .body("revision", equalTo(revision))
                .body("tracks.sectionKey", equalTo(List.of(1, 2)))
                .body("tracks.sectionTitle", equalTo(List.of("港", "港")));
    }

    @Test
    @DisplayName("曲順を保って離れた見出しを訂正し、同名の別の見出しと内訳の出典を保つ")
    void sectionsFollowTracks() {
        final String albumId = authorized().contentType(ContentType.JSON)
                .body("""
                        {"title":"見出しのある作品","releaseDate":"2026-01-01","artistDisplayName":"演奏者",
                         "tracks":[
                           {"title":"A","sectionKey":1,"sectionTitle":"港"},
                           {"title":"B","sectionKey":1,"sectionTitle":"港",
                            "tunes":[{"tuneTitle":"同名","sourcePerformerCredit":"出典B"}]},
                           {"title":"C","sectionKey":2,"sectionTitle":"港"},
                           {"title":"D","sectionKey":2,"sectionTitle":"港"},
                           {"title":"E"}]}
                        """)
                .when().post("/api/v1/albums/with-tracks").then().statusCode(201)
                .extract().path("albumId");
        final var detail = authorized().when().get("/api/v1/admin/albums/" + albumId).then().statusCode(200)
                .body("tracks[1].sectionKey", equalTo(1))
                .body("tracks[1].sectionTitle", equalTo("港"))
                .body("tracks[2].sectionKey", equalTo(2))
                .body("tracks[4].sectionKey", nullValue())
                .extract().jsonPath();
        final var update = """
                {"expectedRevision":%d,"title":"見出しのある作品","releaseDate":"2026-01-01",
                 "artistDisplayName":"演奏者","tracks":[
                   {"trackId":"%s","title":"A","sectionKey":1,"sectionTitle":"新港"},
                   {"trackId":"%s","title":"C","sectionKey":2,"sectionTitle":"港"},
                   {"trackId":"%s","title":"B","sectionKey":1,"sectionTitle":"新港",
                    "tunes":[{"tuneTitle":"同名","sourcePerformerCredit":"出典B"}]},
                   {"trackId":"%s","title":"D"},
                   {"title":"F","sectionKey":2,"sectionTitle":"港"}]}
                """.formatted(
                detail.getInt("revision"),
                detail.getString("tracks[0].trackId"),
                detail.getString("tracks[2].trackId"),
                detail.getString("tracks[1].trackId"),
                detail.getString("tracks[3].trackId"));
        authorized().contentType(ContentType.JSON).body(update.replaceFirst("新港", "別の題"))
                .when().put("/api/v1/albums/" + albumId).then().statusCode(400);
        authorized().contentType(ContentType.JSON).body(update)
                .when().put("/api/v1/albums/" + albumId).then().statusCode(200);
        authorized().when().post("/api/v1/albums/" + albumId + "/publish").then().statusCode(200);
        given().when().get("/api/v1/albums/" + albumId).then().statusCode(200)
                .body(
                        "tracks.title",
                        equalTo(
                                List.of(
                                        "A",
                                        "C",
                                        "B",
                                        "D",
                                        "F")))
                .body("tracks[0].sectionTitle", equalTo("新港"))
                .body("tracks[1].sectionTitle", equalTo("港"))
                .body("tracks[2].sectionKey", equalTo(1))
                .body("tracks[2].sectionTitle", equalTo("新港"))
                .body("tracks[2].tunes[0].sourcePerformerCredit", equalTo("出典B"))
                .body("tracks[3].sectionKey", nullValue())
                .body("tracks[3].sectionTitle", nullValue())
                .body("tracks[4].sectionKey", equalTo(2));
    }

    /*
     * RAW-TITLE-FOR-EDITING: 管理は編集の契約なので、入力されたタイトルをそのまま返す。ここで合成した名を返すと、
     * 画面がそれを書き戻し、省略していたトラックが明示タイトルへ変わって、以後チューン名に追従しなくなる（#360）。
     * 公開はその逆で、出すときの名しか要らない。
     */
    @Test
    @DisplayName("タイトルを省いたトラックは、管理向けでは未指定のまま返り、公開向けではチューン名から組んだ名で返る")
    void adminDetailKeepsUntitledTrackUntitled() {
        final String albumId = authorized().contentType(ContentType.JSON)
                .body(
                        "{\"title\":\"管理Queryタイトル省略\",\"releaseDate\":\"2026-01-01\","
                                + "\"artistDisplayName\":\"テストアーティスト\",\"tracks\":["
                                + "{\"tunes\":[{\"tuneTitle\":\"前半\"},{\"tuneTitle\":\"後半\"}]}]}")
                .when().post("/api/v1/albums/with-tracks").then().statusCode(201)
                .extract().path("albumId");

        authorized().when().get("/api/v1/admin/albums/" + albumId).then().statusCode(200)
                .body("tracks[0].title", nullValue())
                .body("tracks[0].displayTitle", equalTo("前半 / 後半"))
                .body("tracks[0].tunes[0].tuneTitle", equalTo("前半"));

        authorized().when().post("/api/v1/albums/" + albumId + "/publish").then().statusCode(200);

        given().when().get("/api/v1/albums/" + albumId).then().statusCode(200)
                .body("tracks[0].title", equalTo("前半 / 後半"));
    }

    @Test
    @DisplayName("管理向け詳細は編集フォームが使うソートキーを返す")
    void adminDetailKeepsEditingOnlyKeys() {
        final String albumId = authorized().contentType(ContentType.JSON)
                .body(
                        "{\"title\":\"管理Query編集項目\",\"releaseDate\":\"2026-01-01\","
                                + "\"artistDisplayName\":\"テストアーティスト\",\"artistSortKey\":\"てすとあーてぃすと\","
                                + "\"tracks\":[{\"title\":\"1曲目\",\"artistDisplayName\":\"トラックアーティスト\","
                                + "\"artistSortKey\":\"とらっくあーてぃすと\"}],"
                                + "\"externalAudios\":["
                                + "{\"url\":\"https://soundcloud.com/example/admin-key-check\"}]}")
                .when().post("/api/v1/albums/with-tracks").then().statusCode(201)
                .extract().path("albumId");

        authorized().when().get("/api/v1/admin/albums/" + albumId).then().statusCode(200)
                .body("artistSortKey", equalTo("てすとあーてぃすと"))
                .body("tracks[0].artistSortKey", equalTo("とらっくあーてぃすと"))
                // 編集対象を同定するためのIDは管理向けにだけ現れる
                .body("tracks[0]", hasKey("trackId"))
                .body("externalAudios[0]", hasKey("externalAudioId"));
    }

    @Test
    @DisplayName("管理向け一覧は作品を選ぶための項目だけを返す")
    void adminListReturnsOnlySelectionFields() {
        final var albumId = createDraftAlbum("管理Query一覧項目");

        final var item = "items.find { it.albumId == '" + albumId + "' }";
        authorized().when().get("/api/v1/admin/albums?page=0&size=100").then().statusCode(200)
                .body(item + ".publishedAt", nullValue())
                .body(item, not(hasKey("tracks")))
                .body(item, not(hasKey("description")))
                .body(item, not(hasKey("externalAudios")))
                .body(item, not(hasKey("artistSortKey")));
    }

    @Test
    @DisplayName("存在しないIDの管理向け詳細は404 problem+jsonを返す")
    void adminDetailNotFound() {
        authorized().when().get("/api/v1/admin/albums/01234567-89ab-7def-0123-456789abcdef").then().statusCode(404)
                .contentType("application/problem+json")
                .body("type", equalTo("urn:abservice:error:ENTITY_NOT_FOUND"));
    }

    private static String createDraftAlbum(String title) {
        return authorized().contentType(ContentType.JSON)
                .body(
                        "{\"title\":\"" + title + "\",\"releaseDate\":\"2026-01-01\","
                                + "\"artistDisplayName\":\"テストアーティスト\"}")
                .when().post("/api/v1/albums").then().statusCode(201).extract().path("albumId");
    }
}
