package com.abservice.infrastructure.persistence.repository;
import com.abservice.domain.model.aggregate.album.Album;
import com.abservice.domain.model.vo.album.AlbumProfile;
import com.abservice.domain.repository.album.AlbumProfileRepository;
import io.smallrye.mutiny.Uni;
import io.vertx.core.json.Json;
import jakarta.enterprise.context.ApplicationScoped;
import lombok.AllArgsConstructor;
import java.time.Instant;
import org.hibernate.reactive.mutiny.Mutiny;

/** 同一名の登録を直列化し、他のアルバムで使われている原作を消さずに順序を置換する。 */
@ApplicationScoped
@AllArgsConstructor
public class AlbumProfileRepositoryImpl implements AlbumProfileRepository {
    private final Mutiny.SessionFactory sessions;
    private static final String REGISTER = """
            INSERT INTO arrangement_source(name,created_at,updated_at)
            SELECT value->>'source' AS name, :now, :now
            FROM jsonb_array_elements(cast(cast(:entries as text) as jsonb))
            WHERE value->>'kind'='ARRANGEMENT'
            ORDER BY name
            ON CONFLICT (name) DO NOTHING
            """;
    private static final String SAVE = """
            INSERT INTO album_classification(album_id,position,kind,source_id,created_at,updated_at)
            SELECT a.album_id, entry.ordinality - 1, entry.value->>'kind', s.source_id, :now, :now
            FROM album a CROSS JOIN
              jsonb_array_elements(cast(cast(:entries as text) as jsonb)) WITH ORDINALITY entry
            LEFT JOIN arrangement_source s ON s.name=entry.value->>'source'
            WHERE a.domain_id=:id
            """;
    private static final String CLEAR = """
            DELETE FROM album_classification
            WHERE album_id=(SELECT album_id FROM album WHERE domain_id=:id)
            """;
    private static final String CAPTION = """
            UPDATE album SET caption=:caption,version=version+1,updated_at=:now
            WHERE domain_id=:id AND version=:revision
            """;

    @Override
    public Uni<Integer> replace(
            Album.Id id,
            int revision,
            AlbumProfile profile) {
        final String entries = Json.encode(profile.classifications());
        return sessions.withSession(
                session -> session.createNativeQuery(CAPTION)
                        .setParameter("now", Instant.now())
                        .setParameter("id", id.value())
                        .setParameter("revision", revision)
                        .setParameter("caption", profile.caption())
                        .executeUpdate()
                        .flatMap(
                                count -> register(
                                        session,
                                        entries,
                                        count))
                        .chain(
                                () -> session.createNativeQuery(CLEAR)
                                        .setParameter("id", id.value())
                                        .executeUpdate())
                        .chain(
                                () -> session.createNativeQuery(SAVE)
                                        .setParameter("now", Instant.now())
                                        .setParameter("id", id.value())
                                        .setParameter("entries", entries)
                                        .executeUpdate())
                        .replaceWith(revision + 1));
    }
    private static Uni<Integer> register(
            Mutiny.Session session,
            String entries,
            int count) {
        return count == 1
                ? session.createNativeQuery(REGISTER)
                        .setParameter("now", Instant.now())
                        .setParameter("entries", entries)
                        .executeUpdate()
                : Uni.createFrom().failure(new IllegalStateException("Lost album lock"));
    }
}
