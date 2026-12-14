package com.abservice.presentation.rest.distribution;
import com.abservice.application.service.distribution.ChangeDistributionEventInput;
import com.abservice.application.service.distribution.ChangeDistributionEventService;
import com.abservice.application.service.distribution.CreateDistributionInput;
import com.abservice.application.service.distribution.CreateDistributionService;
import com.abservice.application.service.distribution.ChangeDistributionContextInput;
import com.abservice.application.service.distribution.ChangeDistributionContextService;
import com.abservice.application.service.distribution.AddDistributionLineInput;
import com.abservice.application.service.distribution.AddDistributionLineService;
import com.abservice.application.service.distribution.CorrectDistributionLineInput;
import com.abservice.application.service.distribution.CorrectDistributionLineService;
import com.abservice.application.service.distribution.RemoveDistributionLineInput;
import com.abservice.application.service.distribution.RemoveDistributionLineService;
import com.abservice.application.service.distribution.ConfirmDistributionInput;
import com.abservice.application.service.distribution.ConfirmDistributionService;
import com.abservice.application.service.distribution.CancelDistributionInput;
import com.abservice.application.service.distribution.CancelDistributionService;
import com.abservice.presentation.rest.distribution.request.CreateDistributionRequest;
import com.abservice.presentation.rest.distribution.request.ChangeDistributionContextRequest;
import com.abservice.presentation.rest.distribution.request.AddDistributionLineRequest;
import com.abservice.presentation.rest.distribution.request.CorrectDistributionLineRequest;
import com.abservice.presentation.rest.distribution.request.DistributionRevisionRequest;
import com.abservice.presentation.rest.distribution.request.DistributionPriceRequest;
import com.abservice.application.service.distribution.DistributionContextInput;
import com.abservice.application.service.distribution.DistributionEditTarget;
import com.abservice.application.service.distribution.DistributionLineInput;
import com.abservice.application.service.distribution.DistributionPriceInput;
import com.abservice.application.service.distribution.DistributionOutput;
import com.abservice.presentation.rest.distribution.response.DistributionDetailResponse;
import com.abservice.presentation.rest.CreatedResponses;
import com.abservice.presentation.rest.openapi.CreatesResource;
import com.abservice.presentation.rest.openapi.Executes;
import com.abservice.presentation.rest.security.SecurityRoles;
import io.smallrye.mutiny.Uni;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.Consumes;
import jakarta.validation.constraints.NotNull;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import java.util.Optional;
import lombok.AllArgsConstructor;
import org.jboss.resteasy.reactive.RestResponse;
import org.jspecify.annotations.Nullable;

/**
 * Explicit occasion commands; every edit includes the revision observed by the
 * caller.
 */
