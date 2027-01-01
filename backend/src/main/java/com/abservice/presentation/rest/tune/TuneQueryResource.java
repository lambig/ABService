package com.abservice.presentation.rest.tune;
import static com.abservice.lib.Iterables.toList;
import com.abservice.application.query.tune.ListTuneUsagesService;
import com.abservice.presentation.rest.tune.response.TuneUsageResponse;
import java.util.List;
import java.util.Map;

import com.abservice.application.query.Audience;

import com.abservice.application.query.tune.GetTuneQuery;
import com.abservice.application.query.tune.GetTuneResult;
import com.abservice.application.query.tune.GetTuneService;
import com.abservice.application.query.tune.ListTunesQuery;
import com.abservice.application.query.tune.ListTunesResult;
import com.abservice.application.query.tune.ListTunesService;
import com.abservice.application.query.tune.model.TuneView;
import com.abservice.domain.exception.EntityNotFoundException;
import com.abservice.presentation.rest.openapi.Executes;
import com.abservice.presentation.rest.security.SecurityRoles;
import com.abservice.presentation.rest.tune.response.TuneListResponse;
import com.abservice.presentation.rest.tune.response.TuneResponse;
import io.smallrye.mutiny.Uni;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.DefaultValue;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import org.jspecify.annotations.Nullable;

/**
 * チューン集約の Query REST リソース
 *
 * <p>
 * チューンの詳細照会（GET）と一覧照会（GET、ページネーション付き）を受け付ける。照会結果の
 * {@link GetTuneResult.NotFound} は {@link EntityNotFoundException} へ変換し、404 を
 * RFC 9457 Problem Details
 * （{@code application/problem+json}）で返す。下書きも返す管理用の経路なので、
 * 参照も管理者ロール（{@code Authorization: Bearer <APIキー>}）を要求する。
 * </p>
 */
@Path("/api/v1/tunes")
@RolesAllowed(SecurityRoles.ADMIN)
public class TuneQueryResource {

    private static final String ENTITY_NAME = "Tune";

    private final GetTuneService getTuneService;
    private final ListTunesService listTunesService;
    private final ListTuneUsagesService usages;

    /**
     * @param usages
     *            参照元の照会
     * @param getTuneService
     *            チューン詳細照会ユースケース
     * @param listTunesService
     *            チューン一覧照会ユースケース
     */
    public TuneQueryResource(
            GetTuneService getTuneService,
            ListTunesService listTunesService,
            ListTuneUsagesService usages) {
        this.getTuneService = getTuneService;
        this.listTunesService = listTunesService;
        this.usages = usages;
    }

    /**
     * チューン詳細を照会します。
     *
     * @param id
     *            チューンのドメインID
     * @return チューン詳細（未存在時は 404 の Problem Details）
     */
    @GET
    @Path("/{id}")
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(GetTuneService.class)
    public Uni<TuneResponse> get(@PathParam("id") String id) {
        return getTuneService.query(new GetTuneQuery(id))
                .map(result -> toDetail(result, id));
    }

    /** 指定IDを参照する作品と曲順を返す。 */
    @GET
    @Path("/{id}/usages")
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(ListTuneUsagesService.class)
    public Uni<List<TuneUsageResponse>> usages(@PathParam("id") String id) {
        return usages.query(new ListTuneUsagesService.UsagesQuery(id))
                .map(ListTuneUsagesService.UsagesResult::items).map(toList(TuneQueryResource::usage));
    }

    private static TuneUsageResponse usage(ListTuneUsagesService.Usage row) {
        return new TuneUsageResponse(
                row.albumId(),
                row.title(),
                row.published(),
                row.trackNo(),
                row.seq(),
                row.synonymId());
    }

    private static TuneResponse toDetail(GetTuneResult result, String id) {
        return switch (result) {
            case GetTuneResult.Found(var tune) -> toTuneResponse(tune);
            case GetTuneResult.NotFound() -> throw EntityNotFoundException.of(ENTITY_NAME, id);
        };
    }

    private static TuneResponse toTuneResponse(TuneView view) {
        return toTuneResponse(view, Audience.ADMIN);
    }

    private static TuneResponse toTuneResponse(TuneView view, Audience audience) {
        return new TuneResponse(
                view.tuneId(),
                view.published(),
                view.scoreAbc(),
                audience == Audience.ADMIN
                        ? view.revision()
                        : null,
                view.title(),
                view.tuneKind(),
                view.defaultComposerCredit(),
                view.defaultArrangerCredit(),
                view.originalWorkTitle(),
                view.originalWorkCredit(),
                view.tuneType(),
                view.defaultKey(),
                view.defaultTempo(), audience == Audience.ADMIN
                        ? view.synonyms()
                        : Map.of(),
                audience == Audience.ADMIN
                        ? view.unnamed()
                        : null);
    }

    /**
     * チューン一覧を照会します（ページネーション付き）。
     *
     * @param page
     *            ページ番号（0始まり。デフォルト0）
     * @param size
     *            1ページの件数（デフォルト20、最大100）
     * @param sort
     *            並び順のキー（未指定なら登録の新しい順）
     * @param direction
     *            並び順の向き（未指定ならキーごとの既定）
     * @return チューン一覧
     */
    @GET
    @Produces(MediaType.APPLICATION_JSON)
    @Executes(ListTunesService.class)
    public Uni<TuneListResponse> list(
            @QueryParam("page") @DefaultValue("0") int page,
            @QueryParam("size") @DefaultValue("20") int size,
            @QueryParam("sort") @Nullable String sort,
            @QueryParam("direction") @Nullable String direction,
            @QueryParam("title") @Nullable String title) {
        return listTunesService.query(
                new ListTunesQuery(
                        page,
                        size,
                        sort,
                        direction, title, Audience.ADMIN))
                .map(TuneQueryResource::toListResponse);
    }

    static TuneListResponse toListResponse(ListTunesResult result) {
        return toListResponse(result, Audience.ADMIN);
    }

    static TuneListResponse toListResponse(ListTunesResult result, Audience audience) {
        return new TuneListResponse(
                result.items().stream().map(view -> toTuneResponse(view, audience)).toList(),
                result.page(),
                result.size(),
                result.totalElements(),
                result.totalPages());
    }
}
