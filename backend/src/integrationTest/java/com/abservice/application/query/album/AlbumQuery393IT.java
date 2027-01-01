package com.abservice.application.query.album;

import com.abservice.application.query.Audience;
import com.abservice.test.CleanDatabase;
import com.abservice.infrastructure.persistence.datasource.AlbumExternalAudioRow;
import com.abservice.infrastructure.persistence.datasource.AlbumTrackRow;
import com.abservice.infrastructure.persistence.datasource.AlbumTrackTuneRow;
import com.abservice.infrastructure.persistence.entity.AlbumTableRecord;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.QuarkusTestProfile;
import io.quarkus.test.junit.TestProfile;
import io.quarkus.test.vertx.RunOnVertxContext;
import io.quarkus.test.vertx.UniAsserter;
import io.smallrye.mutiny.Multi;
import io.smallrye.mutiny.Uni;
import io.vertx.mutiny.sqlclient.Pool;
import io.vertx.mutiny.sqlclient.Row;
import io.vertx.mutiny.sqlclient.RowSet;
import io.vertx.mutiny.sqlclient.SqlClient;
import io.vertx.mutiny.sqlclient.Tuple;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import java.time.ZoneOffset;
import java.time.OffsetDateTime;
import java.time.Duration;
import java.util.stream.Stream;
import java.util.function.Function;
import jakarta.inject.Inject;
import java.util.Optional;
import java.util.Arrays;
import java.util.Collections;

import java.util.List;
import java.util.Locale;
import java.util.Map;

import java.util.UUID;
import java.util.function.Supplier;
import java.util.stream.StreamSupport;
import org.hibernate.reactive.mutiny.Mutiny;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Opt-in research harness. Synthetic data only; not an HTTP or production
 * benchmark.
 */
@QuarkusTest
@ExtendWith(CleanDatabase.class)
@TestProfile(AlbumQuery393IT.Profile.class)
@EnabledIfEnvironmentVariable(named = "ABSERVICE_QUERY393", matches = "true")
class AlbumQuery393IT {
    public static class Profile implements QuarkusTestProfile {
        @Override
        public Map<String, String> getConfigOverrides() {
            return Map.of(
                    "quarkus.datasource.reactive.max-size",
                    "2",
                    "quarkus.hibernate-orm.statistics",
                    "true");
        }
    }
    @Inject
    private Pool pool;
    @Inject
    private GetAlbumService current;
    @Inject
    private Mutiny.SessionFactory factory;
    private final String id = "query393-" + UUID.randomUUID();
    private int sqlCount;
    private ConnectionTrace trace;

