package com.abservice.presentation.rest.album;

import static com.abservice.presentation.rest.AdminAuth.authorized;
import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.nullValue;

import com.abservice.test.CleanDatabase;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import io.restassured.response.Response;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;
import org.eclipse.microprofile.config.ConfigProvider;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

@QuarkusTest
@ExtendWith(CleanDatabase.class)
class AlbumTuneLinkRestIntegrationTest {
    private static final String TUNES = "/api/v1/tunes/";
    private static final String ALBUMS = "/api/v1/albums/";
    private static final String ADMIN = "/api/v1/admin/albums/";
    private static final String ROW = "tracks[0].tunes[0].";

    private static String tune() {
        return authorized().contentType(ContentType.JSON).body("""
                {"title":"朝の曲","tuneKind":"TRAD","newSynonyms":["別題","未使用名"],
                 "defaultComposerCredit":"作曲者","defaultArrangerCredit":"編曲者"}
                """).post("/api/v1/tunes").then().statusCode(201).extract().path("tuneId");
    }

    private static String album() {
        return authorized().contentType(ContentType.JSON).body("""
                {"title":"元の作品","releaseDate":"2026-01-01","artistDisplayName":"演奏者",
                 "tracks":[{"title":"元の曲目"}]}
                """).post("/api/v1/albums/with-tracks").then().statusCode(201).extract().path("albumId");
    }

    private static Response save(
            String album,
            String track,
            int revision,
            String rows) {
        return authorized().contentType(ContentType.JSON).body(
                """
                        {"title":"更新後","releaseDate":"2026-01-01","artistDisplayName":"演奏者",
                         "expectedRevision":%d,"replaceTuneLinks":true,"tracks":[
                         {"trackId":"%s","tunes":[%s]}]}
                        """.formatted(
                        revision,
                        track,
                        rows))
                .put(ALBUMS + album);
    }

    private static String track(String id) {
        return authorized().get(ADMIN + id).then().statusCode(200).extract().path("tracks[0].trackId");
    }

    @Test
    void unnamedTunesAreDistinctAndTheDisplayLabelIsNotAName() {
        final String path = "/api/v1/tunes";
        final String input = """
                {"unnamed":true,"tuneKind":"TRAD"}
                """;
        final String first = authorized().contentType(ContentType.JSON).body(input).post(path)
                .then().statusCode(201).body("title", equalTo("Gan Ainm")).extract().path("tuneId");
        final String second = authorized().contentType(ContentType.JSON).body(input).post(path)
                .then().statusCode(201).extract().path("tuneId");
        assertThat(first).isNotEqualTo(second);
        authorized().queryParam("title", "gan ainm").get(path).then().statusCode(200)
                .body("totalElements", equalTo(2)).body("items[0].unnamed", equalTo(true))
                .body("items[1].synonyms", equalTo(Map.of()));
        authorized().contentType(ContentType.JSON).body("""
                {"unnamed":true,"title":"Gan Ainm","tuneKind":"TRAD"}
                """).post(path).then().statusCode(400);
        authorized().contentType(ContentType.JSON).body("""
                {"unnamed":true,"newSynonyms":["別名"],"tuneKind":"TRAD"}
                """).post(path).then().statusCode(400);
        final String id = album();
        save(id, track(id), 0, """
                {"tuneId":"%s","tuneTitle":"元の記述"},{},{"tuneId":"%s"}
                """.formatted(first, second)).then().statusCode(200);
        authorized().post(ALBUMS + id + "/publish").then().statusCode(200);
        given().get(ALBUMS + id).then().statusCode(200)
                .body("tracks[0].title", equalTo("Gan Ainm / Gan Ainm"))
                .body("tracks[0].tunes[1].tuneTitle", nullValue());
        authorized().contentType(ContentType.JSON).body("""
                {"title":"Gan Ainm","tuneKind":"TRAD","expectedRevision":0}
                """).put(TUNES + first).then().statusCode(400);
        authorized().contentType(ContentType.JSON).body("""
                {"unnamed":false,"title":"港の歌","tuneKind":"TRAD","expectedRevision":0}
                """).put(TUNES + first).then().statusCode(200);
        authorized().get(TUNES + first).then().statusCode(200).body("unnamed", equalTo(false));
        given().get(ALBUMS + id).then().statusCode(200)
                .body("tracks[0].title", equalTo("港の歌 / Gan Ainm"));
    }

