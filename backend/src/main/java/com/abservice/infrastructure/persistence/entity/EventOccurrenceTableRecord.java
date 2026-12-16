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
import java.util.ArrayList;
import java.util.List;
import lombok.Getter;
import lombok.Setter;
import lombok.NoArgsConstructor;
import lombok.experimental.Accessors;

/** 開催回と全日程の編集世代。 */
@Entity
@Table(name = "event_occurrence")
@Getter
@Setter
@Accessors(chain = true)
@NoArgsConstructor
public class EventOccurrenceTableRecord extends AuditableTableRecord<EventOccurrenceTableRecord> {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "event_occurrence_id")
    private Long eventOccurrenceId;
    @Column(name = "domain_id", nullable = false, unique = true)
    private String domainId;
    @Column(name = "name", nullable = false)
    private String name;
    @Column(name = "country", length = 2)
    private String country;
    @Column(name = "region")
    private String region;
    @Column(name = "locality")
    private String locality;
    @Column(name = "time_zone")
    private String timeZone;
    @OneToMany(mappedBy = "occurrence", cascade = CascadeType.ALL, fetch = FetchType.LAZY)
    @OrderBy("position ASC")
    private List<EventDayTableRecord> days = new ArrayList<>();
}
