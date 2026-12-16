package com.abservice.presentation.rest.event;
import com.abservice.application.query.event.ListUpcomingEventsQuery;
import com.abservice.application.query.event.ListUpcomingEventsService;
import com.abservice.application.query.event.ListUpcomingEventsResult;
import com.abservice.presentation.rest.event.response.UpcomingEventsResponse;
import com.abservice.presentation.rest.openapi.Executes;
import io.smallrye.mutiny.Uni;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import lombok.AllArgsConstructor;
/** 頒布機会・記事を必要としない公開予定。 */
@Path("/api/v1/events/upcoming")
@AllArgsConstructor
public class UpcomingEventsQueryResource {
    private final ListUpcomingEventsService service;
    @GET
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(ListUpcomingEventsService.class)
    public Uni<UpcomingEventsResponse> list() {
        return service.query(new ListUpcomingEventsQuery())
                .map(UpcomingEventsQueryResource::response);
    }
    private static UpcomingEventsResponse response(ListUpcomingEventsResult result) {
        return new UpcomingEventsResponse(result.items().stream().map(UpcomingEventsQueryResource::item).toList());
    }
    private static UpcomingEventsResponse.UpcomingEventResponse item(ListUpcomingEventsResult.Occurrence event) {
        return new UpcomingEventsResponse.UpcomingEventResponse(event.name(), event.country(), event.region(),
                event.locality(), event.timeZone(), event.expiresAt(),
                event.days().stream()
                        .map(
                                day -> new UpcomingEventsResponse.UpcomingEventDayResponse(day.date(), day.status(),
                                        day.spaceNumber()))
                        .toList());
    }
}
