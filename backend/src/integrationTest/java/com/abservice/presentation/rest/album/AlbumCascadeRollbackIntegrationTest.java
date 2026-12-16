package com.abservice.presentation.rest.album;

import static com.abservice.presentation.rest.AdminAuth.authorized;
import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasKey;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.nullValue;

import com.abservice.test.CleanDatabase;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.QuarkusTestProfile;
import io.quarkus.test.junit.TestProfile;
import com.abservice.domain.model.aggregate.distribution.DistributionOccasion;
import com.abservice.domain.repository.distribution.DistributionOccasionRepository;
import com.abservice.infrastructure.persistence.datasource.DistributionOccasionDataSource;
import io.smallrye.mutiny.Uni;
import io.vertx.core.Vertx;
import io.smallrye.common.vertx.VertxContext;
import io.quarkus.vertx.core.runtime.context.VertxContextSafetyToggle;
import jakarta.inject.Inject;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.inject.Alternative;
import org.hibernate.reactive.mutiny.Mutiny;
import java.time.Duration;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import io.restassured.http.ContentType;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.eclipse.microprofile.config.ConfigProvider;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** 実際の記事保存をDB制約で失敗させ、別接続からcommit済み状態を確認する。 */
@QuarkusTest
@ExtendWith(CleanDatabase.class)
@TestProfile(AlbumCascadeRollbackIntegrationTest.ControlledClaims.class)
@DisplayName("作品の連動操作で記事保存が失敗した場合のrollback")
class AlbumCascadeRollbackIntegrationTest {

    @Inject
    private DistributionOccasionRepository distributions;
    @Inject
    private PausedClaims claims;
    @Inject
    private Vertx vertx;

    public static class ControlledClaims implements QuarkusTestProfile {
        @Override
        public Set<Class<?>> getEnabledAlternatives() {
            return Set.of(PausedClaims.class);
        }
    }

    @Test
    @DisplayName("削除が後続機会の世代競合に負けると先行機会の失効も戻り、勝った構成訂正だけが残る")
    void losingDeletionRollsBackEarlierOccasionAfterConcurrentRemoval() throws Exception {
        final var albumId = createPublishedAlbum();
        final var articleId = createPublishedArticle(albumId);
        final var firstId = "00000000-0000-4000-8000-000000000001";
        final var secondId = "00000000-0000-4000-8000-000000000002";
        final var firstLine = createDistribution(
                albumId,
                firstId,
                "CONFIRMED");
        createDistribution(
                albumId,
                secondId,
                "DRAFT");
        final var firstBefore = distributionState(firstLine);
        final var albumBefore = albumState(albumId);
        final var articleBefore = articleState(articleId);
        final var generationBefore = generation();
        claims.hold(firstId, secondId);
        final var deletion = CompletableFuture.supplyAsync(() -> execute("delete", albumId));
        try {
            final var paused = claims.awaitPause();
            assertThat(paused.firstReferenceLost()).isTrue();
            assertThat(paused.firstRevision()).isGreaterThan(firstBefore.revision());
            final var winning = onEventLoop(() -> removeOnlyLine(secondId)).await().atMost(Duration.ofSeconds(10));
            assertThat(winning.revision().value()).isGreaterThan(paused.expectedSecondRevision());
            claims.release();
            assertThat(deletion.get(10, TimeUnit.SECONDS)).isEqualTo(409);
            assertThat(albumState(albumId)).isEqualTo(albumBefore);
            assertThat(articleState(articleId)).isEqualTo(articleBefore);
            assertThat(generation()).isEqualTo(generationBefore);
            assertThat(distributionState(firstLine)).isEqualTo(firstBefore);
            final var secondAfter = onEventLoop(
                    () -> distributions.findByIdWithRevision(new DistributionOccasion.Id(secondId)))
                    .await().atMost(Duration.ofSeconds(10));
            assertThat(secondAfter.revision()).isEqualTo(winning.revision());
            assertThat(secondAfter.occasion().lines()).isEmpty();
            assertThat(secondAfter.occasion().context()).isEqualTo(winning.occasion().context());
            assertThat(secondAfter.occasion().status()).isEqualTo(winning.occasion().status());
        } finally {
            claims.release();
            deletion.get(10, TimeUnit.SECONDS);
        }
    }

