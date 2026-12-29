package com.abservice.presentation.rest.article;

import com.abservice.application.service.article.ChangeArticleMenuInput;
import com.abservice.application.service.article.ChangeArticleMenuService;
import com.abservice.presentation.rest.article.response.ChangeArticleMenuResponse;
import com.abservice.application.service.article.SelectArticleDaysService;
import com.abservice.application.service.article.SelectArticleDaysInput;
import com.abservice.presentation.rest.article.request.SelectArticleDaysRequest;
import com.abservice.application.service.article.CreateArticleInput;
import com.abservice.application.service.article.CreateArticleOutput;
import com.abservice.application.service.article.CreateArticleService;
import com.abservice.application.service.article.DeleteArticleInput;
import com.abservice.application.service.article.DeleteArticleService;
import com.abservice.application.service.article.PublishArticleInput;
import com.abservice.application.service.article.PublishArticleOutput;
import com.abservice.application.service.article.PublishArticleService;
import com.abservice.application.service.article.RemoveArticleAlbumInput;
import com.abservice.application.service.article.RemoveArticleAlbumOutput;
import com.abservice.application.service.article.RemoveArticleAlbumService;
import com.abservice.application.service.article.SetArticleAlbumInput;
import com.abservice.application.service.article.SetArticleAlbumOutput;
import com.abservice.application.service.article.SetArticleAlbumService;
import com.abservice.application.service.article.UnpublishArticleInput;
import com.abservice.application.service.article.UnpublishArticleOutput;
import com.abservice.application.service.article.UnpublishArticleService;
import com.abservice.application.service.article.UpdateArticleInput;
import com.abservice.application.service.article.UpdateArticleOutput;
import com.abservice.application.service.article.UpdateArticleService;
import com.abservice.presentation.rest.CreatedResponses;
import com.abservice.presentation.rest.article.request.CreateArticleRequest;
import com.abservice.presentation.rest.article.request.SetArticleAlbumRequest;
import com.abservice.presentation.rest.article.request.UpdateArticleRequest;
import com.abservice.presentation.rest.article.response.CreateArticleResponse;
import com.abservice.presentation.rest.article.response.PublishArticleResponse;
import com.abservice.presentation.rest.article.response.RemoveArticleAlbumResponse;
import com.abservice.presentation.rest.article.response.SetArticleAlbumResponse;
import com.abservice.presentation.rest.article.response.UnpublishArticleResponse;
import com.abservice.presentation.rest.article.response.UpdateArticleResponse;
import com.abservice.presentation.rest.openapi.CreatesResource;
import com.abservice.presentation.rest.openapi.Executes;
import com.abservice.presentation.rest.security.SecurityRoles;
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
import jakarta.ws.rs.QueryParam;
import java.util.Optional;
import com.abservice.application.service.article.ChangeArticleDistributionInput;
import com.abservice.application.service.article.ChangeArticleDistributionOutput;
import com.abservice.application.service.article.ChangeArticleDistributionService;
import com.abservice.presentation.rest.article.response.ChangeArticleDistributionResponse;
import jakarta.ws.rs.core.MediaType;
import org.eclipse.microprofile.openapi.annotations.parameters.Parameter;
import org.jboss.resteasy.reactive.RestResponse;

/**
 * 記事集約の Command REST リソース
 *
 * <p>
 * 記事の作成（POST）・更新（PUT、全項目置換）・削除（DELETE、べき等）・公開（POST .../publish）・非公開化（POST
 * .../unpublish）・アルバム紐付け（PUT .../album）・紐付け解除（DELETE
 * .../album、べき等）・作品ごとの追加と解除（PUT・DELETE
 * .../albums/{albumId}）・頒布機会の参照変更を受け付ける。検証・永続化は アプリケーション層に委譲し、 検証失敗・対象不在は
 * {@code DomainException} 経由で {@code DomainExceptionMapper} が RFC 9457 Problem
 * Details に変換する（アルバム記事の公開時、参照先アルバムが非公開の場合や、ALBUM種別以外の記事への アルバム紐付けは
 * {@code BusinessRuleViolationException} 経由で 409）。全操作は管理者ロール
 * （{@code Authorization: Bearer <APIキー>}）を要求する。
 * </p>
 */
@Path("/api/v1/articles")
@RolesAllowed(SecurityRoles.ADMIN)
public class ArticleCommandResource {

    /** 作成した記事の位置。クラスの {@code @Path} と対応する */
    private static final String ARTICLE_LOCATION = "/api/v1/articles/${articleId}";

    private final CreateArticleService createArticleService;
    private final UpdateArticleService updateArticleService;
    private final DeleteArticleService deleteArticleService;
    private final PublishArticleService publishArticleService;
    private final UnpublishArticleService unpublishArticleService;
    private final SetArticleAlbumService setArticleAlbumService;
    private final ChangeArticleMenuService changeArticleMenuService;
    private final SelectArticleDaysService selectArticleDaysService;
    private final ChangeArticleDistributionService changeArticleDistributionService;
    private final RemoveArticleAlbumService removeArticleAlbumService;

