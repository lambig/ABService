package com.abservice.infrastructure.persistence.entity;

import com.abservice.infrastructure.persistence.AuditableTableRecord;
import jakarta.persistence.CascadeType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.OneToMany;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import lombok.experimental.Accessors;

import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/**
 * アルバムテーブルレコード
 * <p>
 * テーブル: album
 * </p>
 */
@Entity
@Table(name = "album")
@Getter
@Setter
@Accessors(chain = true)
@NoArgsConstructor
@AllArgsConstructor
public class AlbumTableRecord extends AuditableTableRecord<AlbumTableRecord> {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "album_id")
    private Long albumId;

    @Column(name = "domain_id", nullable = false, unique = true)
    private String domainId;

    @Column(name = "title", nullable = false, length = 255)
    private String title;

    @Column(name = "release_date")
    private LocalDate releaseDate;

    @Column(name = "artist_display_name", nullable = false, length = 255)
    private String artistDisplayName;

    @Column(name = "artist_sort_key", length = 255)
    private String artistSortKey;

    @Column(name = "event_name", length = 255)
    private String eventName;

    @Column(name = "event_date")
    private LocalDate eventDate;

    @Column(name = "event_place", length = 255)
    private String eventPlace;

    @Column(name = "event_space_number", length = 50)
    private String eventSpaceNumber;

    @Column(name = "event_circle_name", length = 255)
    private String eventCircleName;

    @Column(name = "event_note", columnDefinition = "TEXT")
    private String eventNote;

    @Column(name = "description", columnDefinition = "TEXT")
    private String description;

    @Column(name = "description_format", nullable = false, length = 20)
    private String descriptionFormat = "PLAIN_TEXT";

    @Column(name = "catalog_number", length = 100)
    private String catalogNumber;

    @Column(name = "isdn", length = 20)
    private String isdn;

    @Column(name = "cover_image_key", length = 255)
    private String coverImageKey;

    @Column(name = "base_price_amount")
    private Integer basePriceAmount;

    @Column(name = "base_price_currency", length = 3)
    private String basePriceCurrency;

    /** 原作の出典の記述（人が書いた一文。#365） */
    @Column(name = "original_work_note", length = 255)
    private String originalWorkNote;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "store_links", nullable = false)
    private StoreLinks storeLinks = new StoreLinks(List.of());

    /**
     * JSONBのルートはオブジェクトにし、配列で表示順を保つ。
     *
     * @param items
     *            頒布先の並び
     */
    public record StoreLinks(List<StoreLinkRow> items) {
    }

    /**
     * @param label
     *            頒布先名
     * @param url
     *            頒布ページ
     */
    public record StoreLinkRow(String label, String url) {
    }

    @Column(name = "published_at")
    private Instant publishedAt;

    @OneToMany(mappedBy = "album", cascade = CascadeType.ALL, orphanRemoval = true, fetch = FetchType.LAZY)
    private List<TrackTableRecord> tracks = new ArrayList<>();

    @OneToMany(mappedBy = "album", cascade = CascadeType.ALL, orphanRemoval = true, fetch = FetchType.LAZY)
    private List<AlbumExternalAudioTableRecord> externalAudios = new ArrayList<>();

    /** 分類行は作品に従属し、原作の語彙は共有する。 */
    @OneToMany(mappedBy = "album", cascade = CascadeType.ALL, orphanRemoval = true, fetch = FetchType.LAZY)
    private List<AlbumClassificationTableRecord> classifications = new ArrayList<>();
}