    private Uni<DistributionOccasionRepository.Revisioned> removeOnlyLine(String occasionId) {
        return distributions.findByIdWithRevision(new DistributionOccasion.Id(occasionId))
                .flatMap(
                        saved -> distributions.update(
                                saved.occasion().removeLine(saved.occasion().lines().getFirst().id()),
                                saved.revision()));
    }

    @SuppressWarnings("PMD.ForbiddenUnusedLambdaParameter") // VERTX-CALLBACK: Void通知で独立した文脈を開始する。
    private <T> Uni<T> onEventLoop(Supplier<Uni<T>> operation) {
        return Uni.createFrom().emitter(emitter -> {
            final var context = VertxContext.createNewDuplicatedContext(vertx.getOrCreateContext());
            VertxContextSafetyToggle.setContextSafe(context, true);
            context.runOnContext(_ -> operation.get().subscribe().with(emitter::complete, emitter::fail));
        });
    }

    /** 実DBの照会・更新を使い、削除の2機会目のCAS直前だけを同期させる。 */
    @Alternative
    @ApplicationScoped
    public static class PausedClaims extends DistributionOccasionDataSource {
        private final AtomicBoolean armed = new AtomicBoolean();
        private String firstId = "";
        private String targetId = "";
        private CompletableFuture<Pause> entered = new CompletableFuture<>();
        private CompletableFuture<Void> resume = CompletableFuture.completedFuture(null);

        /** CDIプロキシ専用。実Beanは注入コンストラクタを使う。 */
        PausedClaims() {
            super(null);
        }

        @Inject
        PausedClaims(Mutiny.SessionFactory sessionFactory) {
            super(sessionFactory);
        }

        void hold(String first, String target) {
            firstId = first;
            targetId = target;
            entered = new CompletableFuture<>();
            resume = new CompletableFuture<>();
            armed.set(true);
        }

        Pause awaitPause() throws Exception {
            return entered.get(10, TimeUnit.SECONDS);
        }

        void release() {
            resume.complete(null);
        }

        @Override
        public Uni<Integer> claim(String id, int expectedVersion) {
            return shouldPause(id)
                    ? pausedClaim(id, expectedVersion)
                    : super.claim(id, expectedVersion);
        }

        private boolean shouldPause(String id) {
            return id.equals(targetId)
                    ? armed.compareAndSet(true, false)
                    : false;
        }

        private Uni<Integer> pausedClaim(String id, int expectedVersion) {
            return super.findByDomainId(firstId)
                    .invoke(
                            record -> entered.complete(
                                    new Pause(
                                            record.getLines().getFirst().getActiveAlbumId() == null,
                                            record.getVersion(),
                                            expectedVersion)))
                    .chain(() -> onContext(resume))
                    .chain(() -> super.claim(id, expectedVersion));
        }

        @SuppressWarnings("PMD.ForbiddenUnusedLambdaParameter") // REACTIVE-API: fixture通知後に元のevent-loopへ戻す。
        private static Uni<Void> onContext(CompletableFuture<Void> future) {
            final var context = Vertx.currentContext();
            return Uni.createFrom().completionStage(future)
                    .emitOn(command -> context.runOnContext(_ -> command.run()))
                    .ifNoItem().after(Duration.ofSeconds(10)).fail();
        }
    }

    private record Pause(boolean firstReferenceLost, int firstRevision, int expectedSecondRevision) {
    }