    private Uni<RowSet<Row>> sql(
            SqlClient client,
            String text,
            Object... params) {
        sqlCount++;
        return Optional.ofNullable(
                text.startsWith("SELECT")
                        ? trace
                        : null)
                .map(
                        active -> client.preparedQuery(active.wrap(text))
                                .execute(Tuple.tuple(Arrays.asList(params)))
                                .invoke(result -> active.record(text, result)))
                .orElseGet(() -> client.preparedQuery(text).execute(Tuple.tuple(Arrays.asList(params))));
    }
    private static <T> List<T> rows(
            RowSet<Row> result,
            Function<Row, T> map) {
        return dataRows(result).map(map).toList();
    }
    private Uni<List<AlbumExternalAudioRow>> audios(long albumId) {
        return sql(
                pool,
                "SELECT album_id,domain_id,display_order,url FROM album_external_audio "
                        + "WHERE album_id=$1 ORDER BY display_order",
                albumId)
                .map(
                        r -> rows(
                                r,
                                x -> new AlbumExternalAudioRow(
                                        x.getLong("album_id"),
                                        x.getString("domain_id"),
                                        x.getInteger("display_order"),
                                        x.getString("url"))));
    }
    private Uni<List<AlbumTrackRow>> tracks(long albumId) {
        return sql(
                pool,
                "SELECT domain_id,track_no,title,artist_display_name,artist_sort_key, "
                        + "section_key,section_title FROM track WHERE album_id=$1 ORDER BY track_no",
                albumId)
                .map(
                        r -> rows(
                                r,
                                x -> new AlbumTrackRow(
                                        x.getString("domain_id"),
                                        x.getInteger("track_no"),
                                        x.getString("title"),
                                        x.getString("artist_display_name"),
                                        x.getString("artist_sort_key"),
                                        x.getInteger("section_key"),
                                        x.getString("section_title"))));
    }
    private Uni<List<AlbumTrackTuneRow>> tunes(List<AlbumTrackRow> tracks) {
        return tracks.isEmpty()
                ? Uni.createFrom().item(List.of())
                : queryTunes(tracks);
    }
    private Uni<List<AlbumTrackTuneRow>> queryTunes(List<AlbumTrackRow> tracks) {
        final String[] ids = tracks.stream().map(AlbumTrackRow::trackId).toArray(String[]::new);
        return sql(
                pool,
                "SELECT "
                        + "t.domain_id,tt.seq,tt.tune_title,tt.composer_credit_override,tt.arranger_cr"
                        + "edit_override,tt.source_performer_credit,tt.link_url FROM track_tune tt JOIN track t ON "
                        + "t.track_id=tt.track_id WHERE t.domain_id=ANY($1) ORDER BY "
                        + "t.domain_id,tt.seq",
                (Object) ids)
                .map(
                        r -> rows(
                                r,
                                x -> new AlbumTrackTuneRow(
                                        x.getString("domain_id"),
                                        x.getInteger("seq"),
                                        x.getString("tune_title"),
                                        x.getString("composer_credit_override"),
                                        x.getString("arranger_credit_override"),
                                        x.getString("source_performer_credit"),
                                        x.getString("link_url"), null, null, null, null, null, null, null)));
    }
    private static AlbumTableRecord album(Row x) {
        return new AlbumTableRecord().setAlbumId(x.getLong("album_id"))
                .setDomainId(x.getString("domain_id")).setVersion(x.getInteger("version"))
                .setTitle(x.getString("title")).setReleaseDate(x.getLocalDate("release_date"))
                .setArtistDisplayName(x.getString("artist_display_name"))
                .setArtistSortKey(x.getString("artist_sort_key"))
                .setDescription(x.getString("description")).setDescriptionFormat(x.getString("description_format"))
                .setCatalogNumber(x.getString("catalog_number")).setIsdn(x.getString("isdn"))
                .setEventName(x.getString("event_name")).setEventDate(x.getLocalDate("event_date"))
                .setEventPlace(x.getString("event_place")).setEventSpaceNumber(x.getString("event_space_number"))
                .setEventCircleName(x.getString("event_circle_name")).setEventNote(x.getString("event_note"))
                .setPublishedAt(
                        Optional.ofNullable(x.getLocalDateTime("published_at"))
                                .map(value -> value.toInstant(ZoneOffset.UTC)).orElse(null))
                .setCoverImageKey(x.getString("cover_image_key")).setBasePriceAmount(x.getInteger("base_price_amount"))
                .setBasePriceCurrency(x.getString("base_price_currency"))
                .setOriginalWorkNote(x.getString("original_work_note"));
    }
    @ConfigProperty(name = "abservice.assets.public-base-path")
    private String assetBase;
    @ConfigProperty(name = "abservice.track.tune-title-separator")
    private String separator;

