package com.abservice.infrastructure.persistence.datasource;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import jakarta.persistence.LockModeType;

import org.apache.commons.lang3.StringUtils;

import com.abservice.application.query.SortSpec;
import com.abservice.application.query.Audience;
import org.jspecify.annotations.Nullable;
import com.abservice.infrastructure.persistence.entity.TuneTableRecord;
import io.quarkus.hibernate.reactive.panache.PanacheQuery;
import io.quarkus.hibernate.reactive.panache.PanacheRepositoryBase;
import io.quarkus.panache.common.Page;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;
import org.hibernate.reactive.mutiny.Mutiny;

import java.util.Collection;
import java.util.List;

/**
 * Tune DataSource (DAO)
 *
 * <p>
 * Panacheを使用したチューンデータアクセス層。
 * </p>
 */
@ApplicationScoped
public class TuneDataSource implements PanacheRepositoryBase<TuneTableRecord, Long> {

    private final Mutiny.SessionFactory sessionFactory;

    public String unnamedLabel() {
        return unnamedLabel;
    }

    private final String unnamedLabel;

    public TuneDataSource(Mutiny.SessionFactory sessionFactory,
            @ConfigProperty(name = "abservice.tune.unnamed-label") String unnamedLabel) {
        this.unnamedLabel = unnamedLabel;
        this.sessionFactory = sessionFactory;
    }

    /**
     * ドメインIDでチューンを検索
     *
     * @param domainId
     *            チューンのドメインID
     * @return 該当するチューン（存在しない場合はnull）
     */
    public Uni<TuneTableRecord> findByDomainId(String domainId) {
        return find("domainId", domainId).firstResult();
    }

    /**
     * 複数のドメインIDでチューンを一括検索
     *
     * @param domainIds
     *            チューンのドメインID群
     * @return 該当するチューンのリスト
     */
    public Uni<List<TuneTableRecord>> findByIds(Collection<String> domainIds) {
        return list("domainId in ?1", domainIds);
    }

    /** 作品に含む参照を一定の順序で取得する。空の一覧は呼出元で除く。 */
    public Uni<List<TuneTableRecord>> claimReferences(List<String> ids) {
        return sessionFactory.withSession(
                session -> session.createQuery(
                        "FROM TuneTableRecord t WHERE t.domainId IN (:ids) ORDER BY t.domainId",
                        TuneTableRecord.class).setParameter("ids", ids)
                        .setLockMode(LockModeType.PESSIMISTIC_READ).getResultList());
    }

    /** 公開状態を問わず同じ曲の再登場も個別に返す。 */
    public Uni<List<TuneUsageRow>> usages(String id) {
        return sessionFactory.withSession(
                session -> session.createQuery(
                        "SELECT new com.abservice.infrastructure.persistence.datasource.TuneUsageRow("
                                + "a.domainId, a.title, a.publishedAt, t.trackNo, tt.id.seq, tt.synonymId) "
                                + "FROM TrackTuneTableRecord tt JOIN tt.track t JOIN t.album a "
                                + "WHERE tt.tuneId = :id ORDER BY a.domainId, t.trackNo, tt.id.seq",
                        TuneUsageRow.class).setParameter("id", id).getResultList());
    }

    public Uni<TuneTableRecord> claimEdit(String id) {
        return sessionFactory.withSession(
                session -> session.createQuery(
                        "FROM TuneTableRecord t WHERE t.domainId = :id",
                        TuneTableRecord.class)
                        .setParameter("id", id).setLockMode(LockModeType.PESSIMISTIC_WRITE).getSingleResultOrNull());
    }

    /** ロックを獲得した後の文で、直前に確定した作品の参照も調べる。 */
    public Uni<Long> countSynonymUses(String id, List<String> removed) {
        return sessionFactory.withSession(
                session -> session.createQuery(
                        "SELECT count(tt) FROM TrackTuneTableRecord tt WHERE tt.tuneId = :id "
                                + "AND tt.synonymId IN (:removed)",
                        Long.class).setParameter("id", id).setParameter("removed", removed).getSingleResult());
    }

    /**
     * タイトルでチューンを検索
     *
     * @param title
     *            チューンタイトル
     * @return 該当するチューンのリスト
     */
    public Uni<List<TuneTableRecord>> findByTitle(String title) {
        return list("title", title);
    }

    /**
     * チューン種別でチューンを検索
     *
     * @param tuneKind
     *            チューン種別
     * @return 該当するチューンのリスト
     */
    public Uni<List<TuneTableRecord>> findByTuneKind(String tuneKind) {
        return list("tuneKind", tuneKind);
    }

    /**
     * チューンタイプでチューンを検索
     *
     * @param tuneType
     *            チューンタイプ
     * @return 該当するチューンのリスト
     */
    public Uni<List<TuneTableRecord>> findByTuneType(String tuneType) {
        return list("tuneType", tuneType);
    }

    /**
     * デフォルトキーでチューンを検索
     *
     * @param defaultKey
     *            デフォルトキー
     * @return 該当するチューンのリスト
     */
    public Uni<List<TuneTableRecord>> findByDefaultKey(String defaultKey) {
        return list("defaultKey", defaultKey);
    }

    /**
     * ページ指定でチューンを検索（一覧表示用）
     *
     * <p>
     * 件数・総ページ数は返された {@link PanacheQuery} 自身の {@code count()}/{@code pageCount()}
     * から取得する。
     * </p>
     *
     * @param page
     *            ページ番号（0始まり）
     * @param size
     *            1ページの件数
     * @param sort
     *            解決済みの並び順
     * @return ページングクエリ
     */
    public PanacheQuery<TuneTableRecord> pagedQuery(
            int page,
            int size,
            SortSpec sort) {
        return pagedQuery(
                page,
                size,
                sort,
                null,
                Audience.ADMIN);
    }

    /** 件数と一覧に同じ公開条件を適用し、記号を含むタイトルも文字通り検索する。 */
    public PanacheQuery<TuneTableRecord> pagedQuery(int page, int size, SortSpec sort,
            @Nullable String title, Audience audience) {
        return find(
                "(published = true or ?1 = true) and locate(lower(?2), lower(coalesce(title, ?3))) > 0",
                SortOrders.of(sort),
                audience == Audience.ADMIN,
                StringUtils.stripToEmpty(title),
                unnamedLabel)
                .page(Page.of(page, size));
    }

    /**
     * チューンIDで削除
     *
     * <p>
     * チューン集約は子を持たないため、実体を読まずにDELETE文を発行してよい。子を持つ集約
     * （{@link AlbumDataSource#deleteByAlbumId}・{@link ArticleDataSource#deleteByArticleId}）は
     * 実体を読んでから消す。この集約に子が生えたら、そちらへ揃える。
     * </p>
     *
     * @param id
     *            チューンID
     * @return 削除された場合true
     */
    public Uni<Boolean> deleteByTuneId(String domainId) {
        return delete("domainId", domainId).onItem().transform(count -> count > 0);
    }

    /**
     * 複数のドメインIDでチューンを一括削除
     *
     * @param domainIds
     *            チューンのドメインID群
     * @return 完了シグナル
     */
    public Uni<Void> deleteByTuneIds(Collection<String> domainIds) {
        return delete("domainId in ?1", domainIds).replaceWithVoid();
    }

    /**
     * チューンIDでチューンが存在するか確認
     *
     * @param id
     *            チューンID
     * @return 存在する場合true
     */
    public Uni<Boolean> existsByTuneId(String domainId) {
        return count("domainId", domainId).onItem().transform(count -> count > 0);
    }
}
