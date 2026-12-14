package com.abservice.presentation.rest.event;
import com.abservice.application.query.event.GetEventQuery;
import com.abservice.application.query.event.GetEventService;
import com.abservice.application.query.event.ListEventsQuery;
import com.abservice.application.query.event.ListEventsService;
import com.abservice.presentation.rest.event.response.EventDetailResponse;
import com.abservice.presentation.rest.event.response.EventListResponse;
import com.abservice.presentation.rest.openapi.Executes;
import com.abservice.presentation.rest.security.SecurityRoles;
import io.smallrye.mutiny.Uni;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.DefaultValue;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import lombok.AllArgsConstructor;
/** Admin-only occasion queries. */
@Path("/api/v1/admin/events")
@RolesAllowed(SecurityRoles.ADMIN)
@AllArgsConstructor
public class EventAdminQueryResource {
    private final GetEventService getService;
    private final ListEventsService listService;
    @GET
    @Path("/{id}")
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(GetEventService.class)
    public Uni<EventDetailResponse> get(@PathParam("id") String id) {
        return getService.query(new GetEventQuery(id))
                .map(EventResponses::detail);
    }
    @GET
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(ListEventsService.class)
    public Uni<EventListResponse> list(@QueryParam("page") @DefaultValue("0") int page,

            @QueryParam("size") @DefaultValue("20") int size) {
        return listService.query(
                new ListEventsQuery(page,
                        size))
                .map(EventResponses::list);
    }
}