    @ParameterizedTest
    @ValueSource(strings = {"unpublish", "delete"})
    @DisplayName("記事保存失敗で作品・記事・参照・世代が戻り、原因除去後は再実行できる")
    void failedArticleSaveRollsBackWholeOperation(String operation) throws SQLException {
        final var albumId = createPublishedAlbum();
        final var articleId = createPublishedArticle(albumId);
        final var lineId = createDistribution(albumId);
        final var distributionBefore = distributionState(lineId);
        final var albumBefore = albumState(albumId);
        final var articleBefore = articleState(articleId);
        final var generationBefore = generation();

        try (var connection = connection(); var statement = connection.createStatement()) {
            statement.execute(
                    "ALTER TABLE article ADD CONSTRAINT test_w04_reject_unpublish CHECK (is_public) NOT VALID");
            try {
                assertThat(execute(operation, albumId)).isEqualTo(500);
                assertThat(albumState(albumId)).isEqualTo(albumBefore);
                assertThat(articleState(articleId)).isEqualTo(articleBefore);
                assertThat(generation()).isEqualTo(generationBefore);
                assertThat(distributionState(lineId)).isEqualTo(distributionBefore);
            } finally {
                statement.execute("ALTER TABLE article DROP CONSTRAINT test_w04_reject_unpublish");
            }
        }

        assertThat(execute(operation, albumId)).isEqualTo(200);
        assertThat(articleState(articleId).get("publicFlag")).isEqualTo(false);
        assertThat(generation()).isNotEqualTo(generationBefore);
        final var distributionAfter = distributionState(lineId);
        assertThat(distributionAfter.albumId()).isEqualTo(albumId);
        assertThat(distributionAfter.price()).isEqualTo(500);
        assertThat(distributionAfter.method()).isEqualTo("Synthetic pickup");
        assertThat(distributionAfter.status()).isEqualTo("CONFIRMED");
        assertThat(distributionAfter.activeAlbumId())
                .isEqualTo(
                        operation.equals("delete")
                                ? null
                                : albumId);
        assertThat(distributionAfter.lost()).isEqualTo(operation.equals("delete"));
        assertThat(distributionAfter.revision() > distributionBefore.revision())
                .isEqualTo(operation.equals("delete"));
    }

    @Test
    @DisplayName("中央の参照の失効に失敗すると作品・頒布・記事が戻り、再実行で中央だけが失効する")
    void rollsBackMiddleReferenceAndRetries() throws SQLException {
        final var a = createPublishedAlbum();
        final var b = createPublishedAlbum();
        final var c = createPublishedAlbum();
        final var articleId = createPublishedArticle(a);
        appendReference(articleId, b);
        appendReference(articleId, c);
        final var lineId = createDistribution(b);
        final var before = distributionState(lineId);
        final var article = articleState(articleId);
        final var album = albumState(b);
        assertThat(article.get("albumId")).isNull();
        assertPublicReferences(
                articleId,
                List.of(
                        a,
                        b,
                        c));
        final var references = referenceState(articleId);
        final var previous = generation();
        try (var connection = connection(); var statement = connection.createStatement()) {
            statement.execute(
                    "ALTER TABLE article_album_reference ADD CONSTRAINT test_reject_loss "
                            + "CHECK (former_album_id IS NULL) NOT VALID");
            try {
                assertThat(execute("delete", b)).isEqualTo(500);
                assertThat(albumState(b)).isEqualTo(album);
                assertThat(distributionState(lineId)).isEqualTo(before);
                assertThat(articleState(articleId)).isEqualTo(article);
                assertThat(referenceState(articleId)).isEqualTo(references);
                assertThat(generation()).isEqualTo(previous);
            } finally {
                statement.execute("ALTER TABLE article_album_reference DROP CONSTRAINT test_reject_loss");
            }
        }
        assertThat(execute("delete", b)).isEqualTo(200);
        assertThat(distributionState(lineId).lost()).isTrue();
        assertThat(articleState(articleId).get("publicFlag")).isEqualTo(false);
        authorized().contentType(ContentType.JSON)
                .body("""
                        {"expectedRevision":%s,"articleType":"NOTE","title":"Stale",
                        "body":"stale","bodyFormat":"MARKDOWN"}
                        """.formatted(article.get("revision")))
                .put("/api/v1/articles/" + articleId).then().statusCode(409);
        assertThat(referenceState(articleId)).isEqualTo(a + ",lost:" + b + "," + c);
        given().get("/api/v1/articles/" + articleId).then().statusCode(404);
        authorized().get("/api/v1/admin/articles/" + articleId).then().statusCode(200)
                .body("albumId", nullValue())
                .body("formerAlbumId", nullValue())
                .body("albumReferences.size()", equalTo(3))
                .body("albumReferences[0].albumId", equalTo(a))
                .body("albumReferences[1].albumId", nullValue())
                .body("albumReferences[1].formerAlbumId", equalTo(b))
                .body("albumReferences[1].albumReferenceLostAt", notNullValue())
                .body("albumReferences[1].albumReferenceLostReason", equalTo("ALBUM_DELETED"))
                .body("albumReferences[2].albumId", equalTo(c));
        authorized().post("/api/v1/articles/" + articleId + "/publish").then().statusCode(409);
        final var lost = articleState(articleId);
        authorized().queryParam("expectedRevision", article.get("revision"))
                .delete(referencePath(articleId, b)).then().statusCode(409);
        assertThat(articleState(articleId)).isEqualTo(lost);
        authorized().queryParam("expectedRevision", lost.get("revision"))
                .delete(referencePath(articleId, b)).then().statusCode(200)
                .body("revision", equalTo(articleState(articleId).get("revision")));
        assertThat(referenceState(articleId)).isEqualTo(a + "," + c);
        assertThat(articleState(articleId).get("publicFlag")).isEqualTo(false);
        assertThat(articleState(articleId).get("body")).isEqualTo("fixture");
        authorized().post("/api/v1/articles/" + articleId + "/publish").then().statusCode(200);
        assertPublicReferences(articleId, List.of(a, c));
    }

