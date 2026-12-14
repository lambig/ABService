package com.abservice.presentation.rest.article;

import static com.abservice.presentation.rest.AdminAuth.authorized;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.nullValue;

import com.abservice.test.CleanDatabase;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsInAnyOrder;
import io.restassured.response.ValidatableResponse;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

/** 記事側の言及と頒布条件、作品の直接参照の境界を実DBで確認する。 */
@QuarkusTest
@ExtendWith(CleanDatabase.class)
class ArticleDistributionRestIntegrationTest {
    private static final String COMMANDS = "/api/v1/distributions";
    private static final String ADMIN = "/api/v1/admin/distributions";
    private static final String ARTICLES = "/api/v1/articles/";
    private static final String DETAILS = "/api/v1/admin/articles/";

    @Test
    @DisplayName("記事2本で同じ機会に言及でき、条件の訂正・取消と記事の削除は互いに独立する")
    void keepsOccasionsAndArticlesIndependent() {
        final var id = create("Shared");
        final var other = create("Another");
        final var article = createArticle("EVENT");
        final var second = createArticle("NOTE");
        final var initial = revisionOf(article);
        link(article, id).statusCode(200)
                .body("distributionIds", containsInAnyOrder(id));
        final var linked = revisionOf(article);
        assertThat(linked).isGreaterThan(initial);
        link(article, id).statusCode(200)
                .body("revision", equalTo(linked)).body("distributionIds.size()", equalTo(1));
        link(article, other).statusCode(200);
        link(second, id).statusCode(200);
        final var before = authorized().get(DETAILS + article).then().statusCode(200)
                .body("distributionIds", containsInAnyOrder(id, other))
                .extract().asString();
        final String line = add(
                id,
                createAlbum("Original"),
                complete(300),
                200).extract().path("lines[0].id");
        transition(
                id,
                "confirm",
                revision(id),
                200);
        authorized().contentType(ContentType.JSON)
                .body("{\"expectedRevision\":" + revision(id) + "," + complete(500) + "}")
                .put(COMMANDS + "/" + id + "/lines/" + line).then().statusCode(200);
        transition(
                id,
                "cancel",
                revision(id),
                200);
        assertThat(authorized().get(DETAILS + article).asString()).isEqualTo(before);
        final var cancelled = authorized().get(ADMIN + "/" + id).then().statusCode(200)
                .body("lines[0].price.amount", equalTo(500))
                .body("status", equalTo("CANCELLED")).extract().asString();
        authorized().queryParam("expectedRevision", revisionOf(article))
                .delete(path(article, id)).then().statusCode(200)
                .body("distributionIds", containsInAnyOrder(other));
        authorized().get(DETAILS + article).then().statusCode(200)
                .body("distributionIds", containsInAnyOrder(other));
        authorized().get(DETAILS + second).then().statusCode(200)
                .body("distributionIds", containsInAnyOrder(id));
        authorized().delete(ARTICLES + second).then().statusCode(204);
        assertThat(authorized().get(ADMIN + "/" + id).asString()).isEqualTo(cancelled);
    }

    @Test
    @DisplayName("明細だけの作品は直接参照に含めず、削除しても公開記事に影響せず機会も公開しない")
    void neverInfersAlbumFromDistribution() {
        final var article = createArticle("ALBUM");
        final var direct = createPublishedAlbum("Direct");
        final var indirect = createAlbum("Indirect");
        final var id = create("Internal");
        add(
                id,
                indirect,
                complete(500),
                200);
        authorized().queryParam("expectedRevision", revisionOf(article))
                .put(ARTICLES + article + "/albums/" + direct).then().statusCode(200);
        link(article, id).statusCode(200);
        authorized().post(ARTICLES + article + "/publish").then().statusCode(200);
        final var before = given().get(ARTICLES + article).then().statusCode(200)
                .body("albumIds", containsInAnyOrder(direct)).extract().asString();
        assertThat(before).doesNotContain(
                "distributionIds",
                id,
                "Internal",
                indirect);
        authorized().delete("/api/v1/albums/" + indirect).then().statusCode(200);
        assertThat(given().get(ARTICLES + article).asString()).isEqualTo(before);
        authorized().get(DETAILS + article).then().statusCode(200)
                .body("distributionIds", containsInAnyOrder(id))
                .body("albumReferences.size()", equalTo(1));
    }