    private GetAlbumResult result(
            AlbumTableRecord a,
            List<AlbumExternalAudioRow> audio,
            List<AlbumTrackRow> track,
            List<AlbumTrackTuneRow> tune) {
        return GetAlbumService.toResult(
                a,
                assetBase,
                audio,
                AlbumViewMapper.toTrackViews(
                        track,
                        tune,
                        separator));
    }
    private Uni<GetAlbumResult> direct(
            String domainId,
            Audience audience,
            boolean parallel) {
        return sql(
                pool,
                "SELECT * FROM album WHERE domain_id=$1" + (audience == Audience.PUBLIC
                        ? " AND published_at IS NOT NULL"
                        : ""),
                domainId)
                .flatMap(r -> directResult(r, parallel));
    }
    private Uni<GetAlbumResult> directResult(RowSet<Row> result, boolean parallel) {
        return dataRows(result).findFirst()
                .map(AlbumQuery393IT::album)
                .map(
                        a -> parallel
                                ? parallelRelations(a)
                                : sequentialRelations(a))
                .orElseGet(() -> Uni.createFrom().item(new GetAlbumResult.NotFound()));
    }
    private Uni<GetAlbumResult> sequentialRelations(AlbumTableRecord a) {
        return audios(a.getAlbumId()).flatMap(
                audio -> tracks(a.getAlbumId())
                        .flatMap(
                                track -> tunes(track).map(
                                        tune -> result(
                                                a,
                                                audio,
                                                track,
                                                tune))));
    }
    private Uni<GetAlbumResult> parallelRelations(AlbumTableRecord a) {
        return Uni.combine().all().unis(
                audios(a.getAlbumId()),
                tracks(a.getAlbumId()).flatMap(track -> tunes(track).map(tune -> Map.entry(track, tune))))
                .asTuple().map(
                        t -> result(
                                a,
                                t.getItem1(),
                                t.getItem2().getKey(),
                                t.getItem2().getValue()));
    }
    private Uni<GetAlbumResult> baseline(String domainId, Audience audience) {
        return current.query(new GetAlbumQuery(domainId, audience));
    }

    private Uni<Void> seed(int n, boolean published) {
        return sql(
                pool,
                """
                        INSERT INTO album(domain_id,title,release_date,artist_display_name,artist_sort_key,
                            description,description_format,catalog_number,isdn,event_name,event_date,event_place,
                            event_space_number,event_circle_name,event_note,published_at,cover_image_key,
                            base_price_amount,base_price_currency,original_work_note)
                        VALUES($1,'Synthetic Album',DATE '2024-01-01','Synthetic Artist','artist','description',
                            'PLAIN_TEXT','CAT-393','ISDN-TEST','event',DATE '2024-02-01','place','space','circle',
                            'note',CASE WHEN $2 THEN TIMESTAMP '2024-01-01' END,'synthetic/cover',100,'JPY','original')
                        RETURNING album_id
                        """,
                id,
                published)
                .flatMap(r -> seedChildren(r.iterator().next().getLong("album_id"), n));
    }
    private Uni<Void> seedChildren(long albumId, int count) {
        return Multi.createFrom().range(1, count + 1).onItem()
                .transformToUniAndConcatenate(i -> seedTrack(albumId, i)).collect().asList()
                .chain(
                        () -> sql(
                                pool,
                                """
                                        INSERT INTO album_external_audio(domain_id,album_id,display_order,url)
                                        VALUES($1,$2,2,'https://example.invalid/b'),($3,$2,1,'https://example.invalid/a')
                                        """,
                                id + "-b",
                                albumId,
                                id + "-a"))
                .replaceWithVoid();
    }
    private Uni<RowSet<Row>> seedTrack(long albumId, int number) {
        return sql(
                pool,
                """
                        INSERT INTO track(domain_id,album_id,track_no,title,artist_display_name,artist_sort_key)
                        VALUES($1,$2,$3,$4,'track artist','track key') RETURNING track_id
                        """,
                id + "-" + number,
                albumId,
                number,
                number % 2 == 0
                        ? null
                        : "Track " + number)
                .flatMap(
                        t -> sql(
                                pool,
                                """
                                        INSERT INTO track_tune(track_id,seq,tune_title,composer_credit_override,
                                            arranger_credit_override,link_url)
                                        VALUES($1,2,'Tune B',NULL,'arranger','https://example.invalid/tune'),
                                            ($1,1,'Tune A','composer',NULL,NULL)
                                        """,
                                t.iterator().next().getLong("track_id")));
    }
    private Uni<Void> clean() {
        return sql(
                pool,
                "DELETE FROM track WHERE album_id IN (SELECT album_id FROM album WHERE domain_id=$1)",
                id)
                .chain(
                        () -> sql(
                                pool,
                                "DELETE FROM album WHERE domain_id=$1",
                                id))
                .replaceWithVoid();
    }
    private Uni<Void> compare(Audience audience) {
        factory.getStatistics().clear();
        return baseline(id, audience).flatMap(expected -> {
            final int count = expected instanceof GetAlbumResult.Found found
                    ? (found.album().tracks().isEmpty()
                            ? 3
                            : 4)
                    : 1;
            assertThat(factory.getStatistics().getQueryExecutionCount()).isEqualTo(count);
            sqlCount = 0;
            return direct(
                    id,
                    audience,
                    false).invoke(actual -> {
                        assertThat(actual).isEqualTo(expected);
                        assertThat(sqlCount).isEqualTo(count);
                    })
                    .chain(() -> {
                        sqlCount = 0;
                        return direct(
                                id,
                                audience,
                                true);
                    })
                    .invoke(actual -> {
                        assertThat(actual).isEqualTo(expected);
                        assertThat(sqlCount).isEqualTo(count);
                    });
        }).replaceWithVoid();
    }