    @Test
    @DisplayName("同じ作品を逆順に紹介する2記事を並行公開しても両方の紹介順を保つ")
    void publishesOppositeOrdersConcurrently() throws Exception {
        final var a = createPublishedAlbum();
        final var b = createPublishedAlbum();
        final var first = createPublishedArticle(a);
        final var second = createPublishedArticle(b);
        unpublishArticle(first);
        unpublishArticle(second);
        appendReference(first, b);
        appendReference(second, a);
        final var left = publishAsync(first);
        final var right = publishAsync(second);
        assertThat(left.get(20, TimeUnit.SECONDS)).isEqualTo(200);
        assertThat(right.get(20, TimeUnit.SECONDS)).isEqualTo(200);
        assertThat(articleState(first).get("publicFlag")).isEqualTo(true);
        assertThat(articleState(second).get("publicFlag")).isEqualTo(true);
        assertThat(referenceState(first)).isEqualTo(a + "," + b);
        assertThat(referenceState(second)).isEqualTo(b + "," + a);
    }

    @Test
    @DisplayName("複数参照を扱えない種別変更を拒否し、本文と紹介順を残す")
    void rejectsLegacyTypeChange() throws SQLException {
        final var id = createPublishedArticle(createPublishedAlbum());
        appendReference(id, createPublishedAlbum());
        final var before = articleState(id);
        assertThat(
                editArticle(
                        id,
                        before.get("revision"),
                        "NOTE",
                        "changed"))
                .isEqualTo(409);
        assertThat(articleState(id)).isEqualTo(before);
    }

    @Test
    @DisplayName("単数用の置換と解除は複数参照を上書きしない")
    void rejectsLegacyAlbumChanges() throws SQLException {
        final var id = createPublishedArticle(createPublishedAlbum());
        appendReference(id, createPublishedAlbum());
        final var before = articleState(id);
        final var path = "/api/v1/articles/" + id + "/album";
        final var replacement = authorized().contentType(ContentType.JSON)
                .body(
                        Map.of(
                                "albumId",
                                createPublishedAlbum(),
                                "expectedRevision",
                                before.get("revision")))
                .put(path).statusCode();
        final var removal = authorized().queryParam("expectedRevision", before.get("revision"))
                .delete(path).statusCode();
        assertThat(List.of(replacement, removal)).containsExactly(409, 409);
        assertThat(articleState(id)).isEqualTo(before);
    }

