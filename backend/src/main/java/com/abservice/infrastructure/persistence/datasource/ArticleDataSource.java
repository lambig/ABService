package com.abservice.infrastructure.persistence.datasource;

import com.abservice.application.query.ArticleFilters;
import com.abservice.application.query.SortSpec;
import com.abservice.infrastructure.persistence.entity.ArticleTableRecord;
import io.quarkus.hibernate.reactive.panache.PanacheQuery;
import io.quarkus.hibernate.reactive.panache.common.WithTransaction;
import io.quarkus.hibernate.reactive.panache.PanacheRepositoryBase;
import io.quarkus.panache.common.Page;
import io.smallrye.mutiny.Multi;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;
import org.hibernate.reactive.mutiny.Mutiny;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Supplier;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.jspecify.annotations.Nullable;

/**
 * Article DataSource (DAO)
 *
 * <p>
 * Panacheを使用した記事データアクセス層。
 * </p>
 */
@ApplicationScoped
public class ArticleDataSource implements PanacheRepositoryBase<ArticleTableRecord, Long> {

    private static final String EAGER_SELECT = "SELECT DISTINCT a FROM ArticleTableRecord a "
            + "LEFT JOIN FETCH a.articleTagLinks link "
            + "LEFT JOIN FETCH link.articleTag ";

    private static final String WHERE_DOMAIN_ID = "WHERE a.domainId = :domainId";

    private static final String WHERE_DOMAIN_ID_PUBLIC = WHERE_DOMAIN_ID + " AND a.isPublic = true";

    /** 一覧の絞り込み条件（Panache のクエリ断片。エンティティ別名を伴わない） */
    private static final String WHERE_PUBLIC = "isPublic = true";

    private static final String WHERE_ALBUM = "articleId IN (SELECT r.article.articleId "
            + "FROM ArticleAlbumReferenceTableRecord r WHERE r.albumId = :albumId)";

    private static final String WHERE_PUBLIC_FLAG = "isPublic = :publicFlag";

    private final Mutiny.SessionFactory sessionFactory;

    public ArticleDataSource(Mutiny.SessionFactory sessionFactory) {
        this.sessionFactory = sessionFactory;
    }