    /**
     * @param createArticleService
     *            記事作成ユースケース
     * @param updateArticleService
     *            記事更新ユースケース
     * @param deleteArticleService
     *            記事削除ユースケース
     * @param publishArticleService
     *            記事公開ユースケース
     * @param unpublishArticleService
     *            記事非公開化ユースケース
     * @param setArticleAlbumService
     *            記事へのAlbum参照設定ユースケース
     * @param removeArticleAlbumService
     *            記事のAlbum参照解除ユースケース
     * @param changeArticleMenuService
     *            お品書きの掲載変更
     * @param selectArticleDaysService
     *            記事に載せる日程の変更
     * @param changeArticleDistributionService
     *            頒布機会への参照変更
     */
    public ArticleCommandResource(
            CreateArticleService createArticleService,
            UpdateArticleService updateArticleService,
            DeleteArticleService deleteArticleService,
            PublishArticleService publishArticleService,
            UnpublishArticleService unpublishArticleService,
            SetArticleAlbumService setArticleAlbumService,
            RemoveArticleAlbumService removeArticleAlbumService,
            ChangeArticleDistributionService changeArticleDistributionService,
            ChangeArticleMenuService changeArticleMenuService,
            SelectArticleDaysService selectArticleDaysService) {
        this.changeArticleMenuService = changeArticleMenuService;
        this.selectArticleDaysService = selectArticleDaysService;
        this.changeArticleDistributionService = changeArticleDistributionService;
        this.createArticleService = createArticleService;
        this.updateArticleService = updateArticleService;
        this.deleteArticleService = deleteArticleService;
        this.publishArticleService = publishArticleService;
        this.unpublishArticleService = unpublishArticleService;
        this.setArticleAlbumService = setArticleAlbumService;
        this.removeArticleAlbumService = removeArticleAlbumService;
    }

    /**
     * 記事を作成します。
     *
     * @param request
     *            記事作成リクエスト
     * @return 201 Created、作成した記事の位置、作成結果
     */
    @POST
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    @CreatesResource
    @Executes(CreateArticleService.class)
    public Uni<RestResponse<CreateArticleResponse>> create(CreateArticleRequest request) {
        return createArticleService.execute(toInput(request))
                .map(ArticleCommandResource::toResponse)
                .map(article -> CreatedResponses.at(locationOf(article.articleId()), article));
    }

    private static String locationOf(String articleId) {
        return TextEscape.escape(ARTICLE_LOCATION)
                .where("articleId", articleId)
                .compile();
    }

    private static CreateArticleInput toInput(CreateArticleRequest request) {
        return new CreateArticleInput(
                request.articleType(),
                request.title(),
                request.body(),
                request.bodyFormat(),
                request.introShort());
    }

    private static CreateArticleResponse toResponse(CreateArticleOutput output) {
        return new CreateArticleResponse(
                output.articleId(),
                output.articleType(),
                output.title(),
                output.publicFlag());
    }

    /**
     * 記事を更新します（PUT風の全項目置換）。
     *
     * @param id
     *            更新対象の記事ID
     * @param request
     *            記事更新リクエスト
     * @return 200 OK と更新結果
     */
    @PUT
    @Path("/{id}")
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(UpdateArticleService.class)
    public Uni<UpdateArticleResponse> update(@PathParam("id") String id, UpdateArticleRequest request) {
        return updateArticleService.execute(toInput(id, request))
                .map(ArticleCommandResource::toResponse);
    }

    private static UpdateArticleInput toInput(String id, UpdateArticleRequest request) {
        return new UpdateArticleInput(
                id,
                request.expectedRevision(),
                request.articleType(),
                request.title(),
                request.body(),
                request.bodyFormat(),
                request.introShort());
    }

    private static UpdateArticleResponse toResponse(UpdateArticleOutput output) {
        return new UpdateArticleResponse(
                output.articleId(),
                output.revision(),
                output.articleType(),
                output.title(),
                output.publicFlag());
    }

    /**
     * 記事を削除します（べき等。対象記事の存在有無を問わず204を返す）。
     *
     * @param id
     *            削除対象の記事ID
     * @return 204 No Content
     */
    @DELETE
    @Path("/{id}")
    @Executes(DeleteArticleService.class)
    public Uni<Void> delete(@PathParam("id") String id) {
        return deleteArticleService.execute(new DeleteArticleInput(id))
                .replaceWithVoid();
    }

