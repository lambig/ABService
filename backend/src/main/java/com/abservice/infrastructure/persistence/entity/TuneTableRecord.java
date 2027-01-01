package com.abservice.infrastructure.persistence.entity;
import java.util.Map;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import com.abservice.infrastructure.persistence.AuditableTableRecord;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import lombok.experimental.Accessors;

/**
 * チューン（曲）テーブルレコード
 * <p>
 * テーブル: tune
 * </p>
 */
@Entity
@Table(name = "tune")
@Getter
@Setter
@Accessors(chain = true)
@NoArgsConstructor
@AllArgsConstructor
public class TuneTableRecord extends AuditableTableRecord<TuneTableRecord> {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "tune_id")
    private Long tuneId;

    @Column(name = "domain_id", nullable = false, unique = true)
    private String domainId;

    @Column(name = "published", nullable = false)
    private boolean published;

    @Column(name = "score_abc")
    private String scoreAbc;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "synonyms", nullable = false)
    private Map<String, String> synonyms = Map.of();

    @Column(name = "title", nullable = false, length = 255)
    private String title;

    @Column(name = "tune_kind", nullable = false, length = 20)
    private String tuneKind;

    @Column(name = "default_composer_credit", length = 255)
    private String defaultComposerCredit;

    @Column(name = "default_arranger_credit", length = 255)
    private String defaultArrangerCredit;

    @Column(name = "original_work_title", length = 255)
    private String originalWorkTitle;

    @Column(name = "original_work_credit", length = 255)
    private String originalWorkCredit;

    @Column(name = "tune_type", length = 50)
    private String tuneType;

    @Column(name = "default_key", length = 20)
    private String defaultKey;

    @Column(name = "default_tempo")
    private Integer defaultTempo;
}