    @Test
    void masterCorrectionsFollowSelectionsAndDoNotExposeOtherNames() {
        final var id = tune();
        final var album = album();
        final var track = track(album);
        final Map<String, String> aliases = authorized().get(TUNES + id).then().statusCode(200)
                .extract().path("synonyms");
        final var name = aliases.entrySet().stream().filter(entry -> "別題".equals(entry.getValue()))
                .findFirst().orElseThrow().getKey();
        final var selected = """
                {"tuneId":"%s","synonymId":"%s","tuneTitle":"保存した元の記述",
                 "composerCreditOverride":"録音の作曲","sourcePerformerCredit":"出典"}
                """;
        save(
                album,
                track,
                0,
                selected.formatted(
                        tune(),
                        name))
                .then().statusCode(409);
        save(album, track, 0, selected.formatted(id, name) + """
                ,{"tuneId":"%s","arrangerCreditOverride":"録音の編曲"},{"tuneTitle":"未同定"}
                """.formatted(id)).then().statusCode(200);
        authorized().contentType(ContentType.JSON).body("""
                {"title":"旧画面","releaseDate":"2026-01-01","artistDisplayName":"演奏者","expectedRevision":1}
                """).put(ALBUMS + album).then().statusCode(409);
        authorized().post(ALBUMS + album + "/publish").then().statusCode(200);
        given().get(ALBUMS + album).then().statusCode(200).body(ROW + "tuneTitle", equalTo("別題"))
                .body("tracks[0].tunes[1].tuneTitle", equalTo("朝の曲"));
        authorized().delete(TUNES + id + "?revision=0").then().statusCode(409);
        authorized().contentType(ContentType.JSON).body("""
                {"title":"朝の曲","tuneKind":"TRAD","expectedRevision":0,"synonyms":{}}
                """).put(TUNES + id).then().statusCode(409);
        authorized().contentType(ContentType.JSON).body("""
                {"title":"朝のうた","tuneKind":"TRAD","expectedRevision":0,
                 "defaultComposerCredit":"新作曲","defaultArrangerCredit":"新編曲",
                 "synonyms":{"%s":"新別題"},"newSynonyms":["非選択"]}
                """.formatted(name)).put(TUNES + id).then().statusCode(200);
        final int revision = authorized().get(ADMIN + album).then().statusCode(200)
                .body(ROW + "tuneTitle", equalTo("保存した元の記述")).body(ROW + "synonymId", equalTo(name))
                .body(ROW + "arrangerCreditOverride", nullValue()).body(ROW + "masterTitle", equalTo("朝のうた"))
                .extract().path("revision");
        final var visible = given().get(ALBUMS + album).then().statusCode(200)
                .body(ROW + "tuneTitle", equalTo("新別題")).body(ROW + "composerCreditOverride", equalTo("録音の作曲"))
                .body(ROW + "arrangerCreditOverride", equalTo("新編曲")).body(ROW + "sourcePerformerCredit", equalTo("出典"))
                .body("tracks[0].tunes[1].composerCreditOverride", equalTo("新作曲"))
                .body("tracks[0].tunes[1].arrangerCreditOverride", equalTo("録音の編曲")).extract().response();
        assertThat(visible.jsonPath().getString("tracks[0].title")).containsSubsequence(
                "新別題",
                "朝のうた",
                "未同定");
        assertThat(visible.asString()).doesNotContain(
                id,
                name,
                "非選択",
                "保存した元の記述",
                "synonyms",
                "masterTitle");
        final var control = publishedTune();
        final var catalog = given().get("/api/v1/published-tunes").then().statusCode(200)
                .body("totalElements", equalTo(1)).body("items.tuneId", equalTo(List.of(control))).extract().response();
        assertThat(catalog.asString()).doesNotContain(
                id,
                "非選択",
                "公開曲の別名");
        save(album, track, revision, """
                {"tuneTitle":"保存した元の記述"}
                """).then().statusCode(200);
        authorized().delete(TUNES + id + "?revision=1").then().statusCode(204);
        authorized().delete(TUNES + id + "?revision=1").then().statusCode(204);
        given().get(ALBUMS + album).then().statusCode(200).body(ROW + "tuneTitle", equalTo("保存した元の記述"));
    }

