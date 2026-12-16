package com.abservice.presentation.rest.event;
import com.abservice.application.service.event.CreateEventInput;
import com.abservice.application.service.event.CreateEventService;
import com.abservice.application.service.event.RenameEventInput;
import com.abservice.application.service.event.RenameEventService;
import com.abservice.application.service.event.AddEventDayInput;
import com.abservice.application.service.event.AddEventDayService;
import com.abservice.application.service.event.CorrectEventDayInput;
import com.abservice.application.service.event.CorrectEventDayService;
import com.abservice.application.service.event.EventEditTarget;
import com.abservice.application.service.event.EventDayInput;
import com.abservice.application.service.event.EventDateInput;
import com.abservice.application.service.event.EventOutput;
import com.abservice.presentation.rest.event.request.CreateEventRequest;
import com.abservice.presentation.rest.event.request.RenameEventRequest;
import com.abservice.presentation.rest.event.request.AddEventDayRequest;
import com.abservice.presentation.rest.event.request.CorrectEventDayRequest;
import com.abservice.presentation.rest.event.response.EventDetailResponse;
import com.abservice.presentation.rest.CreatedResponses;
import com.abservice.presentation.rest.openapi.CreatesResource;
import com.abservice.presentation.rest.openapi.Executes;
import com.abservice.presentation.rest.security.SecurityRoles;
import io.smallrye.mutiny.Uni;
import jakarta.annotation.security.RolesAllowed;
import jakarta.validation.constraints.NotNull;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.QueryParam;
import org.eclipse.microprofile.openapi.annotations.parameters.Parameter;
import com.abservice.application.service.event.SetEventLocationInput;
import com.abservice.application.service.event.SetEventLocationService;
import com.abservice.application.service.event.ClearEventLocationInput;
import com.abservice.application.service.event.ClearEventLocationService;
import com.abservice.presentation.rest.event.request.SetEventLocationRequest;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import lombok.AllArgsConstructor;
import org.jboss.resteasy.reactive.RestResponse;
/** Occurrence-wide revision checked commands. */
@Path("/api/v1/events")
@RolesAllowed(SecurityRoles.ADMIN)
@AllArgsConstructor
public class EventCommandResource {
    private final CreateEventService createEvent;
    private final RenameEventService renameEvent;
    private final SetEventLocationService setLocation;
    private final ClearEventLocationService clearLocation;
    private final AddEventDayService addDay;
    private final CorrectEventDayService correctDay;
    @POST
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    @CreatesResource
    @Executes(CreateEventService.class)
    public Uni<RestResponse<EventDetailResponse>> create(@NotNull CreateEventRequest request) {
        return createEvent.execute(new CreateEventInput(request.name()))
                .map(
                        output -> CreatedResponses.at(
                                "/api/v1/admin/events/" + output.occurrence()
                                        .id(),
                                detail(output)));
    }
    @PUT
    @Path("/{id}/name")
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(RenameEventService.class)
    public Uni<EventDetailResponse> rename(@PathParam("id") String id,
            @NotNull RenameEventRequest request) {
        return renameEvent.execute(
                new RenameEventInput(new EventEditTarget(id,
                        request.expectedRevision()),
                        request.name()))
                .map(EventCommandResource::detail);
    }
    @PUT
    @Path("/{id}/location")
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(SetEventLocationService.class)
    public Uni<EventDetailResponse> setLocation(@PathParam("id") String id,
            @NotNull SetEventLocationRequest request) {
        return setLocation.execute(
                new SetEventLocationInput(
                        new EventEditTarget(id, request.expectedRevision()),
                        request.country(),
                        request.region(),
                        request.locality(),
                        request.timeZone()))
                .map(EventCommandResource::detail);
    }

    @DELETE
    @Path("/{id}/location")
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(ClearEventLocationService.class)
    public Uni<EventDetailResponse> clearLocation(@PathParam("id") String id,
            @Parameter(required = true) @QueryParam("expectedRevision") Integer expectedRevision) {
        return clearLocation.execute(
                new ClearEventLocationInput(new EventEditTarget(id, expectedRevision)))
                .map(EventCommandResource::detail);
    }

    @POST
    @Path("/{id}/days")
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(AddEventDayService.class)
    public Uni<EventDetailResponse> addDay(@PathParam("id") String id,
            @NotNull AddEventDayRequest request) {
        return addDay.execute(
                new AddEventDayInput(new EventEditTarget(id,
                        request.expectedRevision()),
                        new EventDateInput(request.date())))
                .map(EventCommandResource::detail);
    }
    @PUT
    @Path("/{id}/days/{dayId}")
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(CorrectEventDayService.class)
    public Uni<EventDetailResponse> correctDay(@PathParam("id") String id,
            @PathParam("dayId") String dayId,
            @NotNull CorrectEventDayRequest request) {
        return correctDay.execute(
                new CorrectEventDayInput(new EventEditTarget(id,
                        request.expectedRevision()),
                        dayId,

                        new EventDayInput(request.date(),
                                request.status(),
                                request.spaceNumber(),
                                request.declineReason(),
                                request.listingRequested())))
                .map(EventCommandResource::detail);
    }
    private static EventDetailResponse detail(EventOutput output) {
        return EventResponses.detail(output.occurrence());
    }
}
