package com.abservice.presentation.rest.tune;
import java.util.Optional;
import org.eclipse.microprofile.config.inject.ConfigProperty;

import org.eclipse.microprofile.openapi.annotations.parameters.Parameter;
import com.abservice.presentation.rest.tune.response.TunePublicationResponse;
import org.jspecify.annotations.Nullable;
import jakarta.ws.rs.QueryParam;
import com.abservice.application.service.tune.CreateTuneInput;
import com.abservice.application.service.tune.CreateTuneOutput;
import com.abservice.application.service.tune.CreateTuneService;
import com.abservice.application.service.tune.DeleteTuneInput;
import com.abservice.application.service.tune.DeleteTuneService;
import com.abservice.application.service.tune.UpdateTuneInput;
import com.abservice.application.service.tune.UpdateTuneOutput;
import com.abservice.application.service.tune.UpdateTuneService;
import com.abservice.application.service.tune.SetTunePublicationInput;
import com.abservice.application.service.tune.SetTunePublicationService;
import com.abservice.presentation.rest.CreatedResponses;
import com.abservice.presentation.rest.openapi.CreatesResource;
import com.abservice.presentation.rest.openapi.Executes;
import com.abservice.presentation.rest.tune.request.CreateTuneRequest;
import com.abservice.presentation.rest.tune.request.UpdateTuneRequest;
import com.abservice.presentation.rest.tune.response.CreateTuneResponse;
import com.abservice.presentation.rest.security.SecurityRoles;
import com.abservice.presentation.rest.tune.response.UpdateTuneResponse;
import io.github.lambig.textescape.TextEscape;
import io.smallrye.mutiny.Uni;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import org.jboss.resteasy.reactive.RestResponse;

/**
 * チューン集約の Command REST リソース
 *
 * <p>
 * チューンの作成（POST）・更新（PUT、全項目置換）・削除（DELETE、べき等）を受け付ける。検証・永続化は
 * アプリケーション層に委譲し、検証失敗・対象不在は {@code DomainException} 経由で
 * {@code DomainExceptionMapper} が RFC 9457 Problem Details に変換する。全操作は管理者ロール
 * （{@code Authorization: Bearer <APIキー>}）を要求する。
 * </p>
 */
@Path("/api/v1/tunes")
@RolesAllowed(SecurityRoles.ADMIN)
public class TuneCommandResource {

    /** 作成したチューンの位置。クラスの {@code @Path} と対応する */
    private static final String TUNE_LOCATION = "/api/v1/tunes/${tuneId}";

    private final String unnamedLabel;
    private final CreateTuneService createTuneService;
    private final UpdateTuneService updateTuneService;
    private final SetTunePublicationService publicationService;
    private final DeleteTuneService deleteTuneService;

    /**
     * @param createTuneService
     *            チューン作成ユースケース
     * @param updateTuneService
     *            チューン更新ユースケース
     * @param deleteTuneService
     *            チューン削除ユースケース
     */
    public TuneCommandResource(
            CreateTuneService createTuneService,
            UpdateTuneService updateTuneService,
            DeleteTuneService deleteTuneService, SetTunePublicationService publicationService,
            @ConfigProperty(name = "abservice.tune.unnamed-label") String unnamedLabel) {
        this.unnamedLabel = unnamedLabel;
        this.publicationService = publicationService;
        this.createTuneService = createTuneService;
        this.updateTuneService = updateTuneService;
        this.deleteTuneService = deleteTuneService;
    }

    /**
     * チューンを作成します。
     *
     * @param request
     *            チューン作成リクエスト
     * @return 201 Created、作成したチューンの位置、作成結果
     */
    @POST
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    @CreatesResource
    @Executes(CreateTuneService.class)
    public Uni<RestResponse<CreateTuneResponse>> create(CreateTuneRequest request) {
        return createTuneService.execute(toInput(request))
                .map(this::toResponse)
                .map(tune -> CreatedResponses.at(locationOf(tune.tuneId()), tune));
    }

    private static String locationOf(String tuneId) {
        return TextEscape.escape(TUNE_LOCATION)
                .where("tuneId", tuneId)
                .compile();
    }

    private static CreateTuneInput toInput(CreateTuneRequest request) {
        return new CreateTuneInput(
                request.title(),
                request.tuneKind(),
                request.defaultComposerCredit(),
                request.defaultArrangerCredit(),
                request.originalWorkTitle(),
                request.originalWorkCredit(),
                request.tuneType(),
                request.defaultKey(),
                request.defaultTempo(), request.scoreAbc(), request.synonyms(), request.newSynonyms(),
                request.unnamed());
    }

    private CreateTuneResponse toResponse(CreateTuneOutput output) {
        return new CreateTuneResponse(
                output.tuneId(),
                Optional.ofNullable(output.title())
                        .orElse(unnamedLabel),
                output.tuneKind());
    }

    /**
     * チューンを更新します（PUT風の全項目置換）。
     *
     * @param id
     *            更新対象のチューンID
     * @param request
     *            チューン更新リクエスト
     * @return 200 OK と更新結果
     */
    @PUT
    @Path("/{id}")
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(UpdateTuneService.class)
    public Uni<UpdateTuneResponse> update(@PathParam("id") String id, UpdateTuneRequest request) {
        return updateTuneService.execute(toInput(id, request))
                .map(this::toResponse);
    }

    private static UpdateTuneInput toInput(String id, UpdateTuneRequest request) {
        return new UpdateTuneInput(
                id,
                request.title(),
                request.tuneKind(),
                request.defaultComposerCredit(),
                request.defaultArrangerCredit(),
                request.originalWorkTitle(),
                request.originalWorkCredit(),
                request.tuneType(),
                request.defaultKey(),
                request.defaultTempo(), request.scoreAbc(), request.expectedRevision(), request.synonyms(),
                request.newSynonyms(), request.unnamed());
    }

    private UpdateTuneResponse toResponse(UpdateTuneOutput output) {
        return new UpdateTuneResponse(
                output.tuneId(),
                Optional.ofNullable(output.title())
                        .orElse(unnamedLabel),
                output.tuneKind());
    }

    /**
     * チューンを削除します（べき等。対象チューンの存在有無を問わず204を返す）。
     *
     * @param id
     *            削除対象のチューンID
     * @param revision
     *            確認した版
     * @return 204 No Content
     */
    @DELETE
    @Path("/{id}")
    @Executes(DeleteTuneService.class)
    public Uni<Void> delete(@PathParam("id") String id,
            @Parameter(required = true) @QueryParam("revision") @Nullable Integer revision) {
        return deleteTuneService.execute(new DeleteTuneInput(id, revision))
                .replaceWithVoid();
    }

    @POST
    @Path("/{id}/publish")
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(SetTunePublicationService.class)
    public Uni<TunePublicationResponse> publish(@PathParam("id") String id,
            @Parameter(required = true) @QueryParam("revision") @Nullable Integer revision) {
        return publicationService.execute(
                new SetTunePublicationInput(
                        id,
                        true,
                        revision))
                .map(output -> new TunePublicationResponse(output.published()));
    }

    @POST
    @Path("/{id}/unpublish")
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(SetTunePublicationService.class)
    public Uni<TunePublicationResponse> unpublish(@PathParam("id") String id,
            @Parameter(required = true) @QueryParam("revision") @Nullable Integer revision) {
        return publicationService.execute(
                new SetTunePublicationInput(
                        id,
                        false,
                        revision))
                .map(output -> new TunePublicationResponse(output.published()));
    }
}