    private static String publishedTune() {
        final var id = authorized().contentType(ContentType.JSON).body(
                Map.of(
                        "title",
                        "朝の曲",
                        "tuneKind",
                        "TRAD",
                        "newSynonyms",
                        List.of("公開曲の別名"),
                        "scoreAbc",
                        "X:1\nM:4/4\nL:1/8\nK:D\nDEFG A2 A2 |"))
                .post("/api/v1/tunes").then().statusCode(201).extract().<String>path("tuneId");
        authorized().post(TUNES + id + "/publish?revision=0").then().statusCode(200);
        return id;
    }

    @Test
    void publicLinksFollowPublicationAndOnlyAdminsCanFindDrafts() {
        final var id = publishedTune();
        final var other = publishedTune();
        final var live = album();
        final var draft = album();
        final Map<String, String> names = authorized().get(TUNES + id).then().extract().path("synonyms");
        final var alias = names.keySet().iterator().next();
        final var rows = """
                {"tuneId":"%s","synonymId":"%s"},{"tuneTitle":"朝の曲"},{"tuneId":"%s"}
                """.formatted(
                id,
                alias,
                id);
        save(
                live,
                track(live),
                0,
                rows).then().statusCode(200);
        save(
                draft,
                track(draft),
                0,
                rows).then().statusCode(200);
        authorized().post(ALBUMS + live + "/publish").then().statusCode(200);
        final var path = TUNES + id + "/usages";
        given().get(path).then().statusCode(401);
        authorized().get(path).then().statusCode(200)
                .body(
                        "albumId",
                        equalTo(
                                List.of(
                                        live,
                                        live,
                                        draft,
                                        draft)))
                .body(
                        "seq",
                        equalTo(
                                List.of(
                                        1,
                                        3,
                                        1,
                                        3)))
                .body("[0].synonymId", equalTo(alias)).body("[0].published", equalTo(true))
                .body("[2].published", equalTo(false));
        authorized().get(TUNES + other + "/usages").then().statusCode(200).body("size()", equalTo(0));
        given().get(ALBUMS + live).then().statusCode(200)
                .body(ROW + "publishedTuneId", equalTo(id)).body(ROW + "tuneTitle", equalTo("公開曲の別名"))
                .body("tracks[0].tunes[1].publishedTuneId", nullValue())
                .body("tracks[0].tunes[2].publishedTuneId", equalTo(id));
        authorized().post(TUNES + id + "/unpublish?revision=1").then().statusCode(200);
        final var withdrawn = given().get(ALBUMS + live).then().statusCode(200)
                .body(ROW + "tuneTitle", equalTo("公開曲の別名")).extract().response();
        assertThat(withdrawn.asString()).doesNotContain(id, alias);
    }

    @Test
    void linkWaitsForWithdrawalWithoutDeadlock() throws Exception {
        final var id = publishedTune();
        final var album = album();
        final var track = track(album);
        compete(
                () -> authorized().post(TUNES + id + "/unpublish?revision=1"),
                () -> save(
                        album,
                        track,
                        0,
                        "{\"tuneId\":\"" + id + "\"}"),
                200,
                200);
        verifyRace(
                album,
                track,
                id,
                true);
        given().get("/api/v1/published-tunes").then().statusCode(200).body("totalElements", equalTo(0));
    }

