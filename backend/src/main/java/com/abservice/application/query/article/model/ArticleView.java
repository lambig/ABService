package com.abservice.application.query.article.model;

import java.time.Instant;
import java.util.List;
import org.jspecify.annotations.Nullable;

/**
 * 記事詳細の Read Model DTO
 *
 * <p>
 * Query 側（CQRS Read）が {@code infrastructure.persistence.datasource}
 * 経由で取得した記事を、読み取り専用の
 * 表現として保持します。ドメインオブジェクトではなく、照会結果をそのまま外部（presentation）へ渡すための平坦な DTO です。
 * </p>
 *
 * <p>
 * 公開一覧はページ内のタグを別に取得します。管理一覧には含めません。
 * </p>
 *
 * @param articleId
 *            記事ID（ドメインID・UUIDv7形式の文字列）
 * @param revision
 *            編集の世代。記事本体の行の版で、更新要求の {@code expectedRevision} と突き合わせる（DECISIONS
 *            30）。 タグの付け替えは記事の更新ではないためこの値を動かさず、公開・非公開は本体を変えるため進める
 * @param articleType
 *            記事種別（列挙子名）
 * @param albumReferences
 *            失効したものを含む紹介順の作品参照（参照なしなら空）
 * @param title
 *            記事タイトル
 * @param body
 *            記事本文（空文字列は本文なし。nullは持たない）
 * @param bodyFormat
 *            本文のマークアップ形式（列挙子名）
 * @param introShort
 *            一覧表示用のショート紹介文（空文字列は紹介文なし。nullは持たない）
 * @param publishedAt
 *            公開日時（nullable。UTC の {@link Instant}）
 * @param updatedAtBusiness
 *            業務上の更新日時（nullable。UTC の {@link Instant}）
 * @param publicFlag
 *            公開フラグ
 * @param distributionIds
 *            記事が言及する頒布機会のID（管理用、昇順）
 * @param menuAlbums
 *            お品書きの掲載作品
 * @param eventDays
 *            記事で選んだ日程
 * @param tags
 *            記事に付いたタグの一覧。名前の昇順（管理一覧では空）
 */
public record ArticleView(
        String articleId,
        int revision,
        String articleType,
        List<ArticleAlbumReferenceView> albumReferences,
        String title,
        String body,
        String bodyFormat,
        String introShort,
        @Nullable Instant publishedAt,
        @Nullable Instant updatedAtBusiness,
        boolean publicFlag,
        List<String> distributionIds,
        List<ArticleTagView> tags, List<ArticleEventView> eventDays,
        List<ArticleMenuView> menuAlbums) {
}