    @Test
    @DisplayName("複数作品を紹介する同じ記事の同一世代からの二重更新は片方だけを保存する")
    void editsSameArticleConcurrently() throws Exception {
        final var id = createPublishedArticle(createPublishedAlbum());
        appendReference(id, createPublishedAlbum());
        final var before = articleState(id);
        final var revision = before.get("revision");
        final var left = CompletableFuture.supplyAsync(
                () -> editArticle(
                        id,
                        revision,
                        "ALBUM",
                        "left"));
        final var right = CompletableFuture.supplyAsync(
                () -> editArticle(
                        id,
                        revision,
                        "ALBUM",
                        "right"));
        final var first = left.get(20, TimeUnit.SECONDS);
        assertThat(List.of(first, right.get(20, TimeUnit.SECONDS))).containsExactlyInAnyOrder(200, 409);
        final var after = articleState(id);
        assertThat(after.get("title")).isEqualTo(
                first == 200
                        ? "left"
                        : "right");
        assertThat(after.get("revision")).isNotEqualTo(revision);
        assertThat(after.get("albumReferences")).isEqualTo(before.get("albumReferences"));
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    @DisplayName("有効1件と失効1件の順序に関わらず単数操作を拒み、失効記録と本文を保つ")
    void preservesMixedReferences(boolean lostFirst) throws SQLException {
        final var a = createPublishedAlbum();
        final var b = createPublishedAlbum();
        final var id = createPublishedArticle(a);
        appendReference(id, b);
        final var removed = lostFirst
                ? a
                : b;
        assertThat(execute("delete", removed)).isEqualTo(200);
        final var before = articleState(id);
        final var lost = lostFirst
                ? "albumReferences[0]"
                : "albumReferences[1]";
        authorized().get("/api/v1/admin/articles/" + id).then().statusCode(200)
                .body(lost + ".formerAlbumId", equalTo(removed))
                .body(lost + ".albumReferenceLostAt", notNullValue())
                .body(lost + ".albumReferenceLostReason", equalTo("ALBUM_DELETED"));
        assertThat(referenceState(id)).isEqualTo(
                lostFirst
                        ? "lost:" + a + "," + b
                        : a + ",lost:" + b);
        assertThat(
                editArticle(
                        id,
                        before.get("revision"),
                        "NOTE",
                        "changed"))
                .isEqualTo(409);
        assertThat(articleState(id)).isEqualTo(before);
        final var path = "/api/v1/articles/" + id + "/album";
        authorized().contentType(ContentType.JSON)
                .body(
                        Map.of(
                                "albumId",
                                createPublishedAlbum(),
                                "expectedRevision",
                                before.get("revision")))
                .put(path).then().statusCode(409);
        assertThat(articleState(id)).isEqualTo(before);
        authorized().queryParam("expectedRevision", before.get("revision"))
                .delete(path).then().statusCode(409);
        assertThat(articleState(id)).isEqualTo(before);
        authorized().post("/api/v1/articles/" + id + "/publish").then().statusCode(409);
    }

    @Test
    @DisplayName("個別追加は重複せず、未公開の作品・世代なし・古い世代では紹介順を変更しない")
    void guardsAppends() throws SQLException {
        final var a = createPublishedAlbum();
        final var b = createPublishedAlbum();
        final var id = createPublishedArticle(a);
        final var initial = articleState(id);
        appendReference(id, b);
        appendReference(id, a);
        assertThat(referenceState(id)).isEqualTo(a + "," + b);
        final var draft = createPublishedAlbum();
        assertThat(execute("unpublish", draft)).isEqualTo(200);
        final var before = articleState(id);
        authorized().queryParam("expectedRevision", before.get("revision"))
                .put(referencePath(id, draft)).then().statusCode(409);
        authorized().queryParam("expectedRevision", initial.get("revision"))
                .put(referencePath(id, createPublishedAlbum())).then().statusCode(409);
        authorized().put(referencePath(id, a)).then().statusCode(400);
        authorized().delete(referencePath(id, b)).then().statusCode(400);
        assertThat(articleState(id)).isEqualTo(before);
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    @DisplayName("個別の追加・解除と同一世代の本文編集は片方だけを保存する")
    void editsReferenceConcurrently(boolean adding) throws Exception {
        final var a = createPublishedAlbum();
        final var b = createPublishedAlbum();
        final var id = createPublishedArticle(a);
        appendReference(id, b);
        final var c = createPublishedAlbum();
        final var before = articleState(id);
        final var revision = before.get("revision");
        final var edit = CompletableFuture.supplyAsync(
                () -> editArticle(
                        id,
                        revision,
                        "ALBUM",
                        "edited"));
        final var change = changeReference(
                id,
                revision,
                adding,
                a,
                c);
        assertThat(List.of(change, edit.get(20, TimeUnit.SECONDS))).containsExactlyInAnyOrder(200, 409);
        final var after = articleState(id);
        assertThat(after.get("revision")).isNotEqualTo(revision);
        assertThat(after.get("title")).isEqualTo(
                change == 200
                        ? before.get("title")
                        : "edited");
        final var changed = adding
                ? List.of(
                        a,
                        b,
                        c)
                : List.of(b);
        final var expected = change == 200
                ? changed
                : List.of(a, b);
        assertThat(referenceState(id)).isEqualTo(String.join(",", expected));
    }

    private static int changeReference(
            String id,
            Object revision,
            boolean adding,
            String first,
            String last) {
        final var command = authorized().queryParam("expectedRevision", revision);
        return adding
                ? command.put(referencePath(id, last)).statusCode()
                : command.delete(referencePath(id, first)).statusCode();
    }

    private static int editArticle(
            String id,
            Object revision,
            String type,
            String title) {
        return authorized().contentType(ContentType.JSON)
                .body(
                        """
                                {"expectedRevision":%s,"articleType":"%s","title":"%s",
                                "body":"fixture","bodyFormat":"MARKDOWN"}
                                """.formatted(
                                revision,
                                type,
                                title))
                .put("/api/v1/articles/" + id).statusCode();
    }

    private static void assertPublicReferences(String articleId, List<String> expected) {
        given().get("/api/v1/articles/" + articleId).then().statusCode(200)
                .body("albumIds", equalTo(expected))
                .body("albumId", nullValue())
                .body("$", not(hasKey("albumReferences")));
        final var item = "items.find { it.articleId == '" + articleId + "' }";
        given().get("/api/v1/articles").then().statusCode(200)
                .body(item + ".albumIds", equalTo(expected))
                .body(item + ".albumId", nullValue())
                .body(item, not(hasKey("albumReferences")));
    }

    private static void unpublishArticle(String id) {
        authorized().post("/api/v1/articles/" + id + "/unpublish").then().statusCode(200);
    }

    private static CompletableFuture<Integer> publishAsync(String id) {
        return CompletableFuture
                .supplyAsync(() -> authorized().post("/api/v1/articles/" + id + "/publish").statusCode());
    }

    private static void appendReference(String articleId, String albumId) {
        authorized().queryParam("expectedRevision", articleState(articleId).get("revision"))
                .put(referencePath(articleId, albumId)).then().statusCode(200)
                .body("albumId", equalTo(albumId))
                .body("revision", equalTo(articleState(articleId).get("revision")));
    }

    private static String referencePath(String articleId, String albumId) {
        return "/api/v1/articles/" + articleId + "/albums/" + albumId;
    }

    private static String referenceState(String articleId) throws SQLException {
        try (var connection = connection(); var statement = connection.prepareStatement("""
                SELECT string_agg(coalesce(album_id, 'lost:' || former_album_id), ',' ORDER BY position)
                FROM article_album_reference JOIN article USING (article_id) WHERE domain_id = ?
                """)) {
            statement.setString(1, articleId);
            try (var result = statement.executeQuery()) {
                assertThat(result.next()).isTrue();
                return result.getString(1);
            }
        }
    }

    private static int execute(String operation, String albumId) {
        return operation.equals("delete")
                ? authorized().delete("/api/v1/albums/" + albumId).statusCode()
                : authorized().post("/api/v1/albums/" + albumId + "/unpublish").statusCode();
    }

    private static Map<String, Object> albumState(String albumId) {
        return authorized().get("/api/v1/admin/albums/" + albumId).then().statusCode(200).extract().jsonPath()
                .getMap("$");
    }

    private static Map<String, Object> articleState(String articleId) {
        return authorized().get("/api/v1/admin/articles/" + articleId).then().statusCode(200).extract().jsonPath()
                .getMap("$");
    }

    private static String generation() {
        return given().get("/api/v1/public-data-generation").then().statusCode(200).extract().path("generation");
    }

    private static String createPublishedAlbum() {
        final String id = authorized().contentType(ContentType.JSON).body("""
                {"title":"Rollback fixture","releaseDate":"2026-01-01","artistDisplayName":"Fixture"}
                """).post("/api/v1/albums").then().statusCode(201).extract().path("albumId");
        authorized().post("/api/v1/albums/" + id + "/publish").then().statusCode(200);
        return id;
    }

    private static String createPublishedArticle(String albumId) {
        final String id = authorized().contentType(ContentType.JSON).body("""
                {"articleType":"ALBUM","title":"Rollback fixture","body":"fixture","bodyFormat":"MARKDOWN"}
                """).post("/api/v1/articles").then().statusCode(201).extract().path("articleId");
        authorized().contentType(ContentType.JSON)
                .body("{\"albumId\":\"%s\",\"expectedRevision\":0}".formatted(albumId))
                .put("/api/v1/articles/" + id + "/album").then().statusCode(200);
        authorized().post("/api/v1/articles/" + id + "/publish").then().statusCode(200);
        return id;
    }

    private static String createDistribution(String albumId) throws SQLException {
        return createDistribution(
                albumId,
                UUID.randomUUID().toString(),
                "CONFIRMED");
    }

    private static String createDistribution(
            String albumId,
            String occasionId,
            String status) throws SQLException {
        final var lineId = UUID.randomUUID().toString();
        try (var connection = connection(); var statement = connection.prepareStatement("""
                WITH occasion AS (
                    INSERT INTO distribution_occasion (domain_id,name,channel,distributor,region,status)
                    VALUES (?,'Synthetic occasion','Online','','',?)
                    RETURNING distribution_occasion_id
                )
                INSERT INTO distribution_line
                    (domain_id,distribution_occasion_id,album_id,active_album_id,line_position,
                     price_amount,price_currency,acquisition_method)
                SELECT ?,distribution_occasion_id,?,?,0,500,'JPY','Synthetic pickup' FROM occasion
                """)) {
            statement.setString(1, occasionId);
            statement.setString(2, status);
            statement.setString(3, lineId);
            statement.setString(4, albumId);
            statement.setString(5, albumId);
            statement.executeUpdate();
        }
        return lineId;
    }

    private static DistributionState distributionState(String lineId) throws SQLException {
        try (var connection = connection(); var statement = connection.prepareStatement("""
                SELECT l.album_id,l.active_album_id,l.album_reference_lost_at IS NOT NULL AS lost,
                    l.price_amount,l.acquisition_method,o.status,o.version
                FROM distribution_line l JOIN distribution_occasion o USING (distribution_occasion_id)
                WHERE l.domain_id=?
                """)) {
            statement.setString(1, lineId);
            try (var result = statement.executeQuery()) {
                assertThat(result.next()).isTrue();
                return new DistributionState(
                        result.getString("album_id"),
                        result.getString("active_album_id"),
                        result.getBoolean("lost"),
                        result.getInt("price_amount"),
                        result.getString("acquisition_method"),
                        result.getString("status"),
                        result.getInt("version"));
            }
        }
    }

    private record DistributionState(
            String albumId,
            String activeAlbumId,
            boolean lost,
            int price,
            String method,
            String status,
            int revision) {
    }

    private static Connection connection() throws SQLException {
        final var config = ConfigProvider.getConfig();
        return DriverManager.getConnection(
                config.getValue("quarkus.datasource.jdbc.url", String.class),
                config.getValue("quarkus.datasource.username", String.class),
                config.getValue("quarkus.datasource.password", String.class));
    }
}
