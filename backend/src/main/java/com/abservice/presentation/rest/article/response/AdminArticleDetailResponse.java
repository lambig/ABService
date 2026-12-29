package com.abservice.presentation.rest.article.response;

import java.time.Instant;
import java.util.List;
import org.eclipse.microprofile.openapi.annotations.media.DiscriminatorMapping;
import org.eclipse.microprofile.openapi.annotations.media.Schema;
import org.jspecify.annotations.Nullable;

/**
 * 管理向け記事詳細レスポンス（REST の公開出力契約）
 *
 * <p>
 * 管理画面の編集フォームが使う項目をすべて持つ。下書き（{@code publicFlag} が false）とアルバム参照の失効は
 * 編集者が張り直しを判断するための情報であり、ここでだけ返す。
 * </p>
 *
 * <p>
 * 項目名の集合が同一の種別に別の型は与えない。アルバムへの参照を持てるのは {@code ALBUM} だけのため、分かれるのは
 * {@link AdminAlbumArticleDetailResponse} と
 * {@link AdminPlainArticleDetailResponse} の2つになる。
 * </p>
 */
@Schema(oneOf = {AdminAlbumArticleDetailResponse.class,
        AdminPlainArticleDetailResponse.class}, discriminatorProperty = "articleType", discriminatorMapping = {
                @DiscriminatorMapping(value = "ALBUM", schema = AdminAlbumArticleDetailResponse.class),
                @DiscriminatorMapping(value = "NOTE", schema = AdminPlainArticleDetailResponse.class),
                @DiscriminatorMapping(value = "NEWS", schema = AdminPlainArticleDetailResponse.class),
                @DiscriminatorMapping(value = "EVENT", schema = AdminPlainArticleDetailResponse.class),
                @DiscriminatorMapping(value = "OTHER", schema = AdminPlainArticleDetailResponse.class)})
public sealed interface AdminArticleDetailResponse
        permits AdminAlbumArticleDetailResponse, AdminPlainArticleDetailResponse {

    /**
     * 記事ID（UUIDv7形式の文字列）
     *
     * @return 記事ID
     */
    String articleId();

    /**
     * 編集の世代
     *
     * <p>
     * 更新要求（{@code UpdateArticleRequest#expectedRevision}）へそのまま返す値。これが現在の版と違えば 409 に
     * なる（編集を始めた時点より後に別の操作が保存している）。タグの付け替えは記事の更新ではないためこの値を動かさない。
     * 公開・非公開は本体を変えるため進むので、編集の途中で行った画面は保存の前に読み直す（DECISIONS 30）。
     * </p>
     *
     * @return 編集の世代
     */
    int revision();

    /**
     * 記事種別（列挙子名）
     *
     * @return 記事種別
     */
    String articleType();

    /**
     * 記事タイトル
     *
     * @return タイトル
     */
    String title();

    /**
     * 記事本文（空文字列は本文なし。nullは返さない）
     *
     * @return 本文
     */
    String body();

    /**
     * 本文のマークアップ形式（列挙子名）
     *
     * @return マークアップ形式
     */
    String bodyFormat();

    /**
     * 一覧表示用のショート紹介文（空文字列は紹介文なし。nullは返さない）
     *
     * @return ショート紹介文
     */
    String introShort();

    /**
     * 公開日時（nullable。null は下書き。UTC）
     *
     * @return 公開日時
     */
    @Nullable
    Instant publishedAt();

    /**
     * 業務上の更新日時（nullable。UTC）
     *
     * @return 更新日時
     */
    @Nullable
    Instant updatedAtBusiness();

    /**
     * 公開フラグ
     *
     * @return 公開中なら true
     */
    boolean publicFlag();

    /**
     * 記事に付いたタグの一覧（名前の昇順）
     *
     * <p>
     * 管理画面はタグを外す対象を同定するため、名前に加えてタグIDを返す。
     * </p>
     *
     * @return タグの一覧
     */
    List<AdminArticleTagResponse> tags();

    /** お品書きの掲載作品。 */
    List<ArticleMenuItem> menuAlbums();
}