    @Test
    @RunOnVertxContext
    void equivalentDetailsAndVisibility(UniAsserter a) {
        a.execute(
                () -> baseline(id, Audience.PUBLIC)
                        .invoke(x -> assertThat(x).isInstanceOf(GetAlbumResult.NotFound.class))
                        .chain(
                                () -> direct(
                                        id,
                                        Audience.PUBLIC,
                                        true))
                        .invoke(x -> assertThat(x).isInstanceOf(GetAlbumResult.NotFound.class)));
        a.execute(() -> seed(0, true));
        a.execute(
                () -> sql(
                        pool,
                        """
                                UPDATE album SET artist_sort_key=NULL,description=NULL,catalog_number=NULL,isdn=NULL,
                                    event_name=NULL,event_date=NULL,event_place=NULL,event_space_number=NULL,
                                    event_circle_name=NULL,event_note=NULL,cover_image_key=NULL,base_price_amount=NULL,
                                    base_price_currency=NULL,original_work_note=NULL WHERE domain_id=$1
                                """,
                        id));
        a.execute(() -> compare(Audience.PUBLIC));
        a.execute(this::clean);
        for (final int n : new int[]{1, 24}) {
            a.execute(() -> seed(n, true));
            a.execute(() -> compare(Audience.PUBLIC));
            a.execute(this::clean);
        }
        a.execute(() -> seed(1, false));
        a.execute(() -> compare(Audience.PUBLIC));
        a.execute(() -> compare(Audience.ADMIN));
        a.execute(this::clean);
    }

