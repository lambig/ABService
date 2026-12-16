package com.abservice.presentation.rest.distribution;
import com.abservice.application.query.distribution.GetDistributionQuery;
import com.abservice.application.query.distribution.GetDistributionService;
import com.abservice.application.query.distribution.ListDistributionsQuery;
import com.abservice.application.query.distribution.ListDistributionsService;
import com.abservice.presentation.rest.distribution.response.DistributionDetailResponse;
import com.abservice.presentation.rest.distribution.response.DistributionListResponse;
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
import com.abservice.application.query.distribution.GetMenuService;
import com.abservice.presentation.rest.distribution.response.MenuResponse;
import lombok.AllArgsConstructor;
/** Admin-only occasion queries. */
@Path("/api/v1/admin/distributions")
@RolesAllowed(SecurityRoles.ADMIN)
@AllArgsConstructor
public class DistributionAdminQueryResource {
    private final GetDistributionService getService;
    private final GetMenuService menus;
    private final ListDistributionsService listService;
    @GET
    @Path("/{id}")
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(GetDistributionService.class)
    public Uni<DistributionDetailResponse> get(@PathParam("id") String id) {
        return getService.query(new GetDistributionQuery(id))
                .map(DistributionResponses::detail);
    }
    @GET
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(ListDistributionsService.class)
    public Uni<DistributionListResponse> list(@QueryParam("page") @DefaultValue("0") int page,
            @QueryParam("size") @DefaultValue("20") int size) {
        return listService.query(new ListDistributionsQuery(page, size))
                .map(DistributionResponses::list);
    }
    @GET
    @Path("/{id}/menu")
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(GetMenuService.class)
    public Uni<MenuResponse> menu(@PathParam("id") String id) {
        return menus.query(new GetDistributionQuery(id))
                .map(DistributionResponses::menu);
    }
}
