package com.abservice.infrastructure.persistence.datasource;

import com.abservice.infrastructure.persistence.entity.DistributionOccasionTableRecord;
import io.quarkus.hibernate.reactive.panache.PanacheRepositoryBase;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;
import java.time.Instant;
import java.util.List;
import org.hibernate.reactive.mutiny.Mutiny;

/** 頒布機会の読取りと、親行の世代を条件にした更新権の取得。 */
@ApplicationScoped
public class DistributionOccasionDataSource implements PanacheRepositoryBase<DistributionOccasionTableRecord, Long> {
    private final Mutiny.SessionFactory sessionFactory;

    public DistributionOccasionDataSource(Mutiny.SessionFactory sessionFactory) {
        this.sessionFactory = sessionFactory;
    }

    /** Pages summaries without paginating a collection fetch join. */
    public Uni<List<DistributionSummaryProjection>> summaries(int page, int size) {
        return sessionFactory.withSession(
                session -> session.createQuery(
                        "SELECT new com.abservice.infrastructure.persistence.datasource.DistributionSummaryProjection("
                                + "o.domainId, o.version, o.name, o.channel, o.distributor, o.region, "
                                + "o.startsOn, o.endsOn, o.status, size(o.lines)) "
                                + "FROM DistributionOccasionTableRecord o ORDER BY o.domainId DESC",
                        DistributionSummaryProjection.class)
                        .setFirstResult(Math.multiplyExact(page, size)).setMaxResults(size).getResultList());
    }

    public Uni<DistributionOccasionTableRecord> findByDomainId(String id) {
        return sessionFactory.withSession(
                session -> session.createQuery(
                        "SELECT DISTINCT o FROM DistributionOccasionTableRecord o "
                                + "LEFT JOIN FETCH o.lines WHERE o.domainId = :id",
                        DistributionOccasionTableRecord.class)
                        .setParameter("id", id)
                        .getSingleResultOrNull());
    }

    public Uni<List<DistributionOccasionTableRecord>> findReferencingAlbum(String albumId) {
        return sessionFactory.withSession(
                session -> session.createQuery(
                        "SELECT DISTINCT o FROM DistributionOccasionTableRecord o LEFT JOIN FETCH o.lines "
                                + "WHERE o.distributionOccasionId IN (SELECT l.occasion.distributionOccasionId "
                                + "FROM DistributionLineTableRecord l "
                                + "WHERE l.activeAlbumId = :albumId) ORDER BY o.domainId",
                        DistributionOccasionTableRecord.class)
                        .setParameter("albumId", albumId).getResultList());
    }

    /**
     * 子行だけの訂正でも親の世代を更新する。同じトランザクション内で後続の明細保存を行う。
     *
     * @param id
     *            機会ID
     * @param expectedVersion
     *            編集開始時の世代
     * @return 条件に一致して更新した親行数
     */
    public Uni<Integer> claim(String id, int expectedVersion) {
        return sessionFactory.withSession(
                session -> session.createMutationQuery(
                        "UPDATE DistributionOccasionTableRecord SET version = version + 1, updatedAt = :now "
                                + "WHERE domainId = :id AND version = :expected")
                        .setParameter("now", Instant.now())
                        .setParameter("id", id)
                        .setParameter("expected", expectedVersion)
                        .executeUpdate());
    }

    /**
     * 世代更新前に同じセッションで読んだ親行にもDBの世代を反映する。
     *
     * @param record
     *            更新権を取得済みの親行
     * @return DBの世代を持つ親行
     */
    public Uni<DistributionOccasionTableRecord> refreshClaimed(DistributionOccasionTableRecord record) {
        return sessionFactory.withSession(
                session -> session.refresh(record)
                        .replaceWith(record));
    }
}