    /**
     * 記事を公開します。アルバム記事の場合、参照先アルバムが非公開だと409を返します。
     *
     * @param id
     *            公開対象の記事ID
     * @return 200 OK と公開結果
     */
    @POST
    @Path("/{id}/publish")
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(PublishArticleService.class)
    public Uni<PublishArticleResponse> publish(@PathParam("id") String id) {
        return publishArticleService.execute(new PublishArticleInput(id))
                .map(ArticleCommandResource::toResponse);
    }

    private static PublishArticleResponse toResponse(PublishArticleOutput output) {
        return new PublishArticleResponse(
                output.articleId(),
                output.articleType(),
                output.title(),
                output.publicFlag());
    }

    /**
     * 記事を非公開化します。
     *
     * @param id
     *            非公開化対象の記事ID
     * @return 200 OK と非公開化結果
     */
    @POST
    @Path("/{id}/unpublish")
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(UnpublishArticleService.class)
    public Uni<UnpublishArticleResponse> unpublish(@PathParam("id") String id) {
        return unpublishArticleService.execute(new UnpublishArticleInput(id))
                .map(ArticleCommandResource::toResponse);
    }

    private static UnpublishArticleResponse toResponse(UnpublishArticleOutput output) {
        return new UnpublishArticleResponse(
                output.articleId(),
                output.articleType(),
                output.title(),
                output.publicFlag());
    }

    /**
     * 記事にアルバムを紐付けます（ALBUM種別の記事のみ。公開中の記事には公開済み作品のみ）。
     *
     * <p>
     * 紐付けは記事の世代を進めるため、更新（PUT /articles/{id}）と同じ楽観ロック契約を適用します。
     * {@code expectedRevision} が保存直前の世代と食い違えば409を返します（#323）。
     * </p>
     *
     * @param id
     *            紐付け対象の記事ID
     * @param request
     *            Album参照設定リクエスト
     * @return 200 OK と紐付け結果（紐付け後の世代を含む）
     */
    @PUT
    @Path("/{id}/album")
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(SetArticleAlbumService.class)
    public Uni<SetArticleAlbumResponse> setAlbum(@PathParam("id") String id, SetArticleAlbumRequest request) {
        return setArticleAlbumService.execute(
                new SetArticleAlbumInput(
                        id,
                        request.albumId(),
                        request.expectedRevision()))
                .map(ArticleCommandResource::toResponse);
    }

    /**
     * 記事のアルバム紐付けを解除します（ALBUM種別の記事のみ）。
     *
     * <p>
     * 紐付けを持たない記事・参照が失効している記事に対してもべき等に成功します。参照先アルバムの削除に伴う失効とは別に、
     * 人が明示的に外す操作のため理由は残しません。解除も記事の世代を進めるため、紐付けと同じ楽観ロック契約を 適用します（#323）。
     * </p>
     *
     * @param id
     *            解除対象の記事ID
     * @param expectedRevision
     *            編集を始めた時点の記事の世代（必須）
     * @return 200 OK と解除結果（解除後の世代を含む）
     */
    @DELETE
    @Path("/{id}/album")
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(RemoveArticleAlbumService.class)
    public Uni<RemoveArticleAlbumResponse> removeAlbum(
            @PathParam("id") String id,
            @QueryParam("expectedRevision") Integer expectedRevision) {
        return removeArticleAlbumService.execute(new RemoveArticleAlbumInput(id, expectedRevision))
                .map(ArticleCommandResource::toResponse);
    }

    /**
     * 紹介する作品を末尾に追加します。登録済みなら順序を保ちます。
     *
     * @param id
     *            記事ID
     * @param albumId
     *            対象の作品ID
     * @param expectedRevision
     *            編集を始めた時点の記事の世代（必須）
     * @return 追加後の世代を含む結果
     */
    @PUT
    @Path("/{id}/albums/{albumId}")
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(SetArticleAlbumService.class)
    public Uni<SetArticleAlbumResponse> appendAlbum(
            @PathParam("id") String id,
            @PathParam("albumId") String albumId,
            @Parameter(required = true) @QueryParam("expectedRevision") Integer expectedRevision) {
        return setArticleAlbumService.execute(
                new SetArticleAlbumInput(
                        id,
                        albumId,
                        SetArticleAlbumInput.Operation.APPEND,
                        expectedRevision))
                .map(ArticleCommandResource::toResponse);
    }

    /**
     * 指定した作品だけを外します。失効した参照には削除前の作品IDを指定します。
     *
     * @param id
     *            記事ID
     * @param albumId
     *            対象の作品ID
     * @param expectedRevision
     *            編集を始めた時点の記事の世代（必須）
     * @return 解除後の世代を含む結果
     */
    @DELETE
    @Path("/{id}/albums/{albumId}")
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(RemoveArticleAlbumService.class)
    public Uni<RemoveArticleAlbumResponse> detachAlbum(
            @PathParam("id") String id,
            @PathParam("albumId") String albumId,
            @Parameter(required = true) @QueryParam("expectedRevision") Integer expectedRevision) {
        return removeArticleAlbumService.execute(
                new RemoveArticleAlbumInput(
                        id,
                        Optional.of(albumId),
                        expectedRevision))
                .map(ArticleCommandResource::toResponse);
    }

