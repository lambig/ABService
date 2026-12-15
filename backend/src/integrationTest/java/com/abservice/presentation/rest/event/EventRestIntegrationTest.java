package com.abservice.presentation.rest.event;
import static com.abservice.presentation.rest.AdminAuth.authorized;
import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.nullValue;
import com.abservice.test.CleanDatabase;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import io.restassured.response.ValidatableResponse;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.junit.jupiter.api.extension.ExtendWith;
/** Real database contracts through every admin REST entrance. */
@QuarkusTest
@ExtendWith(CleanDatabase.class)
class EventRestIntegrationTest {
    private static final String COMMANDS = "/api/v1/events";
    private static final String ADMIN = "/api/v1/admin/events";
    private static String create(String name) {
        final var result = authorized().contentType(ContentType.JSON).body(Map.of("name", name)).post(COMMANDS).then()
                .statusCode(201)
                .body("days.size()", equalTo(0)).extract();
        final String id = result.path("id");
        assertThat(result.header("Location")).isEqualTo(ADMIN + "/" + id);
        return id;
    }
    private static int revision(String id) {
        return authorized().get(ADMIN + "/" + id).then().statusCode(200).extract().path("revision");
    }
    private static ValidatableResponse add(
            String id,
            int revision,
            String date,
            int status) {
        return authorized().contentType(ContentType.JSON)
                .body("{\"expectedRevision\":" + revision + ",\"date\":" + date + "}")
                .post(COMMANDS + "/" + id + "/days").then().statusCode(status);
    }
    private static ValidatableResponse correct(
            String id,
            String day,
            int revision,
            String fields,
            int status) {
        return authorized().contentType(ContentType.JSON).body("{\"expectedRevision\":" + revision + "," + fields + "}")
                .put(COMMANDS + "/" + id + "/days/" + day).then().statusCode(status);
    }
    @ParameterizedTest
    @ValueSource(strings = {"region", "locality"})
    void rejectsEmbeddedNullWithoutChangingLocationOrRevision(String field) {
        final String id = create("Synthetic event");
        final String path = COMMANDS + "/" + id + "/location";
        authorized().contentType(ContentType.JSON)
                .body(
                        Map.of(
                                "expectedRevision",
                                revision(id),
                                "country",
                                "JP",
                                "region",
                                "北海道",
                                "locality",
                                "釧路市"))
                .put(path).then().statusCode(200);
        final int saved = revision(id);
        authorized().contentType(ContentType.JSON)
                .body(
                        Map.of(
                                "expectedRevision",
                                saved,
                                "country",
                                "JP",
                                "region",
                                "region".equals(field)
                                        ? "北\0海道"
                                        : "北海道",
                                "locality",
                                "locality".equals(field)
                                        ? "釧\0路市"
                                        : "釧路市"))
                .put(path).then().statusCode(400);
        authorized().get(ADMIN + "/" + id).then().statusCode(200)
                .body("revision", equalTo(saved))
                .body("country", equalTo("JP"))
                .body("region", equalTo("北海道"))
                .body("locality", equalTo("釧路市"));
    }

