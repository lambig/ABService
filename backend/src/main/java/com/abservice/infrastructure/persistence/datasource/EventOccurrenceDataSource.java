package com.abservice.infrastructure.persistence.datasource;

import com.abservice.infrastructure.persistence.entity.EventOccurrenceTableRecord;
import io.quarkus.hibernate.reactive.panache.PanacheRepositoryBase;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;
import java.time.Instant;
import java.util.List;
import org.hibernate.reactive.mutiny.Mutiny;

/** 開催回全体の読取りと世代付き更新権の取得。 */
@ApplicationScoped
public class EventOccurrenceDataSource implements PanacheRepositoryBase<EventOccurrenceTableRecord, Long> {
    private final Mutiny.SessionFactory sessionFactory;
    public EventOccurrenceDataSource(Mutiny.SessionFactory sessionFactory) {
        this.sessionFactory = sessionFactory;
    }
    public Uni<List<EventSummaryProjection>> summaries(int page, int size) {
        return sessionFactory.withSession(
                session -> session.createQuery(
                        "SELECT new com.abservice.infrastructure.persistence.datasource.EventSummaryProjection("
                                + "o.domainId, o.version, o.name, size(o.days)) "
                                + "FROM EventOccurrenceTableRecord o ORDER BY o.domainId DESC",
                        EventSummaryProjection.class)
                        .setFirstResult(Math.multiplyExact(page, size)).setMaxResults(size).getResultList());
    }
    public Uni<EventOccurrenceTableRecord> findByDomainId(String id) {
        return sessionFactory.withSession(
                session -> session.createQuery(
                        "SELECT DISTINCT o FROM EventOccurrenceTableRecord o "
                                + "LEFT JOIN FETCH o.days WHERE o.domainId = :id",
                        EventOccurrenceTableRecord.class)
                        .setParameter("id", id)
                        .getSingleResultOrNull());
    }
    /** 子行だけの訂正でも親の世代を進め、後続保存と同じトランザクションで確定する。 */
    public Uni<Integer> claim(String id, int expectedVersion) {
        return sessionFactory.withSession(
                session -> session.createMutationQuery(
                        "UPDATE EventOccurrenceTableRecord SET version = version + 1, updatedAt = :now "
                                + "WHERE domainId = :id AND version = :expected")
                        .setParameter("now", Instant.now())
                        .setParameter("id", id)
                        .setParameter("expected", expectedVersion)
                        .executeUpdate());
    }
    /** 同じセッションで先に読んだ行にも更新権取得後の世代を反映する。 */
    public Uni<EventOccurrenceTableRecord> refreshClaimed(EventOccurrenceTableRecord record) {
        return sessionFactory.withSession(
                session -> session.refresh(record)
                        .replaceWith(record));
    }
    /** 呼出元が失敗を結果へ変換しても、先行した更新権取得を確定させない。 */
    public Uni<Void> markForRollback() {
        return sessionFactory.withSession(session -> {
            session.currentTransaction().markForRollback();
            return Uni.createFrom().voidItem();
        });
    }

    /** 掲載希望があり日付の決まった参加日を取得。終了判定前に同じ開催回の過去日を落とさない。 */
    public Uni<List<UpcomingDayProjection>> upcomingDays() {
        return sessionFactory.withSession(session -> session.createQuery("""
                SELECT new com.abservice.infrastructure.persistence.datasource.UpcomingDayProjection(
                   o.domainId, o.name, o.country, o.region, o.locality, o.timeZone,
                   d.occursOn, d.participationStatus, d.spaceNumber)
                FROM EventDayTableRecord d JOIN d.occurrence o
                WHERE d.listingRequested = true AND d.occursOn IS NOT NULL
                  AND d.participationStatus IN ('APPLIED','SELECTED','CONFIRMED')
                  AND o.country IS NOT NULL AND o.region IS NOT NULL AND o.locality IS NOT NULL
                  AND o.timeZone IS NOT NULL
                ORDER BY d.occursOn, o.domainId, d.position
                """, UpcomingDayProjection.class).getResultList());
    }
}