    /** 記事一覧と管理・公開の詳細で、記事本体や掲載日、タグ、お品書きを同じ時点で読む。 */
    @WithTransaction
    public <T> Uni<T> inPublicSnapshot(Supplier<Uni<T>> read) {
        return sessionFactory.withSession(
                session -> session
                        .createNativeQuery("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
                        .executeUpdate().chain(read::get));
    }

    /**
     * ドメインIDで記事を検索（タグを含む）
     *
     * <p>
     * {@code visibility}に{@link Visibility#PUBLIC_ONLY}を渡すと、公開フラグ=trueの記事のみを対象にする
     * （公開向けQuery {@code GetArticleService}専用。非公開記事は存在しないものとして{@code null}を返す）。
     * </p>
     *
     * @param domainId
     *            ドメインID
     * @param visibility
     *            検索対象の公開状態スコープ
     * @return 該当する記事（対象外・未存在の場合はnull）
     */
    public Uni<ArticleTableRecord> findByDomainId(
            String domainId,
            Visibility visibility) {
        return sessionFactory.withSession(
                session -> session
                        .createQuery(
                                EAGER_SELECT
                                        + (visibility == Visibility.PUBLIC_ONLY
                                                ? WHERE_DOMAIN_ID_PUBLIC
                                                : WHERE_DOMAIN_ID),
                                ArticleTableRecord.class)
                        .setParameter("domainId", domainId).getSingleResultOrNull()
                        .onItem().ifNotNull().call(
                                article -> visibility == Visibility.ALL
                                        ? session.fetch(article.getDistributionIds())
                                                .call(() -> session.fetch(article.getMenuAlbumIds()))
                                        : Uni.createFrom().voidItem()));
    }

    /**
     * 記事を全件取得（タグを含む）
     *
     * @return 記事のリスト
     */
    public Uni<List<ArticleTableRecord>> findAllEager() {
        return sessionFactory.withSession(
                session -> session.createQuery(EAGER_SELECT, ArticleTableRecord.class)
                        .getResultList()
                        .call(rows -> fetchDistributions(session, rows)));
    }

    /**
     * 複数のドメインIDで記事を一括検索（タグを含む）
     *
     * @param domainIds
     *            記事のドメインID群
     * @return 該当する記事のリスト
     */
    public Uni<List<ArticleTableRecord>> findByIds(Collection<String> domainIds) {
        return sessionFactory.withSession(
                session -> session
                        .createQuery(EAGER_SELECT + "WHERE a.domainId IN :domainIds", ArticleTableRecord.class)
                        .setParameter("domainIds", domainIds).getResultList()
                        .call(rows -> fetchDistributions(session, rows)));
    }

    /**
     * 記事タイプで記事を検索（タグを含む）
     *
     * @param articleType
     *            記事タイプ
     * @return 該当する記事のリスト
     */
    public Uni<List<ArticleTableRecord>> findByArticleType(String articleType) {
        return sessionFactory.withSession(
                session -> session
                        .createQuery(EAGER_SELECT + "WHERE a.articleType = :articleType", ArticleTableRecord.class)
                        .setParameter("articleType", articleType).getResultList()
                        .call(rows -> fetchDistributions(session, rows)));
    }

    /**
     * アルバムIDで記事を検索（タグを含む）
     *
     * <p>
     * 同一アルバムは複数の記事から参照されうる（記事の絞り込みと全参照の取得を分ける）。
     * </p>
     *
     * @param albumId
     *            アルバムID (domain_id)
     * @return 該当する記事のリスト
     */
    public Uni<List<ArticleTableRecord>> findByAlbumId(String albumId) {
        return sessionFactory.withSession(
                session -> session
                        .createQuery(
                                EAGER_SELECT + "WHERE a." + WHERE_ALBUM,
                                ArticleTableRecord.class)
                        .setParameter("albumId", albumId).getResultList()
                        .call(rows -> fetchDistributions(session, rows)));
    }

    /**
     * 公開フラグで記事を検索（タグを含む）
     *
     * @param publicFlag
     *            公開フラグ
     * @return 該当する記事のリスト
     */
    public Uni<List<ArticleTableRecord>> findByPublicFlag(boolean publicFlag) {
        return sessionFactory.withSession(
                session -> session
                        .createQuery(EAGER_SELECT + "WHERE a.isPublic = :publicFlag", ArticleTableRecord.class)
                        .setParameter("publicFlag", publicFlag).getResultList()
                        .call(rows -> fetchDistributions(session, rows)));
    }

    /**
     * 公開日の範囲で記事を検索（タグを含む）
     *
     * @param startDate
     *            開始日時
     * @param endDate
     *            終了日時
     * @return 該当する記事のリスト
     */
    public Uni<List<ArticleTableRecord>> findByPublishedAtBetween(Instant startDate, Instant endDate) {
        return sessionFactory.withSession(
                session -> session.createQuery(
                        EAGER_SELECT + "WHERE a.publishedAt >= :startDate AND a.publishedAt <= :endDate",
                        ArticleTableRecord.class).setParameter("startDate", startDate).setParameter("endDate", endDate)
                        .getResultList()
                        .call(rows -> fetchDistributions(session, rows)));
    }

    /**
     * タイトルで記事を検索（部分一致、タグを含む）
     *
     * @param titleKeyword
     *            タイトルキーワード
     * @return 該当する記事のリスト
     */
    public Uni<List<ArticleTableRecord>> findByTitleContaining(String titleKeyword) {
        return sessionFactory.withSession(
                session -> session
                        .createQuery(EAGER_SELECT + "WHERE a.title LIKE :keyword", ArticleTableRecord.class)
                        .setParameter("keyword", "%" + titleKeyword + "%").getResultList()
                        .call(rows -> fetchDistributions(session, rows)));
    }

    /**
     * ページ指定で記事を検索（一覧表示用・タグは含まない）
     *
     * <p>
     * 一覧表示の Read Modelはタグをページ確定後に一括取得するため、JOIN FETCHを伴わない単純なページングで問題ない （JOIN
     * FETCH併用時のページング崩れを回避できる）。件数・総ページ数は返された {@link PanacheQuery} 自身の
     * {@code count()}/{@code pageCount()} から取得する。{@code visibility}に
     * {@link Visibility#PUBLIC_ONLY}を渡すと、公開向けQuery（{@code ListArticlesService}）専用として
     * {@code isPublic = true}の記事のみを対象にする。
     * </p>
     *
     * @param page
     *            ページ番号（0始まり）
     * @param size
     *            1ページの件数
     * @param visibility
     *            検索対象の公開状態スコープ
     * @param sort
     *            解決済みの並び順
     * @param albumId
     *            参照先アルバムでの絞り込み（nullable。未指定なら絞り込まない）
     * @param publicFlag
     *            公開状態での絞り込み（nullable。未指定なら絞り込まない）
     * @return ページングクエリ
     */
    public PanacheQuery<ArticleTableRecord> pagedQuery(
            int page, int size, Visibility visibility, SortSpec sort, @Nullable String albumId,
            @Nullable Boolean publicFlag) {
        return pagedQuery(
                page,
                size,
                visibility,
                sort,
                albumId,
                publicFlag,
                ArticleFilters.of(null, List.of()));
    }

    /** 公開月とタグを含めてからページを切り出す。 */
    public PanacheQuery<ArticleTableRecord> pagedQuery(
            int page,
            int size,
            Visibility visibility,
            SortSpec sort,
            @Nullable String albumId,
            @Nullable Boolean publicFlag, ArticleFilters filters) {
        return conditionsOf(
                visibility,
                albumId,
                publicFlag,
                filters).stream()
                .reduce((left, right) -> left + " AND " + right)
                .map(
                        where -> find(
                                where,
                                SortOrders.of(sort),
                                parametersOf(
                                        albumId,
                                        publicFlag,
                                        filters)))
                .orElseGet(() -> findAll(SortOrders.of(sort)))
                .page(Page.of(page, size));
    }

    private static List<String> conditionsOf(
            Visibility visibility,
            @Nullable String albumId,
            @Nullable Boolean publicFlag, ArticleFilters filters) {
        return Stream.of(
                conditionIf(visibility == Visibility.PUBLIC_ONLY, WHERE_PUBLIC),
                conditionIf(albumId != null, WHERE_ALBUM),
                conditionIf(publicFlag != null, WHERE_PUBLIC_FLAG),
                conditionIf(filters.start() != null, "publishedAt >= :monthStart AND publishedAt < :monthEnd"),
                conditionIf(
                        filters.tags().size() > 0,
                        "articleId IN (SELECT l.article.articleId FROM ArticleTagLinkTableRecord l "
                                + "WHERE l.articleTag.domainId IN :tags GROUP BY l.article.articleId "
                                + "HAVING COUNT(DISTINCT l.articleTag.domainId) = :tagCount)"))
                .flatMap(Optional::stream)
                .toList();
    }

    private static Optional<String> conditionIf(boolean applies, String condition) {
        return applies
                ? Optional.of(condition)
                : Optional.empty();
    }

    private static Map<String, Object> parametersOf(@Nullable String albumId, @Nullable Boolean publicFlag,
            ArticleFilters filters) {
        return Stream.of(
                parameterIf("albumId", albumId),
                parameterIf("publicFlag", publicFlag),
                parameterIf("monthStart", filters.start()),
                parameterIf("monthEnd", filters.end()),
                parameterIf(
                        "tags",
                        filters.tags().isEmpty()
                                ? null
                                : filters.tags()),
                parameterIf(
                        "tagCount",
                        filters.tags().isEmpty()
                                ? null
                                : (long) filters.tags().size()))
                .flatMap(Optional::stream)
                .collect(
                        Collectors.toMap(
                                Map.Entry::getKey,
                                Map.Entry::getValue));
    }

    private static Optional<Map.Entry<String, Object>> parameterIf(String name, @Nullable Object value) {
        return Optional.ofNullable(value)
                .map(present -> Map.entry(name, present));
    }

    /**
     * 記事IDで削除
     *
     * <p>
     * 実体を読んでから消す。集約の内側（タグの張り付き・アルバム参照）は、マッピングが表明する {@code cascade = ALL} /
     * {@code orphanRemoval}のとおりJPAが消す。ドメインIDを条件にしたDELETE文を
     * 直接発行すると、子を消すのは外部キーの{@code ON DELETE CASCADE}になり、集約の削除がDBの設定に依存する。
     * </p>
     *
     * <p>
     * {@link #findByDomainId}はタグと作品参照の両方を取得するため、カスケードが遅延初期化に触れることはない。
     * </p>
     *
     * @param domainId
     *            記事のドメインID
     * @return 削除された場合true
     */
    public Uni<Boolean> deleteByArticleId(String domainId) {
        return findByDomainId(domainId, Visibility.ALL)
                .onItem().ifNotNull().transformToUni(this::deleteAndConfirm)
                .onItem().ifNull().continueWith(false);
    }

    private Uni<Boolean> deleteAndConfirm(ArticleTableRecord article) {
        return delete(article)
                .replaceWith(true);
    }

    /**
     * 複数のドメインIDで記事を一括削除
     *
     * @param domainIds
     *            記事のドメインID群
     * @return 完了シグナル
     */
    public Uni<Void> deleteByArticleIds(Collection<String> domainIds) {
        return findByIds(domainIds)
                .flatMap(this::deleteEach);
    }

    /** 集約への復元時だけ、タグとの直積を避けて同じセッションで参照をまとめて初期化する。 */
    private static Uni<Void> fetchDistributions(Mutiny.Session session, List<ArticleTableRecord> rows) {
        return rows.isEmpty()
                ? Uni.createFrom().voidItem()
                : session.createQuery(
                        "SELECT a FROM ArticleTableRecord a LEFT JOIN FETCH a.distributionIds WHERE a IN :rows",
                        ArticleTableRecord.class)
                        .setParameter("rows", rows)
                        .getResultList()
                        .replaceWithVoid();
    }

    /*
     * PERFORMANCE: 同一Mutinyセッションへの並行アクセスは内部状態を破壊するため逐次実行する。
     */
    private Uni<Void> deleteEach(List<ArticleTableRecord> articles) {
        return Multi.createFrom().iterable(articles)
                .onItem().transformToUniAndConcatenate(this::deleteAndReturn)
                .collect().asList()
                .replaceWithVoid();
    }

    private Uni<ArticleTableRecord> deleteAndReturn(ArticleTableRecord article) {
        return delete(article)
                .replaceWith(article);
    }

    /**
     * 記事IDで記事が存在するか確認
     *
     * @param id
     *            記事ID
     * @return 存在する場合true
     */
    public Uni<Boolean> existsByArticleId(String domainId) {
        return count("domainId", domainId).onItem().transform(count -> count > 0);
    }

    /** ページ内の全記事の掲載日を一度に取得する。トップの掲載期限は記事には適用しない。 */
    public Uni<List<ArticleEventProjection>> eventDays(List<ArticleTableRecord> rows) {
        final String query = """
                SELECT new com.abservice.infrastructure.persistence.datasource.ArticleEventProjection(
                 a.domainId,a.version,a.isPublic,k.distributionId,k.dayId,o.domainId,o.name,
                o.country,o.region,o.locality,d.occursOn,d.spaceNumber,
                 CASE WHEN m.status = 'CONFIRMED' AND m.eventDomainId = o.domainId
                 AND d.occursOn IS NOT NULL AND d.listingRequested = true
                 AND d.participationStatus IN ('APPLIED','SELECTED','CONFIRMED')
                THEN true ELSE false END)
                FROM ArticleTableRecord a JOIN a.eventDays k
                JOIN DistributionOccasionTableRecord m ON m.domainId=k.distributionId
                JOIN EventDayTableRecord d ON d.domainId=k.dayId JOIN d.occurrence o
                WHERE a IN :rows
                ORDER BY d.occursOn, o.domainId, d.position, k.distributionId
                """;
        return rows.isEmpty()
                ? Uni.createFrom().item(List.of())
                : sessionFactory.withSession(
                        session -> session.createQuery(query, ArticleEventProjection.class)
                                .setParameter("rows", rows)
                                .getResultList());
    }

    /** ページ内の公開記事だけに対して、絞り込みに使わなかったタグも含めて一括で読む。 */
    public Uni<List<ArticleTagProjection>> fetchPageTags(List<ArticleTableRecord> articles) {
        return articles.isEmpty()
                ? Uni.createFrom().item(List.of())
                : sessionFactory.withSession(
                        session -> session.createQuery(
                                "SELECT new com.abservice.infrastructure.persistence.datasource.ArticleTagProjection("
                                        + "a.domainId,a.version,t.domainId,t.name) FROM ArticleTableRecord a "
                                        + "JOIN a.articleTagLinks link "
                                        + "JOIN link.articleTag t WHERE a IN :articles "
                                        + "AND a.isPublic=true ORDER BY t.name",
                                ArticleTagProjection.class)
                                .setParameter("articles", articles).getResultList());
    }

    /** 公開照会にはその記事の同じ世代で現在も公開中の作品だけを返す。 */
    public Uni<List<ArticleMenuProjection>> menu(ArticleTableRecord article, Visibility visibility) {
        final String query = """
                SELECT new com.abservice.infrastructure.persistence.datasource.ArticleMenuProjection(
                    b.domainId, b.title, CASE WHEN b.publishedAt IS NOT NULL THEN true ELSE false END)
                FROM ArticleTableRecord a JOIN a.menuAlbumIds m
                JOIN AlbumTableRecord b ON b.domainId = m
                WHERE a = :article AND a.version = :revision AND a.articleType IN ('ALBUM','EVENT')
                AND (:admin = true OR (a.isPublic = true AND b.publishedAt IS NOT NULL))
                ORDER BY b.releaseDate DESC, b.domainId DESC
                """;
        return sessionFactory.withSession(
                session -> session.createQuery(query, ArticleMenuProjection.class)
                        .setParameter("article", article)
                        .setParameter("revision", article.getVersion())
                        .setParameter("admin", visibility == Visibility.ALL)
                        .getResultList());
    }

    /** 作品を削除する前に、該当記事ごとの掲載指定全体を読み込む。 */
    public Uni<List<ArticleTableRecord>> listingAlbum(String albumId) {
        return sessionFactory.withSession(
                session -> session.createQuery(
                        "FROM ArticleTableRecord a JOIN FETCH a.menuAlbumIds "
                                + "WHERE :albumId MEMBER OF a.menuAlbumIds ORDER BY a.articleId",
                        ArticleTableRecord.class)
                        .setParameter("albumId", albumId).getResultList());
    }
}