    @Test
    void registerCorrectAndClearLocation() {
        final String id = create("Synthetic event");
        final String path = COMMANDS + "/" + id + "/location";
        final int first = revision(id);
        authorized().contentType(ContentType.JSON)
                .body(
                        Map.of(
                                "expectedRevision",
                                first,
                                "country",
                                "JP",
                                "region",
                                "北海道",
                                "locality",
                                "釧路市"))
                .put(path).then().statusCode(200)
                .body("country", equalTo("JP"))
                .body("region", equalTo("北海道"))
                .body("locality", equalTo("釧路市"));
        final int second = revision(id);
        authorized().get(ADMIN + "/" + id).then().statusCode(200).body("timeZone", equalTo("Asia/Tokyo"));
        authorized().contentType(ContentType.JSON).body("""
                {"expectedRevision":%d,"country":"IE","region":"County Clare","locality":"Ennis",
                "timeZone":"Unknown/Nowhere"}
                """.formatted(second)).put(path).then().statusCode(400);
        authorized().contentType(ContentType.JSON)
                .body(
                        Map.of(
                                "expectedRevision",
                                second,
                                "country",
                                "IE",
                                "region",
                                "County Clare"))
                .put(path).then().statusCode(400);
        authorized().contentType(ContentType.JSON)
                .body(
                        Map.of(
                                "expectedRevision",
                                second,
                                "country",
                                "IE",
                                "region",
                                "County Clare",
                                "locality",
                                "Ennis",
                                "timeZone",
                                "Europe/Dublin"))
                .put(path).then().statusCode(200);
        authorized().delete(path + "?expectedRevision=" + second).then().statusCode(409);
        authorized().get(ADMIN + "/" + id).then().statusCode(200)
                .body("country", equalTo("IE"))
                .body("region", equalTo("County Clare"))
                .body("locality", equalTo("Ennis"))
                .body("timeZone", equalTo("Europe/Dublin"));
        authorized().delete(path + "?expectedRevision=" + revision(id)).then().statusCode(200)
                .body("country", nullValue())
                .body("region", nullValue())
                .body("locality", nullValue()).body("timeZone", nullValue());
    }

