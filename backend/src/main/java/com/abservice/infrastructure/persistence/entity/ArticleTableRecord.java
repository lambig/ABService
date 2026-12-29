package com.abservice.infrastructure.persistence.entity;

import com.abservice.infrastructure.persistence.AuditableTableRecord;
import jakarta.persistence.CascadeType;
import jakarta.persistence.Column;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.CollectionTable;
import jakarta.persistence.JoinColumn;
import java.util.HashSet;
import java.util.Set;
import org.hibernate.annotations.Fetch;
import org.hibernate.annotations.FetchMode;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.OneToMany;
import jakarta.persistence.OrderBy;
import org.hibernate.annotations.BatchSize;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import lombok.experimental.Accessors;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

/**
 * 記事テーブルレコード
 * <p>
 * テーブル: article
 * </p>
 */
@Entity
@Table(name = "article")
@Getter
@Setter
@Accessors(chain = true)
@NoArgsConstructor
@AllArgsConstructor
public class ArticleTableRecord extends AuditableTableRecord<ArticleTableRecord> {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "article_id")
    private Long articleId;

    @Column(name = "domain_id", nullable = false, unique = true)
    private String domainId;

    @Column(name = "article_type", nullable = false, length = 50)
    private String articleType;

    /**
     * タグとの直積とページングの崩れを避け、記事を絞り込んでから別の照会で取得する。
     */
    @OneToMany(mappedBy = "article", cascade = CascadeType.ALL, orphanRemoval = true, fetch = FetchType.EAGER)
    @OrderBy("position ASC")
    @BatchSize(size = 50)
    private List<ArticleAlbumReferenceTableRecord> albumReferences = new ArrayList<>();

    /** 頒布機会の条件や明細は複製しない。IDは複合主キーの一部で、変更は行の追加と削除だけ。 */
    @ElementCollection(fetch = FetchType.LAZY)
    @CollectionTable(name = "article_distribution_reference", joinColumns = @JoinColumn(name = "article_id"))
    @Column(name = "distribution_id", nullable = false)
    @Fetch(FetchMode.SELECT)
    @BatchSize(size = 50)
    private Set<String> distributionIds = new HashSet<>();

    @Column(name = "title", nullable = false, length = 500)
    private String title;

    @Column(name = "body", nullable = false, columnDefinition = "TEXT")
    private String body = "";

    @Column(name = "body_format", nullable = false, length = 20)
    private String bodyFormat = "PLAIN_TEXT";

    @Column(name = "intro_short", nullable = false, length = 120)
    private String introShort = "";

    @Column(name = "published_at")
    private Instant publishedAt;

    @Column(name = "updated_at_business")
    private Instant updatedAtBusiness;

    @Column(name = "is_public", nullable = false)
    private Boolean isPublic = false;

    @OneToMany(mappedBy = "article", cascade = CascadeType.ALL, orphanRemoval = true, fetch = FetchType.LAZY)
    private List<ArticleTagLinkTableRecord> articleTagLinks = new ArrayList<>();

    /**
     * 管理中の集合を置換せず、参照の差分だけ反映する。
     *
     * @param ids
     *            保存する頒布機会のID
     * @return この記事のレコード
     */
    public ArticleTableRecord setDistributionIds(Set<String> ids) {
        distributionIds.retainAll(ids);
        distributionIds.addAll(ids);
        return this;
    }

    @ElementCollection
    @CollectionTable(name = "article_event_day", joinColumns = @JoinColumn(name = "article_id"))
    private Set<ArticleEventDayKey> eventDays = new HashSet<>();

    @ElementCollection
    @CollectionTable(name = "article_menu_album", joinColumns = @JoinColumn(name = "article_id"))
    @Column(name = "album_domain_id", nullable = false)
    private Set<String> menuAlbumIds = new HashSet<>();

    /** Hibernateが追跡している集合を維持して掲載対象を更新する。 */
    public ArticleTableRecord setMenuAlbumIds(Set<String> ids) {
        menuAlbumIds.retainAll(ids);
        menuAlbumIds.addAll(ids);
        return this;
    }
}