@Path("/api/v1/distributions")
@RolesAllowed(SecurityRoles.ADMIN)
@AllArgsConstructor
public class DistributionCommandResource {
    private final CreateDistributionService createDistribution;
    private final ChangeDistributionContextService changeDistributionContext;
    private final ChangeDistributionEventService changeDistributionEvent;
    private final AddDistributionLineService addDistributionLine;
    private final CorrectDistributionLineService correctDistributionLine;
    private final RemoveDistributionLineService removeDistributionLine;
    private final ConfirmDistributionService confirmDistribution;
    private final CancelDistributionService cancelDistribution;
    @POST
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    @CreatesResource
    @Executes(CreateDistributionService.class)
    public Uni<RestResponse<DistributionDetailResponse>> create(@NotNull CreateDistributionRequest request) {
        return createDistribution.execute(
                new CreateDistributionInput(new DistributionContextInput(request.name(),
                        request.channel(), request.distributor(), request.region(), request.startsOn(),
                        request.endsOn())))
                .map(
                        output -> CreatedResponses
                                .at(
                                        "/api/v1/admin/distributions/" + output.occasion()
                                                .id(),
                                        detail(output)));
    }
    @PUT
    @Path("/{id}/context")
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(ChangeDistributionContextService.class)
    public Uni<DistributionDetailResponse> context(@PathParam("id") String id,
            @NotNull ChangeDistributionContextRequest request) {
        return changeDistributionContext
                .execute(
                        new ChangeDistributionContextInput(new DistributionEditTarget(id, request.expectedRevision()),
                                new DistributionContextInput(request.name(), request.channel(), request.distributor(),
                                        request.region(),
                                        request.startsOn(), request.endsOn())))
                .map(DistributionCommandResource::detail);
    }
    @PUT
    @Path("/{id}/event/{eventId}")
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(ChangeDistributionEventService.class)
    public Uni<DistributionDetailResponse> linkEvent(@PathParam("id") String id,
            @PathParam("eventId") String eventId, @NotNull DistributionRevisionRequest request) {
        return changeDistributionEvent
                .execute(
                        new ChangeDistributionEventInput(new DistributionEditTarget(id, request.expectedRevision()),
                                eventId))
                .map(DistributionCommandResource::detail);
    }
    @DELETE
    @Path("/{id}/event")
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(ChangeDistributionEventService.class)
    public Uni<DistributionDetailResponse> unlinkEvent(@PathParam("id") String id,
            @QueryParam("expectedRevision") @Nullable Integer expectedRevision) {
        return changeDistributionEvent
                .execute(new ChangeDistributionEventInput(new DistributionEditTarget(id, expectedRevision), null))
                .map(DistributionCommandResource::detail);
    }
    @POST
    @Path("/{id}/lines")
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(AddDistributionLineService.class)
    public Uni<DistributionDetailResponse> addLine(@PathParam("id") String id,
            @NotNull AddDistributionLineRequest request) {
        return addDistributionLine
                .execute(
                        new AddDistributionLineInput(new DistributionEditTarget(id, request.expectedRevision()),
                                request.albumId(), conditions(request.price(), request.acquisitionMethod())))
                .map(DistributionCommandResource::detail);
    }
    @PUT
    @Path("/{id}/lines/{lineId}")
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(CorrectDistributionLineService.class)
    public Uni<DistributionDetailResponse> correctLine(@PathParam("id") String id, @PathParam("lineId") String lineId,
            @NotNull CorrectDistributionLineRequest request) {
        return correctDistributionLine
                .execute(
                        new CorrectDistributionLineInput(new DistributionEditTarget(id, request.expectedRevision()),
                                lineId, conditions(request.price(), request.acquisitionMethod())))
                .map(DistributionCommandResource::detail);
    }
    @DELETE
    @Path("/{id}/lines/{lineId}")
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(RemoveDistributionLineService.class)
    public Uni<DistributionDetailResponse> removeLine(@PathParam("id") String id, @PathParam("lineId") String lineId,
            @QueryParam("expectedRevision") @Nullable Integer expectedRevision) {
        return removeDistributionLine.execute(
                new RemoveDistributionLineInput(new DistributionEditTarget(id, expectedRevision),
                        lineId))
                .map(DistributionCommandResource::detail);
    }
    @POST
    @Path("/{id}/confirm")
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(ConfirmDistributionService.class)
    public Uni<DistributionDetailResponse> confirm(@PathParam("id") String id,
            @NotNull DistributionRevisionRequest request) {
        return confirmDistribution
                .execute(new ConfirmDistributionInput(new DistributionEditTarget(id, request.expectedRevision())))
                .map(DistributionCommandResource::detail);
    }
    @POST
    @Path("/{id}/cancel")
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(CancelDistributionService.class)
    public Uni<DistributionDetailResponse> cancel(@PathParam("id") String id,
            @NotNull DistributionRevisionRequest request) {
        return cancelDistribution
                .execute(new CancelDistributionInput(new DistributionEditTarget(id, request.expectedRevision())))
                .map(DistributionCommandResource::detail);
    }
    private static DistributionLineInput conditions(@Nullable DistributionPriceRequest price, @Nullable String method) {
        return new DistributionLineInput(Optional.ofNullable(price)
                .map(value -> new DistributionPriceInput(value.amount(), value.currencyCode()))
                .orElse(null), method);
    }
    private static DistributionDetailResponse detail(DistributionOutput output) {
        return DistributionResponses.detail(output.occasion());
    }
}
