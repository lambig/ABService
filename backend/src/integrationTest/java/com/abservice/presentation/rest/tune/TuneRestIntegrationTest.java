package com.abservice.presentation.rest.tune;

import java.util.Map;
import static com.abservice.presentation.rest.AdminAuth.authorized;
import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.not;

import com.abservice.test.CleanDatabase;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

/**
 * チューン REST エンドポイントの E2E 統合テスト
 *
 * <p>
 * {@code POST /api/v1/tunes}（作成）→ {@code GET /api/v1/tunes/{id}}（詳細）→
 * {@code PUT /api/v1/tunes/{id}}（更新）→ {@code DELETE
 * /api/v1/tunes/{id}}（削除）の疎通と、 {@code GET /api/v1/tunes}（一覧、ページネーション付き）、未存在時の
 * 404、検証エラー時の 400 を RFC 9457 Problem Details 込みで確認する。管理照会と公開用照会は対象を分ける。実
 * DB（Flyway migrate-at-start）で動作する。
 * </p>
 */
@QuarkusTest
@ExtendWith(CleanDatabase.class)
@DisplayName("チューン REST エンドポイントの統合テスト")
class TuneRestIntegrationTest {

    @Test
    @DisplayName("チューンを作成し、IDで詳細を取得できる")
    void createThenGet() {
        final String tuneId = authorized().contentType(ContentType.JSON)
                .body(
                        "{\"title\":\"E2Eテストチューン\",\"tuneKind\":\"TRAD\",\"defaultComposerCredit\":\"Trad.\","
                                + "\"tuneType\":\"リール\",\"defaultKey\":\"D\",\"defaultTempo\":110}")
                .when().post("/api/v1/tunes").then().statusCode(201).body("tuneKind", equalTo("TRAD"))
                .body("title", equalTo("E2Eテストチューン")).extract().path("tuneId");

        authorized().when().get("/api/v1/tunes/" + tuneId).then().statusCode(200).body("tuneId", equalTo(tuneId))
                .body("title", equalTo("E2Eテストチューン")).body("defaultComposerCredit", equalTo("Trad."))
                .body("tuneType", equalTo("リール")).body("defaultKey", equalTo("D")).body("defaultTempo", equalTo(110));
    }

    @Test
    @DisplayName("存在しないIDは404 problem+jsonを返す")
    void getNotFound() {
        authorized().when().get("/api/v1/tunes/01234567-89ab-7def-0123-456789abcdef").then().statusCode(404)
                .contentType("application/problem+json").body("type", equalTo("urn:abservice:error:ENTITY_NOT_FOUND"))
                .body("status", equalTo(404));
    }

    @Test
    @DisplayName("タイトル空白は400 problem+json（検証エラー）を返す")
    void createValidationError() {
        authorized().contentType(ContentType.JSON).body("{\"title\":\"   \",\"tuneKind\":\"TRAD\"}").when()
                .post("/api/v1/tunes").then().statusCode(400).contentType("application/problem+json")
                .body("type", equalTo("urn:abservice:error:VALIDATION_ERROR")).body("status", equalTo(400))
                .body("errors", not(empty())).body("errors[0].field", equalTo("title"));
    }

    @Test
    @DisplayName("チューンを更新すると全項目置換される")
    void updateReplacesFields() {
        final String tuneId = authorized().contentType(ContentType.JSON)
                .body("{\"title\":\"更新前タイトル\",\"tuneKind\":\"TRAD\",\"defaultComposerCredit\":\"Trad.\"}").when()
                .post("/api/v1/tunes").then().statusCode(201).extract().path("tuneId");

        authorized().contentType(ContentType.JSON)
                .body("""
                        {"title":"更新後タイトル","tuneKind":"ORIGINAL","defaultComposerCredit":"新作曲者","expectedRevision":0}
                        """)
                .when().put("/api/v1/tunes/" + tuneId).then().statusCode(200).body("tuneId", equalTo(tuneId))
                .body("title", equalTo("更新後タイトル")).body("tuneKind", equalTo("ORIGINAL"));

        authorized().when().get("/api/v1/tunes/" + tuneId).then().statusCode(200).body("title", equalTo("更新後タイトル"))
                .body("tuneKind", equalTo("ORIGINAL")).body("defaultComposerCredit", equalTo("新作曲者"));
    }

    @Test
    @DisplayName("存在しないIDの更新は404 problem+jsonを返す")
    void updateNotFound() {
        authorized().contentType(ContentType.JSON)
                .body("{\"title\":\"タイトル\",\"tuneKind\":\"TRAD\",\"expectedRevision\":0}").when()
                .put("/api/v1/tunes/" + UUID.randomUUID()).then().statusCode(404)
                .contentType("application/problem+json")
                .body("type", equalTo("urn:abservice:error:ENTITY_NOT_FOUND"));
    }

