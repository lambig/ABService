package com.abservice.infrastructure.persistence.entity;

import com.abservice.infrastructure.persistence.AuditableTableRecord;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import lombok.experimental.Accessors;

import java.time.Instant;

/**
 * 記事のアルバム参照テーブルレコード
 * <p>
 * テーブル: article_album_reference
 * </p>
 * <p>
 * アルバムを参照できるのは ALBUM 種別の記事だけのため、本体テーブルから分けている。参照を持たない記事は行を持たない。
 * </p>
 */
@Entity
@Table(name = "article_album_reference")
@Getter
@Setter
@Accessors(chain = true)
@NoArgsConstructor
@AllArgsConstructor
public class ArticleAlbumReferenceTableRecord extends AuditableTableRecord<ArticleAlbumReferenceTableRecord> {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "reference_id")
    private Long referenceId;

    @Column(name = "position", nullable = false)
    private int position;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "article_id", nullable = false)
    private ArticleTableRecord article;

    @Column(name = "album_id")
    private String albumId;

    @Column(name = "former_album_id")
    private String formerAlbumId;

    @Column(name = "album_reference_lost_at")
    private Instant albumReferenceLostAt;

    @Column(name = "album_reference_lost_reason", length = 50)
    private String albumReferenceLostReason;
}
