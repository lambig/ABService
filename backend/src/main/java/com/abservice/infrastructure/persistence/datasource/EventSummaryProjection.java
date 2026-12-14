package com.abservice.infrastructure.persistence.datasource;
/** Read-only occurrence summary; no paginated collection fetch. */
public record EventSummaryProjection(String id, int revision, String name, int dayCount) {
}