    private Uni<Void> measure(String name, Supplier<Uni<GetAlbumResult>> read) {
        return Multi.createFrom().iterable(Collections.nCopies(30, read)).onItem()
                .transformToUniAndConcatenate(Supplier::get).collect().asList()
                .chain(() -> measuredReads(read)).invoke(times -> reportTimes(name, times)).replaceWithVoid();
    }
    private Uni<List<Long>> measuredReads(Supplier<Uni<GetAlbumResult>> read) {
        sqlCount = 0;
        factory.getStatistics().clear();
        return Multi.createFrom().iterable(Collections.nCopies(100, read)).onItem()
                .transformToUniAndConcatenate(AlbumQuery393IT::timedRead).collect().asList();
    }
    private static Uni<Long> timedRead(Supplier<Uni<GetAlbumResult>> read) {
        final long start = System.nanoTime();
        return read.get().invoke(result -> assertThat(result).isInstanceOf(GetAlbumResult.Found.class))
                .replaceWith(() -> System.nanoTime() - start);
    }
    private void reportTimes(String name, List<Long> times) {
        final List<Long> sorted = times.stream().sorted().toList();
        System.out.printf(
                Locale.ROOT,
                "QUERY393 name=%s n=100 p50_ms=%.3f p95_ms=%.3f direct_statements=%d hibernate_queries=%d%n",
                name,
                sorted.get(49) / 1e6,
                sorted.get(94) / 1e6,
                sqlCount,
                factory.getStatistics().getQueryExecutionCount());
    }
    @Test
    @RunOnVertxContext
    void warmedLocalReadSample(UniAsserter a) {
        a.execute(() -> seed(24, true));
        a.execute(() -> measure("hibernate-sequential", () -> baseline(id, Audience.PUBLIC)));
        a.execute(
                () -> measure(
                        "vertx-sequential",
                        () -> direct(
                                id,
                                Audience.PUBLIC,
                                false)));
        a.execute(
                () -> measure(
                        "vertx-parallel",
                        () -> direct(
                                id,
                                Audience.PUBLIC,
                                true)));
        a.execute(
                () -> measure(
                        "vertx-parallel-repeat",
                        () -> direct(
                                id,
                                Audience.PUBLIC,
                                true)));
        a.execute(
                () -> measure(
                        "vertx-sequential-repeat",
                        () -> direct(
                                id,
                                Audience.PUBLIC,
                                false)));
        a.execute(() -> measure("hibernate-sequential-repeat", () -> baseline(id, Audience.PUBLIC)));
        a.execute(this::clean);
    }
    @Test
    @RunOnVertxContext
    void nestedSessionsAreReused(UniAsserter a) {
        a.execute(() -> factory.withSession(outer -> factory.withSession(inner -> {
            assertThat(inner).isSameAs(outer);
            return outer.createNativeQuery("SELECT pg_backend_pid()", Integer.class).getSingleResult()
                    .flatMap(
                            first -> inner.createNativeQuery("SELECT pg_backend_pid()", Integer.class).getSingleResult()
                                    .invoke(second -> assertThat(second).isEqualTo(first)));
        })));
        a.execute(() -> factory.withStatelessSession(outer -> factory.withStatelessSession(inner -> {
            assertThat(inner).isSameAs(outer);
            return outer.createNativeQuery("SELECT pg_backend_pid()", Integer.class).getSingleResult()
                    .flatMap(
                            first -> inner.createNativeQuery("SELECT pg_backend_pid()", Integer.class).getSingleResult()
                                    .invoke(second -> assertThat(second).isEqualTo(first)));
        })));
    }
    @Test
    @RunOnVertxContext
    void twoConnectionBoundAndSnapshotBoundary(UniAsserter a) {
        a.execute(() -> seed(1, true));
        a.execute(() -> {
            final long start = System.nanoTime();
            return Uni.combine().all().unis(sleepRequests())
                    .with(results -> {
                        final long distinct = results.stream().distinct().count();
                        assertThat(distinct).isEqualTo(2);
                        System.out.printf(
                                Locale.ROOT,
                                "QUERY393 pool_max=2 concurrent_requests=6 distinct_backends=%d elapsed_ms=%.3f%n",
                                distinct,
                                (System.nanoTime() - start) / 1e6);
                        return distinct;
                    });
        });
        a.execute(
                () -> pool.withTransaction(
                        c -> sql(c, "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
                                .chain(
                                        () -> sql(
                                                c,
                                                "SELECT title FROM album WHERE domain_id=$1",
                                                id))
                                .flatMap(
                                        before -> sql(
                                                pool,
                                                "UPDATE album SET title='Changed' WHERE domain_id=$1",
                                                id)
                                                .chain(
                                                        () -> sql(
                                                                c,
                                                                "SELECT title FROM album WHERE domain_id=$1",
                                                                id))
                                                .invoke(
                                                        after -> assertThat(after.iterator().next().getString("title"))
                                                                .isEqualTo(
                                                                        before.iterator().next()
                                                                                .getString("title"))))));
        a.assertThat(
                () -> sql(
                        pool,
                        "SELECT title FROM album WHERE domain_id=$1",
                        id),
                rows -> assertThat(rows.iterator().next().getString("title")).isEqualTo("Changed"));
        a.execute(this::clean);
    }

    private static Stream<Row> dataRows(RowSet<Row> result) {
        return StreamSupport.stream(result.spliterator(), false)
                .filter(
                        row -> row.getColumnIndex("q393_present") < 0
                                || Boolean.TRUE.equals(row.getBoolean("q393_present")));
    }

    private Uni<Void> traceRequest(
            String name,
            boolean parallel,
            int delayMillis,
            int expectedQueries) {
        return traceRequest(
                name,
                parallel,
                delayMillis,
                expectedQueries,
                2);
    }

    private Uni<Void> traceRequest(
            String name,
            boolean parallel,
            int delayMillis,
            int expectedQueries,
            int availableConnections) {
        return baseline(id, Audience.PUBLIC).flatMap(expected -> {
            final ConnectionTrace observation = new ConnectionTrace(
                    name,
                    delayMillis,
                    availableConnections);
            trace = observation;
            sqlCount = 0;
            return direct(
                    id,
                    Audience.PUBLIC,
                    parallel).invoke(actual -> {
                        assertThat(actual).isEqualTo(expected);
                        assertThat(sqlCount).isEqualTo(expectedQueries);
                        observation.verify(expectedQueries, parallel);
                    }).ifNoItem().after(Duration.ofSeconds(10)).fail().eventually(() -> trace = null);
        }).replaceWithVoid();
    }

    @Test
    @RunOnVertxContext
    void albumRequestConnectionAssignments(UniAsserter a) {
        a.execute(() -> seed(24, true));
        a.execute(
                () -> traceRequest(
                        "sequential",
                        false,
                        0,
                        4));
        a.execute(
                () -> traceRequest(
                        "parallel",
                        true,
                        0,
                        4));
        a.execute(
                () -> traceRequest(
                        "sequential-held",
                        false,
                        50,
                        4));
        a.execute(
                () -> traceRequest(
                        "parallel-held",
                        true,
                        50,
                        4));
        a.execute(() -> pool.withConnection(reserved -> {
            assertThat(reserved).isNotNull();
            return traceRequest(
                    "parallel-one-available",
                    true,
                    50,
                    4,
                    1);
        }));
        a.execute(this::clean);
        a.execute(() -> seed(0, true));
        a.execute(
                () -> sql(
                        pool,
                        "DELETE FROM album_external_audio WHERE album_id IN "
                                + "(SELECT album_id FROM album WHERE domain_id=$1)",
                        id));
        a.execute(
                () -> traceRequest(
                        "empty-relations-sequential",
                        false,
                        0,
                        3));
        a.execute(
                () -> traceRequest(
                        "empty-relations-parallel",
                        true,
                        0,
                        3));
        a.execute(this::clean);
        a.execute(
                () -> traceRequest(
                        "missing-sequential",
                        false,
                        0,
                        1));
        a.execute(
                () -> traceRequest(
                        "missing-parallel",
                        true,
                        0,
                        1));
    }

    /** Each probe is part of the data statement, including an empty result. */
    private static final class ConnectionTrace {
        private final String name;
        private final int delayMillis;
        private final int availableConnections;
        private List<StatementObservation> statements = List.of();

        private ConnectionTrace(
                String name,
                int delayMillis,
                int availableConnections) {
            this.name = name;
            this.delayMillis = delayMillis;
            this.availableConnections = availableConnections;
        }

        private String wrap(String query) {
            // The pool still acquires/releases each statement's connection itself.
            // The outer join retains telemetry when the data SELECT returns no rows.
            return "WITH q393_hold AS MATERIALIZED (SELECT pg_sleep(" + delayMillis + " / 1000.0)) "
                    + "SELECT pg_backend_pid() AS q393_pid, statement_timestamp() AS q393_start, "
                    + "clock_timestamp() AS q393_observed, data.* FROM q393_hold "
                    + "LEFT JOIN LATERAL (SELECT original.*, true AS q393_present, "
                    + "row_number() OVER () AS q393_order FROM (" + query + ") original) data ON true "
                    + "ORDER BY data.q393_order";
        }

        private void record(String query, RowSet<Row> result) {
            final List<Row> all = StreamSupport.stream(result.spliterator(), false).toList();
            assertThat(all).isNotEmpty();
            final Row first = all.getFirst();
            final int pid = first.getInteger("q393_pid");
            assertThat(all).allSatisfy(row -> assertThat(row.getInteger("q393_pid")).isEqualTo(pid));
            final StatementObservation statement = new StatementObservation(
                    stage(query),
                    pid,
                    first.getOffsetDateTime("q393_start"),
                    all.stream().map(row -> row.getOffsetDateTime("q393_observed"))
                            .max(OffsetDateTime::compareTo).orElseThrow(),
                    dataRows(result).count());
            statements = Stream.concat(statements.stream(), Stream.of(statement)).toList();
            System.out.printf(
                    Locale.ROOT,
                    "QUERY393_CONNECTION request=%s stage=%s pid=%d db_start=%s db_observed=%s data_rows=%d%n",
                    name,
                    statement.stage(),
                    pid,
                    statement.start(),
                    statement.end(),
                    statement.rows());
        }

        private static String stage(String query) {
            return Stream.of(
                    Map.entry("FROM album_external_audio", "external-audio"),
                    Map.entry("FROM track_tune", "track-tune"),
                    Map.entry("FROM track ", "track"))
                    .filter(entry -> query.contains(entry.getKey())).map(Map.Entry::getValue).findFirst()
                    .orElse("album");
        }

        private void verify(int expectedQueries, boolean parallel) {
            assertThat(statements).hasSize(expectedQueries);
            assertThat(statements.stream().map(StatementObservation::stage).distinct().count())
                    .isEqualTo(expectedQueries);
            final long distinct = statements.stream().map(StatementObservation::pid).distinct().count();
            assertThat(distinct).isBetween(1L, (long) availableConnections);
            final long peak = statements.stream().mapToLong(this::overlapAtStart).max().orElseThrow();
            assertThat(peak).isBetween(
                    1L,
                    parallel
                            ? (long) availableConnections
                            : 1L);
            final long expectedParallel = parallel && delayMillis > 0
                    ? availableConnections
                    : 0;
            Optional.of(expectedParallel).filter(count -> count > 0).ifPresent(count -> {
                assertThat(peak).isEqualTo(count);
                assertThat(distinct).isEqualTo(count);
            });
            System.out.printf(
                    Locale.ROOT,
                    "QUERY393_CONNECTION_SUMMARY request=%s statements=%d distinct_backends=%d "
                            + "peak_db_statements=%d added_hold_ms=%d available_connections=%d%n",
                    name,
                    statements.size(),
                    distinct,
                    peak,
                    delayMillis,
                    availableConnections);
        }

        private long overlapAtStart(StatementObservation at) {
            return statements.stream()
                    .filter(s -> !s.start().isAfter(at.start()) && s.end().isAfter(at.start())).count();
        }
    }

    private record StatementObservation(
            String stage,
            int pid,
            OffsetDateTime start,
            OffsetDateTime end,
            long rows) {
    }

    private List<Uni<Integer>> sleepRequests() {
        return Collections.nCopies(6, pool).stream().map(this::sleepRequest).toList();
    }
    private Uni<Integer> sleepRequest(Pool client) {
        return client.withConnection(c -> sql(c, "SELECT pg_backend_pid() AS pid,pg_sleep(0.05)"))
                .map(rows -> rows.iterator().next().getInteger("pid"));
    }
}