    private static SetArticleAlbumResponse toResponse(SetArticleAlbumOutput output) {
        return new SetArticleAlbumResponse(
                output.articleId(),
                output.revision(),
                output.articleType(),
                output.albumId(),
                output.title());
    }

    private static RemoveArticleAlbumResponse toResponse(RemoveArticleAlbumOutput output) {
        return new RemoveArticleAlbumResponse(
                output.articleId(),
                output.revision(),
                output.articleType(),
                output.title());
    }

    /**
     * 記事から指定した頒布機会への参照を追加します。
     *
     * @param id
     *            記事ID
     * @param distributionId
     *            頒布機会ID
     * @param expectedRevision
     *            編集を始めた時点の記事の世代
     * @return 操作後の参照と記事の世代
     */
    @PUT
    @Path("/{id}/distributions/{distributionId}")
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(ChangeArticleDistributionService.class)
    public Uni<ChangeArticleDistributionResponse> addDistribution(
            @PathParam("id") String id,
            @PathParam("distributionId") String distributionId,
            @Parameter(required = true) @QueryParam("expectedRevision") Integer expectedRevision) {
        return changeArticleDistributionService.execute(
                new ChangeArticleDistributionInput(
                        id,
                        distributionId,
                        ChangeArticleDistributionInput.Operation.ADD,
                        expectedRevision))
                .map(ArticleCommandResource::toResponse);
    }

    /**
     * 記事から指定した頒布機会への参照を外します。
     *
     * @param id
     *            記事ID
     * @param distributionId
     *            頒布機会ID
     * @param expectedRevision
     *            編集を始めた時点の記事の世代
     * @return 操作後の参照と記事の世代
     */
    @DELETE
    @Path("/{id}/distributions/{distributionId}")
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(ChangeArticleDistributionService.class)
    public Uni<ChangeArticleDistributionResponse> removeDistribution(
            @PathParam("id") String id,
            @PathParam("distributionId") String distributionId,
            @Parameter(required = true) @QueryParam("expectedRevision") Integer expectedRevision) {
        return changeArticleDistributionService.execute(
                new ChangeArticleDistributionInput(
                        id,
                        distributionId,
                        ChangeArticleDistributionInput.Operation.REMOVE,
                        expectedRevision))
                .map(ArticleCommandResource::toResponse);
    }

    private static ChangeArticleDistributionResponse toResponse(ChangeArticleDistributionOutput output) {
        return new ChangeArticleDistributionResponse(
                output.articleId(),
                output.revision(),
                output.distributionIds());
    }

    /** 記事で参照中の1件の頒布機会について、掲載する日程をまとめて置換する。 */
    @PUT
    @Path("/{id}/distributions/{distributionId}/days")
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(SelectArticleDaysService.class)
    public Uni<ChangeArticleDistributionResponse> selectDays(@PathParam("id") String id,
            @PathParam("distributionId") String distributionId, SelectArticleDaysRequest request) {
        return selectArticleDaysService.execute(
                new SelectArticleDaysInput(
                        id,
                        distributionId,
                        request.expectedRevision(),
                        request.dayIds()))
                .map(ArticleCommandResource::toResponse);
    }

    /** お品書きの掲載作品を追加する。 */
    @PUT
    @Path("/{id}/menu/{albumId}")
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(ChangeArticleMenuService.class)
    public Uni<ChangeArticleMenuResponse> addMenuAlbum(
            @PathParam("id") String id,
            @PathParam("albumId") String albumId,
            @Parameter(required = true) @QueryParam("expectedRevision") Integer expectedRevision) {
        return changeArticleMenuService.execute(
                new ChangeArticleMenuInput(
                        id,
                        albumId,
                        true,
                        expectedRevision))
                .map(result -> new ChangeArticleMenuResponse(result.articleId(), result.revision()));
    }

    /** お品書きの掲載作品を解除する。 */
    @DELETE
    @Path("/{id}/menu/{albumId}")
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(ChangeArticleMenuService.class)
    public Uni<ChangeArticleMenuResponse> removeMenuAlbum(
            @PathParam("id") String id,
            @PathParam("albumId") String albumId,
            @Parameter(required = true) @QueryParam("expectedRevision") Integer expectedRevision) {
        return changeArticleMenuService.execute(
                new ChangeArticleMenuInput(
                        id,
                        albumId,
                        false,
                        expectedRevision))
                .map(result -> new ChangeArticleMenuResponse(result.articleId(), result.revision()));
    }
}
