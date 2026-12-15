package com.abservice.infrastructure.persistence.datasource;

import io.smallrye.mutiny.Uni;
import io.vertx.core.json.Json;
import jakarta.enterprise.context.ApplicationScoped;
import java.util.List;
import lombok.AllArgsConstructor;
import org.hibernate.reactive.mutiny.Mutiny;
import org.jspecify.annotations.Nullable;

/**
 * 印刷候補のすべての行を一つのSQL文のスナップショットから取得する。 記事の候補は作品の直接参照だけで絞り、機会への言及からは推定しない。
 */
@ApplicationScoped
@AllArgsConstructor
public class MenuDataSource {
    private final Mutiny.SessionFactory sessions;

    private static final String MENU = """
            SELECT cast(jsonb_build_object(
                'id', d.domain_id, 'revision', d.version, 'status', d.status, 'name', d.name,
                'distributor', d.distributor, 'eventId', e.domain_id,
                'eventRevision', e.version, 'eventName', e.name,
                'days', coalesce((
                    SELECT jsonb_agg(jsonb_build_object(
                        'id', day.domain_id, 'occursOn', day.occurs_on, 'spaceNumber', day.space_number
                    ) ORDER BY day.day_position)
                    FROM event_day day
                    WHERE day.event_occurrence_id = e.event_occurrence_id
                      AND day.participation_status = 'CONFIRMED'
                      AND trim(day.space_number) <> ''
                      AND (d.starts_on IS NULL OR day.occurs_on >= d.starts_on)
                      AND (d.ends_on IS NULL OR day.occurs_on <= d.ends_on)
                ), cast('[]' as jsonb)),
                'lines', coalesce((
                    SELECT jsonb_agg(jsonb_build_object(
                        'id', l.domain_id, 'albumId', a.domain_id,
                        'title', a.title, 'albumRevision', a.version,
                        'caption',a.caption,
                        'classifications',coalesce((
                      SELECT jsonb_agg(jsonb_build_object('kind',c.kind,'source',s.name) ORDER BY c.position)
                      FROM album_classification c LEFT JOIN arrangement_source s ON s.source_id=c.source_id
                      WHERE c.album_id=a.album_id),cast('[]' as jsonb)),
                        'coverImageKey', asset.asset_key, 'coverSha256', asset.sha256,
                        'amount', l.price_amount, 'currencyCode', l.price_currency,
                        'acquisitionMethod', l.acquisition_method,
                        'intros', coalesce((
                            SELECT jsonb_agg(jsonb_build_object(
                                'articleId', t.domain_id, 'revision', t.version,
                                'title', t.title, 'introShort', t.intro_short
                            ) ORDER BY t.domain_id)
                            FROM article_album_reference r
                            JOIN article t ON t.article_id = r.article_id
                            WHERE r.album_id = a.domain_id AND t.is_public
                              AND trim(t.intro_short) <> ''
                        ), cast('[]' as jsonb))
                    ) ORDER BY l.line_position)
                    FROM distribution_line l
                    JOIN album a ON a.domain_id = l.active_album_id AND a.published_at IS NOT NULL
                    LEFT JOIN published_asset asset ON asset.asset_key = a.cover_image_key
                    WHERE l.distribution_occasion_id = d.distribution_occasion_id
                ), cast('[]' as jsonb))
            ) as text)
            FROM distribution_occasion d
            LEFT JOIN event_occurrence e ON e.domain_id = d.event_domain_id
            WHERE d.domain_id = :id
            """;

    /**
     * @param id
     *            頒布機会ID
     * @return 現在の候補。機会が存在しなければnull
     */
    public Uni<Snapshot> find(String id) {
        return sessions.withSession(
                session -> session.createNativeQuery(MENU, String.class)
                        .setParameter("id", id)
                        .getSingleResultOrNull()
                        .onItem().ifNotNull()
                        .transform(value -> Json.decodeValue(value, Snapshot.class)));
    }

    public record Snapshot(String id, int revision, String status, String name, String distributor,
            @Nullable String eventId, @Nullable Integer eventRevision, @Nullable String eventName,
            List<Day> days, List<Line> lines) {
    }
    public record Day(String id, @Nullable String occursOn, String spaceNumber) {
    }
    public record Line(String id, String albumId, String title, int albumRevision, String caption,
            List<Entry> classifications,
            @Nullable String coverImageKey, @Nullable String coverSha256,
            @Nullable Integer amount, @Nullable String currencyCode,
            @Nullable String acquisitionMethod, List<Intro> intros) {
    }
    public record Entry(String kind, @Nullable String source) {
    }
    public record Intro(String articleId, int revision, String title, String introShort) {
    }
}
