package com.abservice.infrastructure.persistence.entity;
import com.abservice.infrastructure.persistence.AuditableTableRecord;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.OneToMany;
import jakarta.persistence.CascadeType;
import jakarta.persistence.OrderBy;
import lombok.Getter;
import lombok.Setter;
import lombok.NoArgsConstructor;
import lombok.experimental.Accessors;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

/** 頒布機会と、その全明細の更新世代。 */
@Entity
@Table(name = "distribution_occasion")
@Getter
@Setter
@Accessors(chain = true)
@NoArgsConstructor
public class DistributionOccasionTableRecord extends AuditableTableRecord<DistributionOccasionTableRecord> {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "distribution_occasion_id")
    private Long distributionOccasionId;
    @Column(name = "domain_id", nullable = false, unique = true)
    private String domainId;
    @Column(name = "event_domain_id")
    private String eventDomainId;
    @Column(name = "name", nullable = false)
    private String name;
    @Column(name = "channel", nullable = false)
    private String channel;
    @Column(name = "distributor", nullable = false)
    private String distributor;
    @Column(name = "region", nullable = false)
    private String region;
    @Column(name = "starts_on")
    private LocalDate startsOn;
    @Column(name = "ends_on")
    private LocalDate endsOn;
    @Column(name = "status", nullable = false, length = 16)
    private String status;
    @OneToMany(mappedBy = "occasion", cascade = CascadeType.ALL, orphanRemoval = true, fetch = FetchType.LAZY)
    @OrderBy("position ASC")
    private List<DistributionLineTableRecord> lines = new ArrayList<>();
}
