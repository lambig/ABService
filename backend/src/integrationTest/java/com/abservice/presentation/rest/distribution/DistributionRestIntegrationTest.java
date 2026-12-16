package com.abservice.presentation.rest.distribution;

import static com.abservice.presentation.rest.AdminAuth.authorized;
import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.containsInAnyOrder;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.nullValue;

import com.abservice.test.CleanDatabase;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import io.restassured.response.ValidatableResponse;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

/** Ordinary REST entrance coverage for admin occasion editing. */
@QuarkusTest
@ExtendWith(CleanDatabase.class)
@DisplayName("Distribution REST contracts")
class DistributionRestIntegrationTest {
    private static final String COMMANDS = "/api/v1/distributions";
    private static final String ADMIN = "/api/v1/admin/distributions";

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

    private static String event(String name) {
        return authorized().contentType(ContentType.JSON).body(Map.of("name", name))
                .post("/api/v1/events").then().statusCode(201).extract().path("id");
    }

    private static ValidatableResponse link(
            String id,
            String eventId,
            int revision) {
        return authorized().contentType(ContentType.JSON).body(Map.of("expectedRevision", revision))
                .put(COMMANDS + "/" + id + "/event/" + eventId).then();
    }

    private static ValidatableResponse unlink(String id, int revision) {
        return authorized().queryParam("expectedRevision", revision)
                .delete(COMMANDS + "/" + id + "/event").then();
    }

    @Test
    @DisplayName("複数の頒布機会から参加未登録の開催回を参照し、改名後も独立に変更・解除できる")
    void referencesAreIndependent() {
        final var first = create("First");
        final var second = create("Second");
        final var eventId = event("Shared");
        final var other = event("Shared");
        authorized().get(ADMIN + "/" + first).then().statusCode(200)
                .body("eventId", nullValue()).body("eventName", nullValue());
        final int saved = link(
                first,
                eventId,
                revision(first)).statusCode(200)
                .body("eventId", equalTo(eventId)).body("eventName", equalTo("Shared"))
                .extract().path("revision");
        link(
                second,
                eventId,
                revision(second)).statusCode(200);
        final int eventRevision = authorized().get("/api/v1/admin/events/" + eventId).then()
                .statusCode(200).extract().path("revision");
        authorized().contentType(ContentType.JSON)
                .body(
                        Map.of(
                                "expectedRevision",
                                eventRevision,
                                "name",
                                "Renamed"))
                .put("/api/v1/events/" + eventId + "/name").then().statusCode(200);
        authorized().get(ADMIN + "/" + first).then().statusCode(200)
                .body("eventName", equalTo("Renamed")).body("revision", equalTo(saved))
                .body("name", equalTo("First"));
        final int changed = link(
                first,
                other,
                saved).statusCode(200)
                .body("eventId", equalTo(other)).extract().path("revision");
        unlink(first, saved).statusCode(409);
        unlink(first, changed).statusCode(200).body("eventId", nullValue()).body("eventName", nullValue());
        authorized().get(ADMIN + "/" + first).then().statusCode(200).body("eventId", nullValue());
        authorized().get(ADMIN + "/" + second).then().statusCode(200)
                .body("eventId", equalTo(eventId)).body("eventName", equalTo("Renamed"));
    }

    @Test
    @DisplayName("参照先の確認より世代を優先し、失敗時や別操作で参照を消さない")
    void eventChangesUseOccasionRevision() {
        final var id = create("Order");
        final var eventId = event("No attendance");
        final var missing = UUID.randomUUID().toString();
        final int original = revision(id);
        final int saved = link(
                id,
                eventId,
                original).statusCode(200).extract().path("revision");
        link(
                id,
                missing,
                original).statusCode(409);
        link(
                id,
                "invalid",
                original).statusCode(409);
        link(
                id,
                "invalid",
                saved).statusCode(400);
        link(
                id,
                missing,
                saved).statusCode(404);
        authorized().delete(COMMANDS + "/" + id + "/event").then().statusCode(400);
        assertThat(revision(id)).isEqualTo(saved);
        add(
                id,
                album("Album"),
                complete(700),
                200).body("eventId", equalTo(eventId));
        transition(
                id,
                "confirm",
                revision(id),
                200).body("eventId", equalTo(eventId));
        transition(
                id,
                "cancel",
                revision(id),
                200).body("eventId", equalTo(eventId));
        unlink(id, revision(id)).statusCode(409);
        authorized().get(ADMIN + "/" + id).then().statusCode(200)
                .body("eventId", equalTo(eventId)).body("lines.size()", equalTo(1));
    }

