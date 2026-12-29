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

    @Test
    @DisplayName("記事で選んだ参加日だけをまとめて掲載し、予定の掲載期限が過ぎても残す")
    void selectedDatesOutliveCalendar() {
        final var article = createArticle("EVENT");
        final var id = create("Internal");
        final String event = locatedEvent();
        final var first = eventDay(
                event,
                "2001-03-14",
                "A-10");
        final var second = eventDay(
                event,
                "2001-03-15",
                "B-12");
        authorized().contentType(ContentType.JSON).body(Map.of("expectedRevision", revision(id)))
                .put(COMMANDS + "/" + id + "/event/" + event).then().statusCode(200);
        add(
                id,
                createAlbum("Original"),
                complete(300),
                200);
        link(article, id).statusCode(200);
        authorized().post(ARTICLES + article + "/publish").then().statusCode(200);
        final var endpoint = path(article, id) + "/days";
        final int before = revisionOf(article);
        choose(
                endpoint,
                before,
                first).statusCode(409);
        transition(
                id,
                "confirm",
                revision(id),
                200);
        given().get(ARTICLES + article).then().statusCode(200).body("events.size()", equalTo(0));
        final var foreign = eventDay(
                locatedEvent(),
                "2001-03-14",
                "C-99");
        choose(
                endpoint,
                before,
                foreign).statusCode(409);
        choose(
                endpoint,
                before,
                first,
                second).statusCode(200);
        assertThat(revisionOf(article)).isGreaterThan(before);
        choose(
                endpoint,
                before,
                first).statusCode(409);
        given().get("/api/v1/events/upcoming").then().statusCode(200).body("items.size()", equalTo(0));
        final var result = given().get(ARTICLES + article).then().statusCode(200)
                .body("events.size()", equalTo(1)).body("events[0].name", equalTo("Spring"))
                .body("events[0].days[0].spaceNumber", equalTo("A-10"))
                .body("events[0].days[1].date", equalTo("2001-03-15")).extract().asString();
        assertThat(result).doesNotContain(
                "Internal",
                id,
                first,
                second,
                event);
        final var summary = given().get("/api/v1/articles").then().statusCode(200)
                .body("items[0].events[0].dates.size()", equalTo(2)).extract().asString();
        assertThat(summary).doesNotContain(
                "spaceNumber",
                "A-10",
                id,
                first);
        choose(
                endpoint,
                revisionOf(article),
                second).statusCode(200);
        authorized().get(DETAILS + article).then().statusCode(200).body("events.size()", equalTo(1))
                .body("events[0].dayId", equalTo(second));
        correctSpace(
                event,
                second,
                "2001-03-15",
                "C-12");
        given().get(ARTICLES + article).then().statusCode(200).body("events.size()", equalTo(1))
                .body("events[0].days[0].spaceNumber", equalTo("C-12")).body("body", equalTo("本文"))
                .body("title", equalTo("表題"));
        choose(endpoint, revisionOf(article)).statusCode(200);
        given().get(ARTICLES + article).then().statusCode(200).body("events.size()", equalTo(0));
        choose(
                endpoint,
                revisionOf(article),
                first).statusCode(200);
        cancelAndCheckGeneration(id);
        given().get(ARTICLES + article).then().statusCode(200).body("events.size()", equalTo(0));
        authorized().queryParam("expectedRevision", revisionOf(article)).delete(path(article, id)).then()
                .statusCode(200);
        authorized().get(DETAILS + article).then().statusCode(200).body("events.size()", equalTo(0));
    }
    private static void cancelAndCheckGeneration(String id) {
        final String publishedGeneration = given().get("/api/v1/public-data-generation").then().extract()
                .path("generation");
        transition(
                id,
                "cancel",
                revision(id),
                200);
        final String cancelledGeneration = given().get("/api/v1/public-data-generation").then().extract()
                .path("generation");
        assertThat(cancelledGeneration).isNotEqualTo(publishedGeneration);

    }
    private static ValidatableResponse choose(
            String endpoint,
            int rev,
            String... days) {
        return authorized().contentType(ContentType.JSON).body(
                Map.of(
                        "expectedRevision",
                        rev,
                        "dayIds",
                        days))
                .put(endpoint).then();
    }
    private static String locatedEvent() {
        final String event = authorized().contentType(ContentType.JSON).body(Map.of("name", "Spring"))
                .post("/api/v1/events").then().statusCode(201).extract().path("id");
        authorized().contentType(ContentType.JSON).body(
                Map.of(
                        "expectedRevision",
                        eventRevision(event),
                        "country",
                        "JP",
                        "region",
                        "Tokyo",
                        "locality",
                        "City"))
                .put("/api/v1/events/" + event + "/location").then().statusCode(200);

        return event;
    }
    private static int eventRevision(String id) {
        return authorized().get("/api/v1/admin/events/" + id).then().statusCode(200).extract().path("revision");
    }
    private static String eventDay(
            String event,
            String date,
            String space) {
        final String day = authorized().contentType(ContentType.JSON).body(
                Map.of(
                        "expectedRevision",
                        eventRevision(event),
                        "date",
                        date))
                .post("/api/v1/events/" + event + "/days").then().statusCode(200)
                .extract().path("days[-1].id");
        correctSpace(
                event,
                day,
                date,
                space);
        return day;
    }
    private static void correctSpace(
            String event,
            String day,
            String date,
            String space) {
        authorized().contentType(ContentType.JSON).body(
                Map.of(
                        "expectedRevision",
                        eventRevision(event),
                        "date",
                        date,
                        "status",
                        "CONFIRMED",
                        "spaceNumber",
                        space,
                        "listingRequested",
                        true))
                .put("/api/v1/events/" + event + "/days/" + day).then().statusCode(200);
    }

    @Test
    @DisplayName("持ち込む作品だけを記事ごとに選び、非公開化・削除後も紹介のない記事は公開を保つ")
    void menuIsIndependentOfIntroductions() {
        final var article = createArticle("EVENT");
        final var other = createArticle("ALBUM");
        final var first = createPublishedAlbum("First");
        final var second = createPublishedAlbum("Second");
        final var path = ARTICLES + article + "/menu/";
        final var revision = revisionOf(article);
        given().put(path + first).then().statusCode(401);
        authorized().put(path + first).then().statusCode(400);
        authorized().queryParam("expectedRevision", revision).put(path + first).then().statusCode(200);
        final var added = revisionOf(article);
        assertThat(added).isGreaterThan(revision);
        authorized().queryParam("expectedRevision", revision).put(path + second).then().statusCode(409);
        authorized().queryParam("expectedRevision", added).put(path + second).then().statusCode(200);
        authorized().queryParam("expectedRevision", revisionOf(other))
                .put(ARTICLES + other + "/menu/" + first).then().statusCode(200);
        authorized().post(ARTICLES + article + "/publish").then().statusCode(200);
        given().get(ARTICLES + article).then().statusCode(200)
                .body("menuAlbums.albumId", containsInAnyOrder(first, second));
        authorized().queryParam("expectedRevision", revisionOf(article)).delete(path + first).then().statusCode(200);
        authorized().get(DETAILS + other).then().statusCode(200)
                .body("menuAlbums.albumId", containsInAnyOrder(first))
                .body("albumReferences.size()", equalTo(0));
        authorized().post("/api/v1/albums/" + second + "/unpublish").then().statusCode(200);
        given().get(ARTICLES + article).then().statusCode(200).body("menuAlbums.size()", equalTo(0));
        authorized().get(DETAILS + article).then().statusCode(200)
                .body("menuAlbums[0].published", equalTo(false));
        authorized().post("/api/v1/albums/" + second + "/publish").then().statusCode(200);
        given().get(ARTICLES + article).then().statusCode(200)
                .body("menuAlbums.albumId", containsInAnyOrder(second));
        final var previous = revisionOf(article);
        authorized().delete("/api/v1/albums/" + second).then().statusCode(200);
        given().get(ARTICLES + article).then().statusCode(200).body("menuAlbums.size()", equalTo(0));
        authorized().get(DETAILS + article).then().statusCode(200).body("menuAlbums.size()", equalTo(0));
        assertThat(revisionOf(article)).isGreaterThan(previous);
        authorized().queryParam("expectedRevision", previous).put(path + first).then().statusCode(409);
        authorized().contentType(ContentType.JSON).body(
                Map.of(
                        "expectedRevision",
                        previous,
                        "articleType",
                        "EVENT",
                        "title",
                        "変更前の版からの更新",
                        "body",
                        "本文",
                        "bodyFormat",
                        "MARKDOWN"))
                .put(ARTICLES + article).then().statusCode(409);
    }

    @Test
    @DisplayName("他の種別と非公開作品をお品書きへ追加できない")
    void rejectsIneligibleMenu() {
        final var event = createArticle("EVENT");
        final var note = createArticle("NOTE");
        authorized().queryParam("expectedRevision", revisionOf(note))
                .put(ARTICLES + note + "/menu/" + createPublishedAlbum("Public")).then().statusCode(409);
        authorized().queryParam("expectedRevision", revisionOf(event))
                .put(ARTICLES + event + "/menu/" + createAlbum("Draft")).then().statusCode(409);
    }

    @Test
    @DisplayName("新譜紹介の有無を変えてもお品書きは残り、イベント参加をやめると外れる")
    void menuFollowsEventCategory() {
        final var article = createArticle("EVENT");
        final var album = createPublishedAlbum("Existing");
        authorized().queryParam("expectedRevision", revisionOf(article))
                .put(ARTICLES + article + "/menu/" + album).then().statusCode(200);
        changeType(article, "ALBUM");
        authorized().get(DETAILS + article).then().statusCode(200)
                .body("menuAlbums.albumId", containsInAnyOrder(album));
        changeType(article, "NOTE");
        changeType(article, "EVENT");
        authorized().get(DETAILS + article).then().statusCode(200).body("menuAlbums.size()", equalTo(0));
    }

    private static void changeType(String article, String type) {
        authorized().contentType(ContentType.JSON).body(
                Map.of(
                        "expectedRevision",
                        revisionOf(article),
                        "articleType",
                        type,
                        "title",
                        "表題",
                        "body",
                        "本文",
                        "bodyFormat",
                        "MARKDOWN"))
                .put(ARTICLES + article).then().statusCode(200);
    }

    @Test
    @DisplayName("同じ作品の紹介と掲載を別々に外せ、紹介中の非公開化・削除は記事を下書きに戻す")
    void directAndMenuReferencesAreIndependent() {
        final var article = createArticle("ALBUM");
        final var album = createPublishedAlbum("Both");
        final var direct = ARTICLES + article + "/albums/" + album;
        final var menu = ARTICLES + article + "/menu/" + album;
        authorized().queryParam("expectedRevision", revisionOf(article)).put(direct).then().statusCode(200);
        authorized().queryParam("expectedRevision", revisionOf(article)).put(menu).then().statusCode(200);
        authorized().queryParam("expectedRevision", revisionOf(article)).delete(menu).then().statusCode(200);
        authorized().get(DETAILS + article).then().body("albumReferences.size()", equalTo(1));
        authorized().queryParam("expectedRevision", revisionOf(article)).put(menu).then().statusCode(200);
        authorized().queryParam("expectedRevision", revisionOf(article)).delete(direct).then().statusCode(200);
        authorized().get(DETAILS + article).then().body("menuAlbums.albumId", containsInAnyOrder(album));
        authorized().queryParam("expectedRevision", revisionOf(article)).put(direct).then().statusCode(200);
        authorized().post(ARTICLES + article + "/publish").then().statusCode(200);
        authorized().post("/api/v1/albums/" + album + "/unpublish").then().statusCode(200);
        given().get(ARTICLES + article).then().statusCode(404);
        authorized().get(DETAILS + article).then().body("menuAlbums[0].published", equalTo(false));
        authorized().post("/api/v1/albums/" + album + "/publish").then().statusCode(200);
        authorized().post(ARTICLES + article + "/publish").then().statusCode(200);
        authorized().delete("/api/v1/albums/" + album).then().statusCode(200);
        given().get(ARTICLES + article).then().statusCode(404);
        authorized().get(DETAILS + article).then().body("menuAlbums.size()", equalTo(0));
    }
}