    @Test
    @DisplayName("認可と入力を検査し、古い編集世代は機会の存在確認より先に拒む")
    void checksRevisionBeforeLookup() {
        final var article = createArticle("EVENT");
        final var id = create("First");
        final var path = path(article, id);
        final var unknown = path(article, UUID.randomUUID().toString());
        final int initial = revisionOf(article);
        given().put(path).then().statusCode(401);
        given().delete(path).then().statusCode(401);
        authorized().put(path).then().statusCode(400);
        authorized().delete(path).then().statusCode(400);
        link(article, "invalid").statusCode(400);
        authorized().queryParam("expectedRevision", initial).put(unknown).then().statusCode(404);
        link(article, id).statusCode(200);
        authorized().queryParam("expectedRevision", initial).put(unknown).then().statusCode(409);
        authorized().queryParam("expectedRevision", initial).delete(path).then().statusCode(409);
        authorized().get(DETAILS + article).then().statusCode(200)
                .body("distributionIds", containsInAnyOrder(id));
    }

    private static String path(String article, String id) {
        return ARTICLES + article + "/distributions/" + id;
    }

    private static ValidatableResponse link(String article, String id) {
        return authorized().queryParam("expectedRevision", revisionOf(article))
                .put(path(article, id)).then();
    }

    private static String createArticle(String type) {
        return authorized().contentType(ContentType.JSON)
                .body(
                        "{\"articleType\":\"%s\",\"title\":\"表題\",\"body\":\"本文\",\"bodyFormat\":\"MARKDOWN\"}"
                                .formatted(type))
                .post("/api/v1/articles").then().statusCode(201).extract().path("articleId");
    }

    private static int revisionOf(String articleId) {
        return authorized().when().get("/api/v1/admin/articles/" + articleId).then().statusCode(200).extract()
                .path("revision");
    }

    private static String createAlbum(String title) {
        return authorized().contentType(ContentType.JSON)
                .body(
                        "{\"title\":\"%s\",\"releaseDate\":\"2026-01-01\",\"artistDisplayName\":\"紐付け整合アーティスト\"}"
                                .formatted(title))
                .when().post("/api/v1/albums").then().statusCode(201).extract().path("albumId");
    }

    private static String createPublishedAlbum(String title) {
        final var albumId = createAlbum(title);
        authorized().when().post("/api/v1/albums/" + albumId + "/publish").then().statusCode(200);
        return albumId;
    }

    private static String create(String name) {
        final var response = authorized().contentType(ContentType.JSON).body(
                Map.of(
                        "name",
                        name,
                        "channel",
                        "mail order",
                        "distributor",
                        "",
                        "region",
                        ""))
                .when().post(COMMANDS).then().statusCode(201)
                .body("status", equalTo("DRAFT")).body("lines.size()", equalTo(0))
                .body("startsOn", nullValue()).body("endsOn", nullValue()).extract();
        final String id = response.path("id");
        assertThat(response.header("Location")).isEqualTo(ADMIN + "/" + id);
        return id;
    }

    private static int revision(String id) {
        return authorized().get(ADMIN + "/" + id).then().statusCode(200).extract().path("revision");
    }

    private static ValidatableResponse add(
            String id, String albumId, String conditions, int status) {
        return authorized().contentType(ContentType.JSON)
                .body("{\"expectedRevision\":" + revision(id) + ",\"albumId\":\"" + albumId + "\"," + conditions + "}")
                .post(COMMANDS + "/" + id + "/lines").then().statusCode(status);
    }

    private static ValidatableResponse transition(
            String id, String action, int expectedRevision, int status) {
        return authorized().contentType(ContentType.JSON).body(Map.of("expectedRevision", expectedRevision))
                .post(COMMANDS + "/" + id + "/" + action).then().statusCode(status);
    }

    private static String complete(int amount) {
        return "\"price\":{\"amount\":" + amount + ",\"currencyCode\":\"JPY\"},\"acquisitionMethod\":\"order online\"";
    }

}
