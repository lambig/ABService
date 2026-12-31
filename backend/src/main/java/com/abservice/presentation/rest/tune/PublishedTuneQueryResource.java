package com.abservice.presentation.rest.tune;

import com.abservice.application.query.Audience;
import com.abservice.application.query.tune.ListTunesQuery;
import com.abservice.application.query.tune.ListTunesService;
import com.abservice.presentation.rest.openapi.Executes;
import com.abservice.presentation.rest.tune.response.TuneListResponse;
import io.smallrye.mutiny.Uni;
import jakarta.ws.rs.DefaultValue;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import lombok.AllArgsConstructor;
import org.jspecify.annotations.Nullable;

/** 公開サイトの一覧・詳細生成用。作品への収録は条件に含めない。 */
@Path("/api/v1/published-tunes")
@AllArgsConstructor
public class PublishedTuneQueryResource {
    private final ListTunesService listTunesService;

    @GET
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(ListTunesService.class)
    public Uni<TuneListResponse> list(@QueryParam("page") @DefaultValue("0") int page,
            @QueryParam("size") @DefaultValue("20") int size,
            @QueryParam("title") @Nullable String title) {
        return listTunesService.query(
                new ListTunesQuery(
                        page,
                        size,
                        null,
                        null,
                        title,
                        Audience.PUBLIC))
                .map(result -> TuneQueryResource.toListResponse(result, Audience.PUBLIC));
    }
}
