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
import com.abservice.application.service.album.SetAlbumProfileInput;
import com.abservice.application.service.album.SetAlbumProfileService;
import com.abservice.presentation.rest.album.request.SetAlbumProfileRequest;
import com.abservice.presentation.rest.album.response.SetAlbumProfileResponse;
import jakarta.validation.constraints.NotNull;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Consumes;
import org.jspecify.annotations.Nullable;
import java.util.Optional;
import java.util.List;
/** アルバム情報と同じ編集世代で訂正する。 */
@Path("/api/v1/albums/{id}/profile")
@RolesAllowed(SecurityRoles.ADMIN)
@AllArgsConstructor
public class AlbumProfileCommandResource {
    private final SetAlbumProfileService service;
    @PUT
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(SetAlbumProfileService.class)
    public Uni<SetAlbumProfileResponse> replace(@PathParam("id") String id, @NotNull SetAlbumProfileRequest request) {

        return service.execute(
                new SetAlbumProfileInput(id, request.expectedRevision(), request.caption(),
                        Optional.ofNullable(request.classifications())
                                .map(AlbumProfileCommandResource::entries)
                                .orElse(null)))
                .map(value -> new SetAlbumProfileResponse(value.revision()));
    }
    private static List<SetAlbumProfileInput.Entry> entries(List<SetAlbumProfileRequest.ClassificationRequest> items) {
        return items.stream()
                .map(AlbumProfileCommandResource::entry).toList();
    }
    private static SetAlbumProfileInput.Entry entry(SetAlbumProfileRequest.@Nullable ClassificationRequest value) {
        return Optional.ofNullable(value)
                .map(item -> new SetAlbumProfileInput.Entry(item.kind(), item.source()))
                .orElse(new SetAlbumProfileInput.Entry(null, null));
    }
}