    @Test
    @DisplayName("タイトル空白での更新は400 problem+json（検証エラー）を返す")
    void updateValidationError() {
        final String tuneId = authorized().contentType(ContentType.JSON)
                .body("{\"title\":\"タイトル\",\"tuneKind\":\"TRAD\"}").when().post("/api/v1/tunes").then()
                .statusCode(201).extract().path("tuneId");

        authorized().contentType(ContentType.JSON)
                .body("{\"title\":\"   \",\"tuneKind\":\"TRAD\",\"expectedRevision\":0}").when()
                .put("/api/v1/tunes/" + tuneId).then().statusCode(400).contentType("application/problem+json")
                .body("type", equalTo("urn:abservice:error:VALIDATION_ERROR"))
                .body("errors[0].field", equalTo("title"));
    }

    @Test
    @DisplayName("チューンを削除すると以後のGETは404になる")
    void deleteThenGetNotFound() {
        final String tuneId = authorized().contentType(ContentType.JSON)
                .body("{\"title\":\"削除対象\",\"tuneKind\":\"TRAD\"}")
                .when().post("/api/v1/tunes").then().statusCode(201).extract().path("tuneId");

        authorized().queryParam("revision", 0).when().delete("/api/v1/tunes/" + tuneId).then().statusCode(204);

        authorized().when().get("/api/v1/tunes/" + tuneId).then().statusCode(404);
    }

    @Test
    @DisplayName("削除はべき等で、存在しないIDの削除も204を返す")
    void deleteIsIdempotent() {
        final String tuneId = authorized().contentType(ContentType.JSON)
                .body("{\"title\":\"べき等確認\",\"tuneKind\":\"TRAD\"}").when().post("/api/v1/tunes").then()
                .statusCode(201).extract().path("tuneId");

        authorized().queryParam("revision", 0).when().delete("/api/v1/tunes/" + tuneId).then().statusCode(204);
        authorized().queryParam("revision", 0).when().delete("/api/v1/tunes/" + tuneId).then().statusCode(204);
        authorized().queryParam("revision", 0).when().delete("/api/v1/tunes/" + UUID.randomUUID()).then()
                .statusCode(204);
    }

    @Test
    @DisplayName("一覧はページネーション付きで返り、件数は作成分だけ増加する")
    void listReturnsPaginatedResultsAndCountIncreasesByCreated() {
        final int size = 100;
        final int before = authorized().when().get("/api/v1/tunes?page=0&size=1").then().statusCode(200).extract()
                .path("totalElements");

        final List<String> createdIds = List.of(
                createTune("一覧確認チューン1"),
                createTune("一覧確認チューン2"),
                createTune("一覧確認チューン3"));

        final int after = authorized().when().get("/api/v1/tunes?page=0&size=1").then().statusCode(200).extract()
                .path("totalElements");
        assertThat(after).isEqualTo(before + createdIds.size());

        final int totalPages = (int) Math.ceil((double) after / size);
        final int lastPage = Math.max(totalPages - 1, 0);
        final var response = authorized().when().get("/api/v1/tunes?page=" + lastPage + "&size=" + size).then()
                .statusCode(200).body("page", equalTo(lastPage)).body("size", equalTo(size))
                .body("totalElements", equalTo(after)).body("totalPages", equalTo(totalPages)).extract();

        final List<String> ids = response.path("items.tuneId");
        assertThat(ids).containsAll(createdIds);
    }

    @Test
    @DisplayName("一覧のpage/sizeを省略するとデフォルト値（page=0, size=20）が使われる")
    void listUsesDefaultPageAndSizeWhenOmitted() {
        authorized().when().get("/api/v1/tunes").then().statusCode(200).body("page", equalTo(0))
                .body("size", equalTo(20));
    }

    @Test
    @DisplayName("チューンの作成は201と、作られたチューンを指すLocationを返す")
    void createRespondsWithCreatedAndLocation() {
        final var response = authorized().contentType(ContentType.JSON)
                .body("{\"title\":\"位置確認チューン\",\"tuneKind\":\"TRAD\"}")
                .when().post("/api/v1/tunes").then().statusCode(201).extract();

        assertThat(response.header("Location")).isEqualTo("/api/v1/tunes/" + response.path("tuneId"));
    }