    private static String album(String title) {
        return authorized().contentType(ContentType.JSON)
                .body(
                        Map.of(
                                "title",
                                title,
                                "artistDisplayName",
                                "Test Artist",
                                "releaseDate",
                                "2026-01-01"))
                .when().post("/api/v1/albums").then().statusCode(201).extract().path("albumId");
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
    @DisplayName("Admin reads and every write reject requests without authentication")
    void adminOnlyEntrances() {
        final String id = UUID.randomUUID().toString();
        given().get(ADMIN).then().statusCode(401);
        given().get(ADMIN + "/" + id).then().statusCode(401);
        given().contentType(ContentType.JSON).body("{}").post(COMMANDS).then().statusCode(401);
        given().contentType(ContentType.JSON).body("{}").put(COMMANDS + "/" + id + "/context").then().statusCode(401);
        given().contentType(ContentType.JSON).body("{}").post(COMMANDS + "/" + id + "/lines").then().statusCode(401);
        given().contentType(ContentType.JSON).body("{}").put(COMMANDS + "/" + id + "/lines/" + id).then()
                .statusCode(401);
        given().delete(COMMANDS + "/" + id + "/lines/" + id).then().statusCode(401);
        given().contentType(ContentType.JSON).body("{}").post(COMMANDS + "/" + id + "/confirm").then().statusCode(401);
        given().contentType(ContentType.JSON).body("{}").post(COMMANDS + "/" + id + "/cancel").then().statusCode(401);
        given().contentType(ContentType.JSON).body("{}").put(COMMANDS + "/" + id + "/event/" + id)
                .then().statusCode(401);
        given().delete(COMMANDS + "/" + id + "/event").then().statusCode(401);
        given().get(COMMANDS).then().statusCode(405);
    }

    @Test
    @DisplayName("Create, page and detail preserve common conditions and distinguish unspecified dates")
    void contextAndStablePagination() {
        final String first = create("First occasion");
        final String second = create("Second occasion");
        authorized().get(ADMIN + "?page=0&size=1").then().statusCode(200)
                .body("items[0].id", equalTo(second)).body("items[0].lineCount", equalTo(0))
                .body("page", equalTo(0)).body("size", equalTo(1)).body("totalElements", equalTo(2))
                .body("totalPages", equalTo(2));
        authorized().get(ADMIN + "?page=1&size=1").then().statusCode(200).body("items[0].id", equalTo(first));
        authorized().get(ADMIN + "?page=-1&size=101").then().statusCode(200)
                .body("page", equalTo(0)).body("size", equalTo(100));
        final int before = revision(first);
        final int saved = authorized().contentType(ContentType.JSON).body(
                Map.of(
                        "expectedRevision",
                        before,
                        "name",
                        "Renamed",
                        "channel",
                        "shop",
                        "distributor",
                        "A shop",
                        "region",
                        "Domestic",
                        "startsOn",
                        "2026-06-01",
                        "endsOn",
                        "2026-07-01"))
                .put(COMMANDS + "/" + first + "/context").then().statusCode(200)
                .body("name", equalTo("Renamed")).body("startsOn", equalTo("2026-06-01"))
                .body("endsOn", equalTo("2026-07-01")).extract().path("revision");
        assertThat(saved).isGreaterThan(before);
        assertThat(revision(first)).isEqualTo(saved);
        authorized().contentType(ContentType.JSON).body(
                "{\"expectedRevision\":" + saved
                        + ",\"name\":\"Renamed\",\"channel\":\"shop\",\"distributor\":\"\",\"region\":\"\""
                        + ",\"startsOn\":null,\"endsOn\":null}")
                .put(COMMANDS + "/" + first + "/context").then().statusCode(200)
                .body("startsOn", nullValue()).body("endsOn", nullValue());
    }

    @Test
    @DisplayName("Unknown and free prices differ; correction preserves IDs and confirmed conditions")
    void lineLifecycleAndCancellation() {
        final String id = create("Editable conditions");
        transition(
                id,
                "confirm",
                revision(id),
                409);
        final String firstAlbum = album("First work");
        final String secondAlbum = album("Second work");
        final String line = add(
                id,
                firstAlbum,
                "\"price\":null,\"acquisitionMethod\":null",
                200)
                .body("lines[0].price", nullValue()).body("lines[0].albumTitle", equalTo("First work"))
                .body("lines[0].albumPublic", equalTo(false)).extract().path("lines[0].id");
        transition(
                id,
                "confirm",
                revision(id),
                409);
        final int beforeCorrection = revision(id);
        final int afterCorrection = authorized().contentType(ContentType.JSON)
                .body("{\"expectedRevision\":" + beforeCorrection + "," + complete(0) + "}")
                .put(COMMANDS + "/" + id + "/lines/" + line).then().statusCode(200)
                .body("lines[0].id", equalTo(line)).body("lines[0].price.amount", equalTo(0))
                .extract().path("revision");
        assertThat(afterCorrection).isGreaterThan(beforeCorrection);
        transition(
                id,
                "confirm",
                afterCorrection,
                200).body("status", equalTo("CONFIRMED"));
        authorized().delete(COMMANDS + "/" + id + "/lines/" + line + "?expectedRevision=" + revision(id))
                .then().statusCode(409);
        add(
                id,
                secondAlbum,
                "\"price\":null,\"acquisitionMethod\":null",
                409);
        add(
                id,
                secondAlbum,
                complete(500),
                200).body("lines.size()", equalTo(2));
        authorized().get(ADMIN).then().statusCode(200).body("items[0].lineCount", equalTo(2));
        authorized().delete(COMMANDS + "/" + id + "/lines/" + line + "?expectedRevision=" + revision(id))
                .then().statusCode(200).body("lines.size()", equalTo(1)).body("lines[0].albumId", equalTo(secondAlbum));
        transition(
                id,
                "cancel",
                revision(id),
                200).body("status", equalTo("CANCELLED"))
                .body("lines[0].price.amount", equalTo(500));
        transition(
                id,
                "cancel",
                revision(id),
                200).body("status", equalTo("CANCELLED"));
        transition(
                id,
                "confirm",
                revision(id),
                409);
        add(
                id,
                firstAlbum,
                complete(100),
                409);
        authorized().contentType(ContentType.JSON).body(
                Map.of(
                        "expectedRevision",
                        revision(id),
                        "name",
                        "Attempt",
                        "channel",
                        "shop",
                        "distributor",
                        "",
                        "region",
                        ""))
                .put(COMMANDS + "/" + id + "/context").then().statusCode(409);
    }

    @Test
    @DisplayName("Stale revision wins over invalid body, absent reference, and cancelled-state rejection")
    void staleRevisionPrecedesOtherValidation() {
        final String id = create("Revision boundary");
        final int stale = revision(id);
        transition(
                id,
                "cancel",
                stale,
                200);
        authorized().contentType(ContentType.JSON).body(
                Map.of(
                        "expectedRevision",
                        stale,
                        "name",
                        ""))
                .put(COMMANDS + "/" + id + "/context").then().statusCode(409)
                .body("type", equalTo("urn:abservice:error:CONFLICTING_UPDATE"));
        authorized().contentType(ContentType.JSON)
                .body(
                        Map.of(
                                "expectedRevision",
                                stale,
                                "albumId",
                                UUID.randomUUID().toString()))
                .post(COMMANDS + "/" + id + "/lines").then().statusCode(409)
                .body("type", equalTo("urn:abservice:error:CONFLICTING_UPDATE"));
        authorized().contentType(ContentType.JSON).body(Map.of("expectedRevision", stale))
                .put(COMMANDS + "/" + id + "/lines/not-a-uuid").then().statusCode(409);
        authorized().delete(COMMANDS + "/" + id + "/lines/not-a-uuid?expectedRevision=" + stale).then().statusCode(409);
        transition(
                id,
                "confirm",
                stale,
                409).body("type", equalTo("urn:abservice:error:CONFLICTING_UPDATE"));
        transition(
                id,
                "cancel",
                stale,
                409).body("type", equalTo("urn:abservice:error:CONFLICTING_UPDATE"));
    }

    @Test
    @DisplayName("Bad values return 400; missing occasions, references and foreign lines return 404")
    void validationAndMissingTargets() {
        final String id = create("Validation");
        authorized().contentType(ContentType.JSON).body("{}").post(COMMANDS).then().statusCode(400);
        authorized().contentType(ContentType.JSON).body(
                Map.of(
                        "name",
                        "Bad date",
                        "channel",
                        "shop",
                        "distributor",
                        "",
                        "region",
                        "",
                        "startsOn",
                        "2026-02-30"))
                .post(COMMANDS).then().statusCode(400);
        authorized().contentType(ContentType.JSON).body(
                Map.of(
                        "name",
                        "Reversed",
                        "channel",
                        "shop",
                        "distributor",
                        "",
                        "region",
                        "",
                        "startsOn",
                        "2026-06-02",
                        "endsOn",
                        "2026-06-01"))
                .post(COMMANDS).then().statusCode(400);
        authorized().get(ADMIN + "/not-a-uuid").then().statusCode(400);
        authorized().get(ADMIN + "/" + UUID.randomUUID()).then().statusCode(404);
        transition(
                UUID.randomUUID().toString(),
                "cancel",
                0,
                404);
        authorized().contentType(ContentType.JSON).body("{}").post(COMMANDS + "/" + id + "/confirm")
                .then().statusCode(400).body("errors[0].field", equalTo("expectedRevision"));
        authorized().delete(COMMANDS + "/" + id + "/lines/" + UUID.randomUUID()).then().statusCode(400);
        add(
                id,
                "not-a-uuid",
                complete(0),
                400);
        add(
                id,
                UUID.randomUUID().toString(),
                complete(0),
                404);
        final String work = album("Value checking");
        add(
                id,
                work,
                complete(-1),
                400);
        add(
                id,
                work,
                "\"price\":{\"amount\":0},\"acquisitionMethod\":null",
                400);
        add(
                id,
                work,
                "\"price\":{\"amount\":0,\"currencyCode\":\"INVALID\"},\"acquisitionMethod\":null",
                400);
        final String foreignOccasion = create("Other occasion");
        final String foreignLine = add(
                foreignOccasion,
                work,
                complete(100),
                200).extract().path("lines[0].id");
        authorized().contentType(ContentType.JSON)
                .body("{\"expectedRevision\":" + revision(id) + "," + complete(0) + "}")
                .put(COMMANDS + "/" + id + "/lines/" + foreignLine).then().statusCode(404);
        authorized().delete(COMMANDS + "/" + id + "/lines/" + foreignLine + "?expectedRevision=" + revision(id))
                .then().statusCode(404);
        assertThat(revision(id)).isZero();
    }

    @Test
    @DisplayName("Deleting a work invalidates only its reference, retaining IDs, conditions and confirmation")
    void deletedAlbumRetainsHistoricalConditions() {
        final String id = create("Reference history");
        final String work = album("Work to remove");
        final String line = add(
                id,
                work,
                complete(300),
                200).extract().path("lines[0].id");
        transition(
                id,
                "confirm",
                revision(id),
                200);
        final int before = revision(id);
        authorized().delete("/api/v1/albums/" + work).then().statusCode(200);
        final var response = authorized().get(ADMIN + "/" + id).then().statusCode(200)
                .body("status", equalTo("CONFIRMED")).body("lines[0].id", equalTo(line))
                .body("lines[0].albumId", equalTo(work)).body("lines[0].albumTitle", nullValue())
                .body("lines[0].albumPublic", nullValue()).body("lines[0].price.amount", equalTo(300))
                .body("lines[0].acquisitionMethod", equalTo("order online"))
                .body("lines[0].albumReferenceLostAt", notNullValue()).extract();
        final int after = response.path("revision");
        final String lostAt = response.path("lines[0].albumReferenceLostAt");
        assertThat(after).isGreaterThan(before);
        authorized().contentType(ContentType.JSON).body("{\"expectedRevision\":" + after + "," + complete(400) + "}")
                .put(COMMANDS + "/" + id + "/lines/" + line).then().statusCode(200)
                .body("lines[0].id", equalTo(line)).body("lines[0].price.amount", equalTo(400))
                .body("lines[0].albumReferenceLostAt", equalTo(lostAt)).body("lines[0].albumTitle", nullValue());
    }
    @Test
    @DisplayName("Null JSON bodies and non-integer numeric fields are rejected without a server error")
    void rejectsMalformedBodiesAndNumericBoundaries() {
        final String id = create("Numeric validation");
        final String work = album("Numeric value work");
        final String line = add(
                id,
                work,
                complete(0),
                200).extract().path("lines[0].id");
        authorized().contentType(ContentType.JSON).body("null").post(COMMANDS).then().statusCode(400);
        assertNullBodiesRejected(id, line);
        for (final String value : new String[]{"-1", "0.5", "2147483648", "-2147483649", "\"0\""}) {
            authorized().contentType(ContentType.JSON).body("{\"expectedRevision\":" + value + "}")
                    .post(COMMANDS + "/" + id + "/confirm").then().statusCode(400);
        }
        for (final String value : new String[]{"0.5", "2147483648", "-2147483649", "\"0\""}) {
            authorized().contentType(ContentType.JSON).body(
                    "{\"expectedRevision\":" + revision(id)
                            + ",\"price\":{\"amount\":" + value
                            + ",\"currencyCode\":\"JPY\"},\"acquisitionMethod\":\"online\"}")
                    .put(COMMANDS + "/" + id + "/lines/" + line).then().statusCode(400);
        }
        authorized().contentType(ContentType.JSON).body(
                "{\"expectedRevision\":" + revision(id)
                        + ",\"price\":{\"amount\":2147483647,\"currencyCode\":\"JPY\"}"
                        + ",\"acquisitionMethod\":\"online\"}")
                .put(COMMANDS + "/" + id + "/lines/" + line).then().statusCode(200)
                .body("lines[0].price.amount", equalTo(Integer.MAX_VALUE));
        transition(
                id,
                "confirm",
                Integer.MAX_VALUE,
                409);
        authorized().get(ADMIN + "?page=2147483647&size=20").then().statusCode(400);
    }

    private static void assertNullBodiesRejected(String id, String line) {
        for (final String action : new String[]{"lines", "confirm", "cancel"}) {
            authorized().contentType(ContentType.JSON).body("null")
                    .post(COMMANDS + "/" + id + "/" + action).then().statusCode(400);
        }
        for (final String action : new String[]{"context", "lines/" + line}) {
            authorized().contentType(ContentType.JSON).body("null")
                    .put(COMMANDS + "/" + id + "/" + action).then().statusCode(400);
        }
    }

    @Test
    @DisplayName("Generated request schemas accept explicit null for unspecified dates and line conditions")
    void requestSchemasPreserveExplicitNulls() {
        final var schema = given().accept("application/json").get("/q/openapi?format=json")
                .then().statusCode(200);
        for (final String name : new String[]{"CreateDistributionRequest", "ChangeDistributionContextRequest"}) {
            schema.body(
                    "components.schemas." + name + ".properties.startsOn.type",
                    containsInAnyOrder("string", "null"))
                    .body(
                            "components.schemas." + name + ".properties.endsOn.type",
                            containsInAnyOrder("string", "null"));
        }
        for (final String name : new String[]{"AddDistributionLineRequest", "CorrectDistributionLineRequest"}) {
            schema.body(
                    "components.schemas." + name + ".properties.price.anyOf[0].$ref",
                    equalTo("#/components/schemas/DistributionPriceRequest"))
                    .body("components.schemas." + name + ".properties.price.anyOf[1].type", equalTo("null"))
                    .body(
                            "components.schemas." + name + ".properties.acquisitionMethod.type",
                            containsInAnyOrder("string", "null"));
        }
    }

    @Test
    @DisplayName("お品書きは管理者だけが取得し、公開した作品だけを候補に残す")
    void menuForPublishedAlbums() {
        final var id = create("Menu");
        final var path = ADMIN + "/" + id + "/menu";
        given().get(path).then().statusCode(401);
        authorized().get(ADMIN + "/invalid/menu").then().statusCode(400);
        authorized().get(ADMIN + "/" + UUID.randomUUID() + "/menu").then().statusCode(404);
        authorized().get(path).then().statusCode(200)
                .body("lines.size()", equalTo(0))
                .body("days.size()", equalTo(0));
        final var work = album("First");
        add(
                id,
                work,
                complete(500),
                200);
        authorized().get(path).then().statusCode(200).body("lines.size()", equalTo(0));
        authorized().post("/api/v1/albums/" + work + "/publish").then().statusCode(200);
        authorized().get(path).then().statusCode(200)
                .body("lines[0].albumId", equalTo(work))
                .body("lines[0].title", equalTo("First"))
                .body("lines[0].amount", equalTo(500))
                .body("lines[0].fractionDigits", equalTo(0))
                .body("lines[0].intros.size()", equalTo(0))
                .body("lines[0].caption", equalTo(""))
                .body("lines[0].classifications.size()", equalTo(0));
        final var profile = "/api/v1/admin/albums/" + work + "/profile";
        given().get(profile).then().statusCode(401);
        final int revision = authorized().get(profile).then().statusCode(200).extract().path("revision");
        authorized().contentType(ContentType.JSON).body("""
                {"expectedRevision":%d,"caption":"お試し","classifications":[
                   {"kind":"ORIGINAL"},{"kind":"ARRANGEMENT","source":"連作A"}]}
                """.formatted(revision)).put("/api/v1/albums/" + work + "/profile").then().statusCode(200);
        authorized().get(path).then().statusCode(200)
                .body("lines[0].albumRevision", equalTo(revision + 1))
                .body("lines[0].caption", equalTo("お試し"))
                .body("lines[0].classifications[0].kind", equalTo("ORIGINAL"))
                .body("lines[0].classifications[1].source", equalTo("連作A"));
        authorized().delete("/api/v1/albums/" + work).then().statusCode(200);
        authorized().get(path).then().statusCode(200).body("lines.size()", equalTo(0));
    }
    @Test
    @DisplayName("公開記事の短文は直接紹介した各作品だけに現れ、公開を取り下げると消える")
    void sharedMenuIntro() {
        final var id = create("Shared");
        final var path = ADMIN + "/" + id + "/menu";
        final var first = album("First");
        final var second = album("Second");
        final var third = album("Third");
        for (final var work : List.of(
                first,
                second,
                third)) {
            authorized().post("/api/v1/albums/" + work + "/publish").then().statusCode(200);
            add(
                    id,
                    work,
                    complete(500),
                    200);
        }
        final String blank = authorized().contentType(ContentType.JSON)
                .body(
                        Map.of(
                                "title",
                                "No visible description",
                                "articleType",
                                "ALBUM",
                                "body",
                                "Example",
                                "bodyFormat",
                                "PLAIN_TEXT",
                                "introShort",
                                "\u00a0"))
                .post("/api/v1/articles").then().statusCode(201).extract().path("articleId");
        final int revision = authorized().get("/api/v1/admin/articles/" + blank).then().statusCode(200).extract()
                .path("revision");
        authorized().queryParam("expectedRevision", revision).put("/api/v1/articles/" + blank + "/albums/" + first)
                .then().statusCode(200);
        authorized().post("/api/v1/articles/" + blank + "/publish").then().statusCode(200);
        final String article = authorized().contentType(ContentType.JSON)
                .body(
                        Map.of(
                                "title",
                                "First and second",
                                "articleType",
                                "ALBUM",
                                "body",
                                "Example",
                                "bodyFormat",
                                "PLAIN_TEXT",
                                "introShort",
                                "Short"))
                .post("/api/v1/articles").then().statusCode(201).extract().path("articleId");
        for (final var work : List.of(first, second)) {
            final int version = authorized().get("/api/v1/admin/articles/" + article).then().statusCode(200).extract()
                    .path("revision");
            authorized().queryParam("expectedRevision", version).put("/api/v1/articles/" + article + "/albums/" + work)
                    .then().statusCode(200);
        }
        authorized().get(path).then().statusCode(200).body("lines[0].intros.size()", equalTo(0));
        authorized().post("/api/v1/articles/" + article + "/publish").then().statusCode(200);
        authorized().get(path).then().statusCode(200)
                .body("lines[0].intros.size()", equalTo(1))
                .body("lines[0].intros[0].articleId", equalTo(article))
                .body("lines[1].intros[0].introShort", equalTo("Short"))
                .body("lines[2].intros.size()", equalTo(0));
        authorized().post("/api/v1/articles/" + article + "/unpublish").then().statusCode(200);
        authorized().get(path).then().statusCode(200)
                .body("lines[0].intros.size()", equalTo(0))
                .body("lines[1].intros.size()", equalTo(0));
    }
}