    @Test
    void authenticationAtEveryEntrance() {
        final String id = UUID.randomUUID().toString();
        given().get(ADMIN).then().statusCode(401);
        given().get(ADMIN + "/" + id).then().statusCode(401);
        given().contentType(ContentType.JSON).body("{}").post(COMMANDS).then().statusCode(401);
        given().contentType(ContentType.JSON).body("{}").put(COMMANDS + "/" + id + "/name").then().statusCode(401);
        given().contentType(ContentType.JSON).body("{}").post(COMMANDS + "/" + id + "/days").then().statusCode(401);
        given().contentType(ContentType.JSON).body("{}").put(COMMANDS + "/" + id + "/days/" + id).then()
                .statusCode(401);
        given().contentType(ContentType.JSON).body("{}").put(COMMANDS + "/" + id + "/location").then().statusCode(401);
        given().delete(COMMANDS + "/" + id + "/location?expectedRevision=0").then().statusCode(401);
        given().get(COMMANDS).then().statusCode(405);
    }
    @Test
    void stableListRenameAndUndatedDays() {
        final String first = create("First event");
        final String second = create("Second event");
        authorized().get(ADMIN + "?page=0&size=1").then().statusCode(200).body("items[0].id", equalTo(second))
                .body("items[0].dayCount", equalTo(0)).body("totalElements", equalTo(2));
        authorized().get(ADMIN + "?page=1&size=1").then().statusCode(200).body("items[0].id", equalTo(first));
        authorized().get(ADMIN + "?page=-1&size=101").then().statusCode(200).body("page", equalTo(0))
                .body("size", equalTo(100));
        authorized().get(ADMIN + "?page=2147483647&size=100").then().statusCode(400);
        final int before = revision(first);
        final int saved = authorized().contentType(ContentType.JSON)
                .body(
                        Map.of(
                                "expectedRevision",
                                before,
                                "name",
                                "Renamed"))
                .put(COMMANDS + "/" + first + "/name")
                .then().statusCode(200).body("name", equalTo("Renamed")).extract().path("revision");
        assertThat(saved).isGreaterThan(before);
        assertThat(revision(first)).isEqualTo(saved);
        final String day = add(
                first,
                saved,
                "null",
                200).body("days[0].date", nullValue())
                .body("days[0].status", equalTo("NONE")).extract().path("days[0].id");
        add(
                first,
                revision(first),
                "null",
                200).body("days.size()", equalTo(2)).body("days[0].id", equalTo(day));
        authorized().get(ADMIN).then().statusCode(200)
                .body("items.find { it.id == '" + first + "' }.dayCount", equalTo(2));
    }
    @Test
    void partialParticipationAndCorrectionsPreserveIdentityAndRevision() {
        final String id = create("Two days");
        final String first = add(
                id,
                revision(id),
                "\"2026-07-01\"",
                200).extract().path("days[0].id");
        final String second = add(
                id,
                revision(id),
                "\"2026-07-02\"",
                200).extract().path("days[1].id");
        correct(
                id,
                first,
                revision(id),
                "\"date\":\"2026-07-01\",\"status\":\"DECLINED\","
                        + "\"declineReason\":\"NOT_SELECTED\",\"listingRequested\":true",
                200)
                .body("days[0].status", equalTo("DECLINED")).body("days[0].listingRequested", equalTo(true));
        final int before = revision(id);
        final int saved = correct(
                id,
                second,
                before,
                "\"date\":\"2026-07-02\",\"status\":\"CONFIRMED\",\"spaceNumber\":\"A-01\",\"listingRequested\":false",
                200)
                .body("days[1].id", equalTo(second)).body("days[1].spaceNumber", equalTo("A-01"))
                .body("days[0].id", equalTo(first)).body("days[0].declineReason", equalTo("NOT_SELECTED")).extract()
                .path("revision");
        assertThat(saved).isGreaterThan(before);
        assertThat(revision(id)).isEqualTo(saved);
        correct(
                id,
                first,
                saved,
                "\"date\":null,\"status\":\"CONSIDERING\",\"listingRequested\":false",
                200)
                .body("days[0].date", nullValue()).body("days[0].declineReason", nullValue())
                .body("days[1].spaceNumber", equalTo("A-01"));
    }
    @Test
    void staleRevisionPrecedesSemanticInputErrorsAndWritesNothing() {
        final String id = create("Revision");
        final int stale = revision(id);
        final String day = add(
                id,
                stale,
                "null",
                200).extract().path("days[0].id");
        final int saved = revision(id);
        authorized().contentType(ContentType.JSON).body(
                Map.of(
                        "expectedRevision",
                        stale,
                        "name",
                        ""))
                .put(COMMANDS + "/" + id + "/name").then().statusCode(409);
        add(
                id,
                stale,
                "\"invalid-date\"",
                409);
        correct(
                id,
                day,
                stale,
                "\"status\":\"invalid\",\"listingRequested\":null",
                409);
        assertThat(revision(id)).isEqualTo(saved);
        authorized().get(ADMIN + "/" + id).then().body("name", equalTo("Revision")).body("days.size()", equalTo(1))
                .body("days[0].status", equalTo("NONE"));
    }
    @Test
    void duplicateDateIsConflictAndMissingTargetIsNotFound() {
        final String id = create("Dates");
        final String day = add(
                id,
                revision(id),
                "\"2026-07-01\"",
                200).extract().path("days[0].id");
        final String other = add(
                id,
                revision(id),
                "null",
                200).extract().path("days[1].id");
        final int before = revision(id);
        add(
                id,
                before,
                "\"2026-07-01\"",
                409);
        correct(
                id,
                other,
                before,
                "\"date\":\"2026-07-01\",\"status\":\"NONE\",\"listingRequested\":false",
                409);
        correct(
                id,
                UUID.randomUUID().toString(),
                before,
                "\"date\":null,\"status\":\"NONE\",\"listingRequested\":false",
                404);
        add(
                UUID.randomUUID().toString(),
                0,
                "null",
                404);
        authorized().get(ADMIN + "/" + UUID.randomUUID()).then().statusCode(404);
        assertThat(revision(id)).isEqualTo(before);
        authorized().get(ADMIN + "/" + id).then().body("days[0].id", equalTo(day)).body("days[1].date", nullValue());
    }
    @ParameterizedTest
    @ValueSource(strings = {"{}", "{\"name\":\"\"}", "{\"name\":null}"})
    void invalidCreate(String body) {
        authorized().contentType(ContentType.JSON).body(body).post(COMMANDS).then().statusCode(400);
    }
    @ParameterizedTest
    @ValueSource(strings = {"1.5", "\"0\"", "2147483648", "-1", "null"})
    void invalidRevisionCannotCoerce(String revision) {
        final String id = create("Revision types");
        authorized().contentType(ContentType.JSON).body("{\"expectedRevision\":" + revision + ",\"name\":\"Changed\"}")
                .put(COMMANDS + "/" + id + "/name").then().statusCode(400);
        authorized().get(ADMIN + "/" + id).then().body("name", equalTo("Revision types"));
    }
    @ParameterizedTest
    @ValueSource(strings = {
            "\"status\":\"CONFIRMED\",\"spaceNumber\":\"\"",
            "\"status\":\"NONE\",\"spaceNumber\":\"A-01\"",
            "\"status\":\"DECLINED\",\"declineReason\":\"UNKNOWN\"",
            "\"status\":\"CONFIRMED\",\"spaceNumber\":\"A-01\",\"declineReason\":\"NOT_SELECTED\"",
            "\"status\":\"unknown\""})
    void invalidParticipationCannotWrite(String fields) {
        final String id = create("Invalid state");
        final String day = add(
                id,
                revision(id),
                "null",
                200).extract().path("days[0].id");
        final int before = revision(id);
        correct(
                id,
                day,
                before,
                fields + ",\"date\":null,\"listingRequested\":false",
                400);
        assertThat(revision(id)).isEqualTo(before);
    }
    @ParameterizedTest
    @ValueSource(strings = {"null", "\"true\"", "1"})
    void listingIntentMustBeExplicitBoolean(String value) {
        final String id = create("Listing");
        final String day = add(
                id,
                revision(id),
                "null",
                200).extract().path("days[0].id");
        correct(
                id,
                day,
                revision(id),
                "\"date\":null,\"status\":\"NONE\",\"listingRequested\":" + value,
                400);
    }
    @ParameterizedTest
    @ValueSource(strings = {"\"2026-02-30\"", "\"\"", "\"2026-07-01T00:00:00Z\"", "\"+999999999-01-01\"",
            "\"0000-01-01\""})
    void invalidDatesCannotWrite(String date) {
        final String id = create("Date inputs");
        add(
                id,
                revision(id),
                date,
                400);
        authorized().get(ADMIN + "/" + id).then().body("days.size()", equalTo(0));
    }