    private static String createTune(String title) {
        return authorized().contentType(ContentType.JSON)
                .body("{\"title\":\"" + title + "\",\"tuneKind\":\"TRAD\"}").when().post("/api/v1/tunes")
                .then().statusCode(201).extract().path("tuneId");
    }

    @Test
    void unnamedFlagIsOnlyForEditors() {
        final var body = Map.of(
                "unnamed",
                true,
                "tuneKind",
                "TRAD",
                "scoreAbc",
                "X:1\nM:4/4\nL:1/8\nK:D\nDEFG A2 A2 |");
        final String id = authorized().contentType(ContentType.JSON).body(body)
                .post("/api/v1/tunes").then().statusCode(201).extract().path("tuneId");
        final String path = "/api/v1/tunes/" + id;
        authorized().post(path + "/publish?revision=0").then().statusCode(200);
        authorized().get(path).then().body("unnamed", equalTo(true));
        final var response = given().get("/api/v1/published-tunes").then().statusCode(200)
                .body("items[0].title", equalTo("Gan Ainm")).extract().asString();
        assertThat(response).doesNotContain("unnamed");
    }

    @Test
    @DisplayName("作品なしで同名曲の片方を公開し、訂正後も公開、取下げ後は件数にも含めない")
    void independentPublication() {
        final String body = """
                {"title":"Reel 100%_A","tuneKind":"TRAD"}
                """;
        final String path = "/api/v1/tunes";
        final String catalog = "/api/v1/published-tunes";
        final String id = authorized().contentType(ContentType.JSON).body(body).post(path)
                .then().statusCode(201).extract().path("tuneId");
        authorized().contentType(ContentType.JSON).body(body).post(path).then().statusCode(201);
        authorized().contentType(ContentType.JSON).body(body.replace("%_", "XX")).post(path).then().statusCode(201);
        final String item = path + "/" + id;
        given().get(item).then().statusCode(401);
        given().post(item + "/publish").then().statusCode(401);
        given().get(catalog).then().statusCode(200).body("totalElements", equalTo(0));
        authorized().queryParam("title", "reel 100%_").queryParam("size", 1).get(path).then()
                .statusCode(200).body("totalElements", equalTo(2)).body("totalPages", equalTo(2));
        authorized().post(item + "/publish?revision=0").then().statusCode(400)
                .body("errors[0].field", equalTo("scoreAbc"));
        final String score = "X:1\nM:4/4\nL:1/8\nK:D\nDEFG A2 A2 |";
        final var fields = Map.of(
                "title",
                "Reel 100%_A",
                "tuneKind",
                "TRAD",
                "expectedRevision",
                0,
                "scoreAbc",
                score);
        authorized().contentType(ContentType.JSON).body(fields).put(item).then().statusCode(200);
        given().get(catalog).then().body("items", empty());
        authorized().post(item + "/publish?revision=0").then().statusCode(409);
        authorized().post(item + "/publish?revision=1").then().statusCode(200).body("published", equalTo(true));
        given().queryParam("title", "REEL").get(catalog).then().statusCode(200)
                .body("totalElements", equalTo(1)).body("items[0].tuneId", equalTo(id));
        given().get(catalog).then().body("items[0].scoreAbc", equalTo(score));
        authorized().contentType(ContentType.JSON).body(fields).put(item).then().statusCode(409);
        authorized().contentType(ContentType.JSON).body(body).put(item).then().statusCode(400);
        authorized().contentType(ContentType.JSON).body("""
                {"title":"Example","tuneKind":"TRAD","expectedRevision":1}
                """).put(item).then().statusCode(409);
        authorized().contentType(ContentType.JSON).body("""
                {"title":"Example","tuneKind":"TRAD","expectedRevision":2}
                """).put(item).then().statusCode(400).body("errors[0].field", equalTo("scoreAbc"));
        authorized().delete(item + "?revision=1").then().statusCode(409)
                .body("type", equalTo("urn:abservice:error:CONFLICTING_UPDATE"));
        final String corrected = score.replace("DEFG", "GFED");
        authorized().contentType(ContentType.JSON).body(
                Map.of(
                        "title",
                        "Jig 100%_A",
                        "tuneKind",
                        "TRAD",
                        "expectedRevision",
                        2,
                        "scoreAbc",
                        corrected))
                .put(item).then().statusCode(200);
        given().get(catalog).then().body("items[0].scoreAbc", equalTo(corrected));
        given().get(catalog).then().statusCode(200).body("items[0].title", equalTo("Jig 100%_A"));
        authorized().post(item + "/unpublish?revision=3").then().statusCode(200).body("published", equalTo(false));
        given().get(catalog).then().statusCode(200).body("items", empty()).body("totalElements", equalTo(0));
        authorized().get(item).then().statusCode(200).body("published", equalTo(false));
        authorized().post(path + "/" + UUID.randomUUID() + "/publish?revision=0").then().statusCode(404);
    }

