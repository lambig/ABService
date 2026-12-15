package com.abservice.infrastructure.persistence.datasource;
import java.util.List;
import io.smallrye.mutiny.Uni;
import io.vertx.core.json.Json;
import jakarta.enterprise.context.ApplicationScoped;
import lombok.AllArgsConstructor;
import org.hibernate.reactive.mutiny.Mutiny;
import org.jspecify.annotations.Nullable;

/** 編集開始時の世代と原作候補を一度に読む。 */
@ApplicationScoped
@AllArgsConstructor
public class AlbumProfileDataSource {
    private final Mutiny.SessionFactory sessions;
    private static final String SELECT = """
            SELECT cast(jsonb_build_object('revision',a.version,
                'title',a.title,'caption',a.caption,
                'classifications',coalesce((
                         SELECT jsonb_agg(jsonb_build_object('kind',c.kind,'source',s.name) ORDER BY c.position)
                         FROM album_classification c LEFT JOIN arrangement_source s ON s.source_id=c.source_id
                         WHERE c.album_id=a.album_id),cast('[]' as jsonb)),
                'sources',coalesce((
                         SELECT jsonb_agg(name ORDER BY name) FROM arrangement_source),cast('[]' as jsonb))) as text)
            FROM album a WHERE a.domain_id=:id
            """;
    public record Snapshot(int revision, String title, String caption, List<Entry> classifications,
            List<String> sources) {
    }
    public record Entry(String kind, @Nullable String source) {
    }
    /** @return アルバムの分類。存在しない場合はnull */
    public Uni<Snapshot> find(String id) {
        return sessions.withSession(
                session -> session.createNativeQuery(SELECT, String.class)
                        .setParameter("id", id).getSingleResultOrNull()
                        .onItem().ifNotNull().transform(raw -> Json.decodeValue(raw, Snapshot.class)));
    }
}
