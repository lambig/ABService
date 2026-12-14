package com.abservice.infrastructure.persistence.entity;

import com.abservice.infrastructure.persistence.AuditableTableRecord;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.JoinColumn;
import java.time.LocalDate;
import lombok.Getter;
import lombok.Setter;
import lombok.NoArgsConstructor;
import lombok.experimental.Accessors;

/** 日付が未定でもIDで保持する日程と本人の参加結果。 */
@Entity
@Table(name = "event_day")
@Getter
@Setter
@Accessors(chain = true)
@NoArgsConstructor
public class EventDayTableRecord extends AuditableTableRecord<EventDayTableRecord> {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "event_day_id")
    private Long eventDayId;
    @Column(name = "domain_id", nullable = false, unique = true)
    private String domainId;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "event_occurrence_id", nullable = false)
    private EventOccurrenceTableRecord occurrence;
    @Column(name = "day_position", nullable = false)
    private int position;
    @Column(name = "occurs_on")
    private LocalDate occursOn;
    @Column(name = "participation_status", nullable = false, length = 16)
    private String participationStatus;
    @Column(name = "space_number", columnDefinition = "text")
    private String spaceNumber;
    @Column(name = "decline_reason", length = 32)
    private String declineReason;
    @Column(name = "listing_requested", nullable = false)
    private boolean listingRequested;
}