    @Test
    @DisplayName("譜面のない下書きでも更新・削除に確認した版が必要")
    void draftRevision() {
        final String item = "/api/v1/tunes/" + createTune("Draft");
        authorized().contentType(ContentType.JSON).body("""
                {"title":"Changed","tuneKind":"TRAD"}
                """).put(item).then().statusCode(400).body("errors[0].field", equalTo("expectedRevision"));
        List.of("", "?revision=-1").forEach(query -> {
            authorized().delete(item + query).then().statusCode(400).body("errors[0].field", equalTo("revision"));
            authorized().post(item + "/publish" + query).then().statusCode(400)
                    .body("errors[0].field", equalTo("revision"));
            authorized().post(item + "/unpublish" + query).then().statusCode(400)
                    .body("errors[0].field", equalTo("revision"));
        });
        authorized().get(item).then().statusCode(200).body("title", equalTo("Draft"));
    }

    @Test
    @DisplayName("描画時に音符が消える行と異なる音価になる譜面を登録・公開中の更新で拒む")
    void renderableScore() {
        final String path = "/api/v1/tunes";
        final String header = "M:4/4\nL:1/8\nK:D\n";
        final String valid = header + "C :| DEFG |";
        final var fields = Map.of(
                "title",
                "Example",
                "tuneKind",
                "TRAD",
                "scoreAbc",
                valid);
        final String id = authorized().contentType(ContentType.JSON).body(fields).post(path)
                .then().statusCode(201).extract().path("tuneId");
        final String item = path + "/" + id;
        authorized().post(item + "/publish?revision=0").then().statusCode(200);
        List.of(
                header + "C:| DEFG |",
                header + "D5 E3 |]",
                header.replace("K:D", "Q:5/8=120\nK:D") + "DEFG A2 A2 |]").forEach(line -> {
                    authorized().contentType(ContentType.JSON).body(
                            Map.of(
                                    "title",
                                    "Example",
                                    "tuneKind",
                                    "TRAD",
                                    "scoreAbc",
                                    line))
                            .post(path).then().statusCode(400)
                            .body("errors[0].field", equalTo("scoreAbc"));
                    authorized().contentType(ContentType.JSON).body(
                            Map.of(
                                    "title",
                                    "Example",
                                    "tuneKind",
                                    "TRAD",
                                    "scoreAbc",
                                    line,
                                    "expectedRevision",
                                    1))
                            .put(item).then().statusCode(400)
                            .body("errors[0].field", equalTo("scoreAbc"));
                });
        authorized().get(item).then().statusCode(200).body("scoreAbc", equalTo(valid));
    }

    @Test
    @DisplayName("原曲名が欠けたアレンジの登録と種別変更は保存前に拒む")
    void arrangementRequiresOriginalWork() {
        final String path = "/api/v1/tunes";
        final String body = """
                {"title":"Example","tuneKind":"ARRANGEMENT"}
                """;
        authorized().contentType(ContentType.JSON).body(body).post(path).then().statusCode(400)
                .body("errors[0].field", equalTo("originalWorkTitle"));
        final String id = authorized().contentType(ContentType.JSON).body(body.replace("ARRANGEMENT", "TRAD"))
                .post(path).then().statusCode(201).extract().path("tuneId");
        authorized().contentType(ContentType.JSON).body("""
                {"title":"Example","tuneKind":"ARRANGEMENT","originalWorkTitle":"   ","expectedRevision":0}
                """).put(path + "/" + id).then().statusCode(400).body("errors[0].field", equalTo("originalWorkTitle"));
        authorized().get(path + "/" + id).then().statusCode(200).body("tuneKind", equalTo("TRAD"));
        authorized().contentType(ContentType.JSON).body("""
                {"title":"Example","tuneKind":"ARRANGEMENT","originalWorkTitle":"Original","expectedRevision":0}
                """).put(path + "/" + id).then().statusCode(200);
        authorized().contentType(ContentType.JSON).body("""
                {"title":"Example","tuneKind":"ARRANGEMENT","originalWorkTitle":"","expectedRevision":1}
                """).put(path + "/" + id).then().statusCode(400).body("errors[0].field", equalTo("originalWorkTitle"));
        authorized().get(path + "/" + id).then().statusCode(200).body("originalWorkTitle", equalTo("Original"));
    }
}
