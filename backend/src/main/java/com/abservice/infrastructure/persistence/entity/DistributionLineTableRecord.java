package com.abservice.infrastructure.persistence.entity;
import com.abservice.infrastructure.persistence.AuditableTableRecord;
import jakarta.persistence.Column;
import java.time.Instant;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.JoinColumn;
import lombok.Getter;
import lombok.Setter;
import lombok.NoArgsConstructor;
import lombok.experimental.Accessors;

/** 頒布機会に属する作品別条件。 */
@Entity
@Table(name = "distribution_line")
@Getter
@Setter
@Accessors(chain = true)
@NoArgsConstructor
public class DistributionLineTableRecord extends AuditableTableRecord<DistributionLineTableRecord> {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "distribution_line_id")
    private Long distributionLineId;
    @Column(name = "domain_id", nullable = false, unique = true)
    private String domainId;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "distribution_occasion_id", nullable = false)
    private DistributionOccasionTableRecord occasion;
    @Column(name = "album_id", nullable = false)
    private String albumId;
    @Column(name = "active_album_id")
    private String activeAlbumId;
    @Column(name = "album_reference_lost_at")
    private Instant albumReferenceLostAt;
    @Column(name = "line_position", nullable = false)
    private int position;
    @Column(name = "price_amount")
    private Integer priceAmount;
    @Column(name = "price_currency", length = 3)
    private String priceCurrency;
    @Column(name = "acquisition_method", length = 500)
    private String acquisitionMethod;
}
