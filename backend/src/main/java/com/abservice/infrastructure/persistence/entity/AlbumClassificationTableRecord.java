package com.abservice.infrastructure.persistence.entity;

import com.abservice.infrastructure.persistence.AuditableTableRecord;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;

/** 作品削除時に親からたどる分類。原作そのものは他の作品も使用する。 */
@Entity
@Table(name = "album_classification")
@Getter
@NoArgsConstructor
public class AlbumClassificationTableRecord extends AuditableTableRecord<AlbumClassificationTableRecord> {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "classification_id")
    private Long classificationId;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "album_id", nullable = false)
    private AlbumTableRecord album;
    @Column(name = "position", nullable = false)
    private int position;
    @Column(name = "kind", nullable = false, length = 16)
    private String kind;
    @Column(name = "source_id")
    private Long sourceId;
}