    @Test
    void upcomingGroupsOnlyListedAttendanceWithoutWorks() {
        final String path = "/api/v1/events/upcoming";
        final String id = create("Spring fair");
        final String later = add(
                id,
                revision(id),
                "\"2099-03-15\"",
                200).extract().path("days[0].id");
        final String early = add(
                id,
                revision(id),
                "\"2099-03-14\"",
                200).extract().path("days[1].id");
        correct(
                id,
                later,
                revision(id),
                "\"date\":\"2099-03-15\",\"status\":\"CONFIRMED\",\"spaceNumber\":\"A-01\",\"listingRequested\":true",
                200);
        correct(
                id,
                early,
                revision(id),
                "\"date\":\"2099-03-14\",\"status\":\"APPLIED\",\"listingRequested\":true",
                200);
        given().get(path).then().statusCode(200).body("items.size()", equalTo(0));
        authorized().contentType(ContentType.JSON)
                .body(
                        Map.of(
                                "expectedRevision",
                                revision(id),
                                "country",
                                "JP",
                                "region",
                                "Tokyo",
                                "locality",
                                "City"))
                .put(COMMANDS + "/" + id + "/location").then().statusCode(200);
        given().get(path).then().statusCode(200).body("items.size()", equalTo(1))
                .body("items[0].days.size()", equalTo(2))
                .body("items[0].expiresAt", equalTo("2099-03-16T15:00:00Z"))
                .body("items[0].days[0].status", equalTo("APPLIED"))
                .body("items[0].days[0].spaceNumber", nullValue())
                .body("items[0].days[1].spaceNumber", equalTo("A-01"));
        correct(
                id,
                later,
                revision(id),
                "\"date\":\"2099-03-15\",\"status\":\"DECLINED\","
                        + "\"declineReason\":\"CANCELLED_BY_USER\",\"listingRequested\":true",
                200);
        given().get(path).then().statusCode(200).body("items[0].days.size()", equalTo(1))
                .body("items[0].expiresAt", equalTo("2099-03-15T15:00:00Z"));
        correct(
                id,
                early,
                revision(id),
                "\"date\":\"2099-03-14\",\"status\":\"APPLIED\",\"listingRequested\":false",
                200);
        given().get(path).then().statusCode(200).body("items.size()", equalTo(0));
    }
}