    @Test
    void deletionWaitsForLink() throws Exception {
        race(
                true,
                200,
                409);
    }

    @Test
    void linkingWaitsForDeletion() throws Exception {
        race(
                false,
                204,
                404);
    }

    private static void race(
            boolean linkingFirst,
            int firstStatus,
            int secondStatus) throws Exception {
        final var id = tune();
        final var album = album();
        final var track = track(album);
        final Supplier<Response> link = () -> save(album, track, 0, """
                {"tuneId":"%s"}
                """.formatted(id));
        final Supplier<Response> delete = () -> authorized().delete(TUNES + id + "?revision=0");
        compete(
                linkingFirst
                        ? link
                        : delete,
                linkingFirst
                        ? delete
                        : link,
                firstStatus,
                secondStatus);
        verifyRace(
                album,
                track,
                id,
                linkingFirst);
    }

    private static void compete(Supplier<Response> leading, Supplier<Response> following,
            int firstStatus, int secondStatus) throws Exception {
        final var config = ConfigProvider.getConfig();
        try (var db = DriverManager.getConnection(
                config.getValue("quarkus.datasource.jdbc.url", String.class),
                config.getValue("quarkus.datasource.username", String.class),
                config.getValue("quarkus.datasource.password", String.class));
                var statement = db.createStatement()) {
            db.setAutoCommit(false);
            // 先行操作が曲を確保した後、最初の書き込みの世代更新で待たせる。
            statement.execute("SELECT * FROM public_data_generation FOR UPDATE");
            final var first = CompletableFuture.supplyAsync(leading);
            awaitBlocked(statement, 1);
            final var second = CompletableFuture.supplyAsync(following);
            awaitBlocked(statement, 2);
            db.commit();
            first.get(10, TimeUnit.SECONDS).then().statusCode(firstStatus);
            second.get(10, TimeUnit.SECONDS).then().statusCode(secondStatus);
            try (var rows = statement.executeQuery(
                    "SELECT count(*) FROM track_tune tt LEFT JOIN tune t ON t.domain_id=tt.tune_id "
                            + "WHERE tt.tune_id IS NOT NULL AND t.domain_id IS NULL")) {
                assertThat(rows.next()).isTrue();
                assertThat(rows.getInt(1)).isZero();
            }
        }
    }

    private static void verifyRace(
            String album,
            String track,
            String id,
            boolean linkingFirst) {
        authorized().get(ADMIN + album).then().statusCode(200)
                .body(
                        "title",
                        equalTo(
                                linkingFirst
                                        ? "更新後"
                                        : "元の作品"))
                .body(
                        "tracks[0].displayTitle",
                        equalTo(
                                linkingFirst
                                        ? "朝の曲"
                                        : "元の曲目"))
                .body("tracks[0].trackId", equalTo(track))
                .body(
                        "tracks[0].tunes.tuneId",
                        equalTo(
                                linkingFirst
                                        ? List.of(id)
                                        : List.of()));
    }

    private static void awaitBlocked(Statement statement, int depth) throws SQLException {
        final long start = System.nanoTime();
        boolean waiting = false;
        while (!waiting && System.nanoTime() - start < TimeUnit.SECONDS.toNanos(10)) {
            statement.execute("SELECT pg_stat_clear_snapshot(), pg_sleep(0.02)");
            try (var rows = statement.executeQuery("""
                    WITH RECURSIVE blocked(pid,level) AS (
                      SELECT pg_backend_pid(),0
                      UNION ALL
                      SELECT a.pid,b.level+1 FROM pg_stat_activity a JOIN blocked b
                        ON b.pid=ANY(pg_blocking_pids(a.pid)) WHERE b.level<2
                    ) SELECT max(level) FROM blocked
                    """)) {
                waiting = rows.next() && rows.getInt(1) == depth;
            }
        }
        assertThat(waiting).as("先行操作からのロック待ちの深さ %d", depth).isTrue();
    }
}
