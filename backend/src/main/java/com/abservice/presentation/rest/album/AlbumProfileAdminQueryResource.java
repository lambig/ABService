package com.abservice.presentation.rest.album;
import com.abservice.presentation.rest.openapi.Executes;
import com.abservice.presentation.rest.security.SecurityRoles;
import io.smallrye.mutiny.Uni;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import lombok.AllArgsConstructor;
import com.abservice.application.query.album.GetAlbumProfileQuery;
import com.abservice.application.query.album.GetAlbumProfileService;
import com.abservice.presentation.rest.album.response.AlbumProfileResponse;
import jakarta.ws.rs.GET;
import com.abservice.application.query.album.AlbumProfileView;
/** 分類とひとこと、再利用可能な原作名をまとめて取得する。 */
@Path("/api/v1/admin/albums/{id}/profile")
@RolesAllowed(SecurityRoles.ADMIN)
@AllArgsConstructor
public class AlbumProfileAdminQueryResource {
    private final GetAlbumProfileService service;
    @GET
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(GetAlbumProfileService.class)
    public Uni<AlbumProfileResponse> get(@PathParam("id") String id) {
        return service.query(new GetAlbumProfileQuery(id))
                .map(AlbumProfileAdminQueryResource::response);
    }
    private static AlbumProfileResponse response(AlbumProfileView row) {
        return new AlbumProfileResponse(
                row.revision(),
                row.title(),
                row.caption(),
                row.classifications().stream()
                        .map(c -> new AlbumProfileResponse.AlbumClassificationResponse(c.kind(), c.source())).toList(),
                row.sources());
    }
}
