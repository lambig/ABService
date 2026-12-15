package com.abservice.presentation.rest.event;
import com.abservice.application.query.event.EventDetailView;
import com.abservice.application.query.event.ListEventsResult;
import com.abservice.presentation.rest.event.response.EventDetailResponse;
import com.abservice.presentation.rest.event.response.EventDayResponse;
import com.abservice.presentation.rest.event.response.EventListResponse;
import com.abservice.presentation.rest.event.response.EventSummaryResponse;
import com.abservice.presentation.rest.event.response.EventParticipationResponse;
import com.abservice.presentation.rest.event.response.EventDeclineReasonResponse;
import java.util.Optional;
/** Maps read models into REST contracts. */
final class EventResponses {
    private EventResponses() {
    }
    static EventDetailResponse detail(EventDetailView value) {
        return new EventDetailResponse(value.id(),
                value.revision(),
                value.name(),
                value.country(),
                value.region(),
                value.locality(),
                value.timeZone(),
                value.days()
                        .stream()
                        .map(EventResponses::day)
                        .toList());
    }
    private static EventDayResponse day(EventDetailView.Day value) {
        return new EventDayResponse(value.id(),
                value.date(),
                EventParticipationResponse.valueOf(value.status()),
                value.spaceNumber(),

                Optional.ofNullable(value.declineReason())
                        .map(EventDeclineReasonResponse::valueOf)
                        .orElse(null),
                value.listingRequested());
    }
    static EventListResponse list(ListEventsResult value) {
        return new EventListResponse(value.items()
                .stream()
                .map(
                        item -> new EventSummaryResponse(item.id(),
                                item.revision(),
                                item.name(),
                                item.dayCount()))
                .toList(),
                value.page(),
                value.size(),
                value.totalElements(),
                value.totalPages());
    }
}
