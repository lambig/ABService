import { isCurrentSession, type AdminSession } from '$lib/session/credentials';
import { PUBLIC_API_BASE_URL } from 'astro:env/client';

import type { components } from './schema';
import { requestEmpty, requestJson } from './http';
import type { ApiResult } from './http';
export type { ApiResult } from './http';

type Schemas = components['schemas'];

/** 管理向けアルバム一覧の1件。下書き（`publishedAt` が null）を含む */
export type AdminAlbum = Schemas['AdminAlbumResponse'];

/** 総件数とページ情報を含む管理向けアルバム一覧 */
export type AdminAlbumPage = Schemas['AdminAlbumListResponse'];

/** 管理向けアルバム詳細。編集の初期値として読む */
export type AdminAlbumDetail = Schemas['AdminAlbumDetailResponse'];

/**
 * 作成・更新が送る項目。
 *
 * <p>
 * 作成（`CreateAlbumRequest`）と更新（`UpdateAlbumRequest`）は同じ項目を持つ。画面の入力も同じで、
 * 違うのは経路と、更新が全項目置換であること。片方の型だけを使うと、生成した型が食い違ったときに
 * 検査が通ってしまうため、両方を満たす形として宣言する。
 * </p>
 */
export type AlbumFields = Schemas['UpdateAlbumRequest'] & Schemas['CreateAlbumRequest'];

/** 削除の前提として返る、影響を受ける記事1件 */
export type DeletionAffectedArticle = Schemas['PreconditionAffectedArticle'];

/** 非公開化の前提として返る、連動して非公開になる記事1件 */
export type UnpublicationAffectedArticle = Schemas['CascadeUnpublishedArticle'];

/**
 * 一覧1ページの件数。
 *
 * <p>
 * 記事と作品の一覧はこの単位でページを送る。
 * </p>
 */
const PAGE_SIZE = 50;

/** 本体を持つ要求だけが宣言する媒体型。持たない要求へ付けると、送っていない形を宣言することになる */
const contentTypeOf = (body: unknown): Readonly<Record<string, string>> =>
  body === undefined ? {} : { 'Content-Type': 'application/json' };

const bodyOf = (body: unknown): RequestInit =>
  body === undefined ? {} : { body: JSON.stringify(body) };

const usable = (session: AdminSession): boolean =>
  isCurrentSession(session) && Date.parse(session.expiresAt) > Date.now();

export const request = <T>(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  session: AdminSession,
  body?: unknown,
  signal?: AbortSignal,
): Promise<ApiResult<T>> =>
  usable(session)
    ? requestJson<T>(`${PUBLIC_API_BASE_URL}${path}`, {
        method,
        signal: signal ?? null,
        headers: { Authorization: `Bearer ${session.token}`, ...contentTypeOf(body) },
        ...bodyOf(body),
      })
    : Promise.resolve({ kind: 'unauthorized' });

/**
 * 本体を返さない操作の経路。
 *
 * <p>
 * 204 をそのまま成功として扱い、JSON の読み取りを求めない（#288）。本体を返す操作と同じ経路に
 * まとめると、本体の無い応答を型 `T` に偽装することになる。
 * </p>
 */
export const requestNoContent = (
  method: 'DELETE',
  path: string,
  session: AdminSession,
): Promise<ApiResult<void>> =>
  usable(session)
    ? requestEmpty(`${PUBLIC_API_BASE_URL}${path}`, {
        method,
        headers: { Authorization: `Bearer ${session.token}` },
      })
    : Promise.resolve({ kind: 'unauthorized' });

/** 下書きを含むアルバムを取得する。 */
export const listAlbums = (
  session: AdminSession,
  page = 0,
  signal?: AbortSignal,
): Promise<ApiResult<AdminAlbumPage>> =>
  request<AdminAlbumPage>(
    'GET',
    `/api/v1/admin/albums?page=${String(page)}&size=${String(PAGE_SIZE)}`,
    session,
    undefined,
    signal,
  );

/**
 * 編集する作品を1件引く（下書きを含む）。
 *
 * 公開向けの詳細ではなく管理向けを引く。編集の対象は下書きも含み、公開向けには出ないため。
 */
export const getAlbum = (
  session: AdminSession,
  albumId: string,
  signal?: AbortSignal,
): Promise<ApiResult<AdminAlbumDetail>> =>
  request<AdminAlbumDetail>(
    'GET',
    `/api/v1/admin/albums/${encodeURIComponent(albumId)}`,
    session,
    undefined,
    signal,
  );

/**
 * 作品を作る（下書きとして作られる）。
 *
 * <p>
 * 曲目と外部音源も一緒に送れる口（`with-tracks`）を使う（#391）。作品の子は作品の外に存在できないため、
 * 作るときも1リクエストで揃う。本体だけを作ってから子を足す経路は持たない。
 * </p>
 */
export const createAlbum = (
  session: AdminSession,
  fields: AlbumFields,
): Promise<ApiResult<Schemas['RegisterAlbumWithTracksResponse']>> =>
  withAlbumArtist(session, fields, (resolved) =>
    request<Schemas['RegisterAlbumWithTracksResponse']>(
      'POST',
      '/api/v1/albums/with-tracks',
      session,
      resolved,
    ),
  );

/**
 * 作品を更新する（PUT風の全項目置換）。
 *
 * <p>
 * 曲目と外部音源も置換の対象で、送った配列がそのまま作品の曲目・音源になる（#391）。送らなかった既存の行は
 * 消える。並びは配列の位置が表し、番号は送らない。
 * </p>
 *
 * <p>
 * 編集を始めた時点の世代（`expectedRevision`）を必ず送る。全項目置換のため、これを持たない更新は編集の
 * 間に入った別の保存を消す。世代が古ければ 409 が返る（#287）。
 * </p>
 */
export const updateAlbum = (
  session: AdminSession,
  albumId: string,
  fields: AlbumFields,
  expectedRevision: number,
): Promise<ApiResult<Schemas['UpdateAlbumResponse']>> =>
  withAlbumArtist(session, fields, (resolved) =>
    request<Schemas['UpdateAlbumResponse']>(
      'PUT',
      `/api/v1/albums/${encodeURIComponent(albumId)}`,
      session,
      { ...resolved, expectedRevision, replaceTuneLinks: true },
    ),
  );

/**
 * アップロード先の払い出し。
 *
 * <p>
 * 実体は管理APIを経由せず、ここで返る署名付きURLへ直接送る。`maxBytes` は受け入れる上限だが、画面は
 * これで送る前に断らない——上限もサイズの測り方もバックエンドの検査が持ち、写すと2箇所へ散る。
 * </p>
 */
export type AssetUploadUrl = Schemas['AssetUploadUrlResponse'];

/** 確定したアセット。`url` は公開配信の経路で、作品の `coverImageUrl` と同じ形 */
export type ConfirmedAsset = Schemas['ConfirmAssetUploadResponse'];

/**
 * アップロード先を払い出す。
 *
 * <p>
 * 受け入れる形式の判定はバックエンドが持つ。対応していない `contentType` はここで断られ、鍵も
 * 払い出されない。
 * </p>
 */
export const issueAssetUploadUrl = (
  session: AdminSession,
  contentType: string,
): Promise<ApiResult<AssetUploadUrl>> =>
  request<AssetUploadUrl>('POST', '/api/v1/assets/upload-url', session, { contentType });

/**
 * 送り終えた実体を確定する。
 *
 * <p>
 * 検査（サイズ・形式）はここで走り、通らなかった実体は保管先から破棄される。確定していない鍵は
 * 配信されないため、**確定できた鍵だけを作品へ結び付ける**。
 * </p>
 */
export const confirmAsset = (
  session: AdminSession,
  assetKey: string,
): Promise<ApiResult<ConfirmedAsset>> =>
  request<ConfirmedAsset>(
    'POST',
    `/api/v1/assets/${encodeURIComponent(assetKey)}/confirm`,
    session,
  );

/**
 * 応答の枝から、その操作の前提だけを取り出す。
 *
 * <p>
 * 前提の照会は操作ごとに枝が分かれた1つの応答（`AlbumPreconditionsResponse`）を返す。問い合わせた
 * 操作の枝が埋まっていないのは契約違反のため、失敗として扱う（空として扱うと、影響が無いことと
 * 契約が破れたことを混ぜる）。
 * </p>
 */
const preconditionsBranch = <T>(
  result: ApiResult<Schemas['AlbumPreconditionsResponse']>,
  branch: (response: Schemas['AlbumPreconditionsResponse']) => T | null,
): ApiResult<T> => {
  const value = result.kind === 'ok' ? branch(result.value) : null;

  return result.kind !== 'ok'
    ? result
    : value === null
      ? { kind: 'failed', message: '管理APIの応答に、問い合わせた操作の前提がありません。' }
      : { kind: 'ok', value };
};

const preconditions = (
  session: AdminSession,
  albumId: string,
  operation: 'delete' | 'unpublish',
  signal?: AbortSignal,
): Promise<ApiResult<Schemas['AlbumPreconditionsResponse']>> =>
  request<Schemas['AlbumPreconditionsResponse']>(
    'GET',
    `/api/v1/admin/albums/${encodeURIComponent(albumId)}/preconditions?operation=${operation}`,
    session,
    undefined,
    signal,
  );

/**
 * 削除の前提を問う。返るのは、削除したときに影響を受ける記事。
 *
 * 影響の判定はバックエンドが持つ（`docs/ARCHITECTURE.md`）。画面は返ったものを並べるだけで、
 * 参照元の一覧から「どれが非公開になるか」を組み立て直さない。
 */
export const deletionPreconditions = async (
  session: AdminSession,
  albumId: string,
  signal?: AbortSignal,
): Promise<ApiResult<readonly DeletionAffectedArticle[]>> =>
  preconditionsBranch(
    await preconditions(session, albumId, 'delete', signal),
    (response) => response.deletion?.affectedArticles ?? null,
  );

/** 非公開化の前提を問う。返るのは、連動して非公開になる記事。 */
export const unpublicationPreconditions = async (
  session: AdminSession,
  albumId: string,
  signal?: AbortSignal,
): Promise<ApiResult<readonly UnpublicationAffectedArticle[]>> =>
  preconditionsBranch(
    await preconditions(session, albumId, 'unpublish', signal),
    (response) => response.unpublication?.articlesBecomingUnpublished ?? null,
  );

/** アルバムを削除する。返るのは、実際に影響を受けた記事。 */
export const deleteAlbum = (
  session: AdminSession,
  albumId: string,
  signal?: AbortSignal,
): Promise<ApiResult<Schemas['DeleteAlbumResponse']>> =>
  request<Schemas['DeleteAlbumResponse']>(
    'DELETE',
    `/api/v1/albums/${encodeURIComponent(albumId)}`,
    session,
    undefined,
    signal,
  );

/** アルバムを公開する。 */
export const publishAlbum = (
  session: AdminSession,
  albumId: string,
  signal?: AbortSignal,
): Promise<ApiResult<Schemas['PublishAlbumResponse']>> =>
  request<Schemas['PublishAlbumResponse']>(
    'POST',
    `/api/v1/albums/${encodeURIComponent(albumId)}/publish`,
    session,
    undefined,
    signal,
  );

/** アルバムを非公開へ戻す。返るのは、連動して非公開になった記事。 */
export const unpublishAlbum = (
  session: AdminSession,
  albumId: string,
  signal?: AbortSignal,
): Promise<ApiResult<Schemas['UnpublishAlbumResponse']>> =>
  request<Schemas['UnpublishAlbumResponse']>(
    'POST',
    `/api/v1/albums/${encodeURIComponent(albumId)}/unpublish`,
    session,
    undefined,
    signal,
  );

/** 作品が持つ外部音源1件。読むときは表示順つきで返る */
export type AdminExternalAudio = Schemas['AdminExternalAudioResponse'];

/**
 * 送る側の外部音源1件。
 *
 * <p>
 * 表示順は持たない——並びは配列の位置が表す（#391）。`externalAudioId` を持つ行は既にある音源、持たない行は
 * 新しい音源で、送らなかった既存の音源は消える。
 * </p>
 *
 * <p>
 * 埋め込めるホストかどうかはバックエンドの値オブジェクトが判定し、通らないURLは 400 で返る。同じURLが並びに
 * 2度現れれば 409。**画面は先に判定しない**——許可するホストの一覧を写すと、増減のたびに2箇所を直すことになる。
 * </p>
 */
export type ExternalAudioFields = Schemas['ExternalAudioRequest'];

/**
 * 送る側の曲目1行。
 *
 * <p>
 * トラック番号もチューンの登場順も持たない——並びは配列の位置が表す（#391）。`trackId` を持つ行は既にある
 * トラック、持たない行は新しいトラックで、送らなかった既存のトラックは消える。
 * </p>
 */
export type TrackFields = Schemas['TrackRequest'];

/** 作品が持つ曲目1行。読むときはトラック番号つきで返る */
export type AdminTrack = Schemas['AdminTrackResponse'];

/** サイトの文言1件。キーで引く（#230） */
export type SiteContent = Schemas['SiteContentResponse'];

/**
 * サイトの文言を全件引く。
 *
 * <p>
 * 照会は認証を要さない（公開サイトの組み立てと同じ経路）。認証は画面を開く前のセッション交換で済ませる。
 * この公開照会でサーバー上の失効は検出できず、失効済みなら次の管理操作で再認証に戻る。
 * </p>
 */
export const listSiteContents = async (
  session: AdminSession,
): Promise<ApiResult<readonly SiteContent[]>> => {
  const result = await request<Schemas['SiteContentListResponse']>(
    'GET',
    '/api/v1/site-contents',
    session,
  );

  return result.kind === 'ok' ? { kind: 'ok', value: result.value.items } : result;
};

/** 名義の入力は例外だけ。省略時は保存時点の共通名義を確定し、既存作品の名義を後から変えない。 */
const withAlbumArtist = async <T>(
  session: AdminSession,
  fields: AlbumFields,
  save: (resolved: AlbumFields) => Promise<ApiResult<T>>,
): Promise<ApiResult<T>> => {
  const explicit = (fields.artistDisplayName?.trim() ?? '') !== '';
  const contents = explicit ? null : await listSiteContents(session);
  const artist =
    contents?.kind === 'ok'
      ? (contents.value.find((entry) => entry.key === 'site.artist')?.content.trim() ?? '')
      : '';
  return contents === null
    ? save(fields)
    : contents.kind !== 'ok'
      ? contents
      : artist === ''
        ? {
            kind: 'failed',
            message:
              'サイトの文言で共通のサークル名（site.artist）を設定してください。異なる名義の作品はアーティスト表示名を入力してください。',
          }
        : save({ ...fields, artistDisplayName: artist });
};

/**
 * サイトの文言を登録・更新する（キー単位の upsert）。
 *
 * <p>
 * 同じキーがあれば差し替え、無ければ作る。**世代（`expectedRevision`）を持たない**——文言は「そのキーの
 * 現在の内容」であって履歴を持たず、最後の保存が残る契約のため（作品・記事とはここが違う）。
 * </p>
 */
export const upsertSiteContent = (
  session: AdminSession,
  key: string,
  content: string,
  contentFormat: string,
): Promise<ApiResult<SiteContent>> =>
  request<SiteContent>('PUT', `/api/v1/site-contents/${encodeURIComponent(key)}`, session, {
    content,
    contentFormat,
  });

/** 管理向け記事一覧の1件。下書き（`publicFlag` が false）を含む */
export type AdminArticle = Schemas['AdminArticleResponse'];

/**
 * 管理向け記事詳細。編集の初期値として読む。
 *
 * <p>
 * 種別ごとのサブタイプの合併で、`ALBUM` だけが作品への参照を持つ。編集が扱うのはどの種別にも共通の
 * 項目だけのため、この段では枝を分けない（参照の操作は #309 の別スライス）。
 * </p>
 */
export type AdminArticleDetail = Schemas['AdminArticleDetailResponse'];
export type ArticleAlbumReference = Schemas['AdminArticleAlbumReferenceResponse'];

/**
 * 作成・更新が送る項目。
 *
 * <p>
 * 作成（`CreateArticleRequest`）と更新（`UpdateArticleRequest`）は同じ項目を持ち、違うのは経路と、
 * 更新が全項目置換で編集開始時点の世代を伴うこと。片方の型だけを使うと、生成した型が食い違ったときに
 * 検査が通ってしまうため、両方を満たす形として宣言する。
 * </p>
 */
export type ArticleFields = Schemas['UpdateArticleRequest'] & Schemas['CreateArticleRequest'];

/** 記事タグ1件。名前で同定し、外すときだけ `tagId` を使う（DECISIONS 23） */
export type AdminArticleTag = Schemas['AdminArticleTagResponse'];

/**
 * 記事から参照する作品を探した結果。
 *
 * <p>
 * 下書きを含む（管理向けの一覧を引くため）。参照できるかどうかの判定はバックエンドが持ち、画面は
 * 返った候補を並べるだけ。
 * </p>
 */
export type AlbumCandidate = AdminAlbum;

/**
 * 管理向け記事一覧の1ページ。
 *
 * <p>
 * 応答が返したページ情報（`page` / `size` / `totalElements` / `totalPages`）を落とさず持つ。件数だけを
 * 取り出すと、1ページに収まらない記事へ画面から辿り着けなくなる。
 * </p>
 */
export type AdminArticlePage = Schemas['AdminArticleListResponse'];

/**
 * 記事一覧の並び順。
 *
 * <p>
 * 業務上の更新日時で並べる（`ArticleSortKey` が管理向けに許すキー）。監査列は記録のための列であり、
 * 編集の作業順を表さない。
 * </p>
 */
const ARTICLE_LIST_SORT = 'updatedAtBusiness';

/**
 * 下書きを含む記事の1ページを取得する。
 *
 * @param session このタブの管理セッション
 * @param page 0 始まりのページ番号
 */
export const listArticles = (
  session: AdminSession,
  page: number,
): Promise<ApiResult<AdminArticlePage>> =>
  request<AdminArticlePage>(
    'GET',
    `/api/v1/admin/articles?page=${String(page)}&size=${String(PAGE_SIZE)}&sort=${ARTICLE_LIST_SORT}`,
    session,
  );

/**
 * 編集する記事を1件引く（下書きを含む）。
 *
 * 公開向けの詳細ではなく管理向けを引く。編集の対象は下書きも含み、公開向けには出ないため。
 */
export const getArticle = (
  session: AdminSession,
  articleId: string,
): Promise<ApiResult<AdminArticleDetail>> =>
  request<AdminArticleDetail>(
    'GET',
    `/api/v1/admin/articles/${encodeURIComponent(articleId)}`,
    session,
  );

/**
 * 記事を作る（下書きとして作られる）。
 *
 * <p>
 * 応答は世代を返さない。作った記事をそのまま編集し続けるには、作成の後に管理向け詳細を引き直して
 * 世代を得る（世代を推測すると、最初の保存が別の編集を消しかねない）。
 * </p>
 */
export const createArticle = (
  session: AdminSession,
  fields: ArticleFields,
): Promise<ApiResult<Schemas['CreateArticleResponse']>> =>
  request<Schemas['CreateArticleResponse']>('POST', '/api/v1/articles', session, fields);

/**
 * 記事を更新する（PUT風の全項目置換。公開状態とタグは対象外）。
 *
 * <p>
 * 編集を始めた時点の世代（`expectedRevision`）を必ず送る。全項目置換のため、これを持たない更新は編集の
 * 間に入った別の保存を消す。世代が古ければ 409 が返る（#287）。応答は保存後の世代を返すため、画面に
 * 留まったまま続けて編集できる。
 * </p>
 */
export const updateArticle = (
  session: AdminSession,
  articleId: string,
  fields: ArticleFields,
  expectedRevision: number,
): Promise<ApiResult<Schemas['UpdateArticleResponse']>> =>
  request<Schemas['UpdateArticleResponse']>(
    'PUT',
    `/api/v1/articles/${encodeURIComponent(articleId)}`,
    session,
    { ...fields, expectedRevision },
  );

/** 記事を公開する。 */
export const publishArticle = (
  session: AdminSession,
  articleId: string,
): Promise<ApiResult<Schemas['PublishArticleResponse']>> =>
  request<Schemas['PublishArticleResponse']>(
    'POST',
    `/api/v1/articles/${encodeURIComponent(articleId)}/publish`,
    session,
  );

/** 記事を非公開へ戻す。 */
export const unpublishArticle = (
  session: AdminSession,
  articleId: string,
): Promise<ApiResult<Schemas['UnpublishArticleResponse']>> =>
  request<Schemas['UnpublishArticleResponse']>(
    'POST',
    `/api/v1/articles/${encodeURIComponent(articleId)}/unpublish`,
    session,
  );

/**
 * 記事を削除する。
 *
 * <p>
 * 応答は 204 で本体を持たない。作品の削除は影響を受けた記事を返すが、記事を指す集約は無いため
 * 返すものが無い（DECISIONS 27）。
 * </p>
 */
export const deleteArticle = (session: AdminSession, articleId: string): Promise<ApiResult<void>> =>
  requestNoContent('DELETE', `/api/v1/articles/${encodeURIComponent(articleId)}`, session);

/**
 * 付けられるタグの一覧。
 *
 * <p>
 * 既にある名前を選ばせるために引く。画面が候補を持たないと、同じ意味のタグが表記違いで増える。
 * </p>
 */
export const listArticleTags = async (
  session: AdminSession,
): Promise<ApiResult<readonly AdminArticleTag[]>> => {
  const result = await request<Schemas['AdminArticleTagListResponse']>(
    'GET',
    '/api/v1/admin/article-tags',
    session,
  );

  return result.kind === 'ok' ? { kind: 'ok', value: result.value.items } : result;
};

/**
 * 記事にタグを付ける。
 *
 * <p>
 * 送るのは**名前**で、同じ名前のタグが無ければ作られる（DECISIONS 23）。画面は同名かどうかを判定
 * しない——判定の規則はバックエンドが持ち、写すと2箇所へ散る。
 * </p>
 */
export const addArticleTag = (
  session: AdminSession,
  articleId: string,
  name: string,
): Promise<ApiResult<Schemas['AddArticleTagResponse']>> =>
  request<Schemas['AddArticleTagResponse']>(
    'POST',
    `/api/v1/articles/${encodeURIComponent(articleId)}/tags`,
    session,
    { name },
  );

/**
 * 記事からタグを外す。
 *
 * <p>
 * 外す対象は `tagId` で指す（付けるときは名前だが、外すのは既に付いている1件のため）。応答は 204 で
 * 本体を持たない。
 * </p>
 */
export const removeArticleTag = (
  session: AdminSession,
  articleId: string,
  tagId: string,
): Promise<ApiResult<void>> =>
  requestNoContent(
    'DELETE',
    `/api/v1/articles/${encodeURIComponent(articleId)}/tags/${encodeURIComponent(tagId)}`,
    session,
  );

/** 検索の取得件数。選ぶための候補で、全件を辿るための一覧ではない */
const ALBUM_SEARCH_SIZE = 20;

/**
 * 参照する作品を探す。
 *
 * <p>
 * タイトルとカタログナンバーの両方を同じ語で問い合わせる経路は無いため、入力された語をどちらの絞り込みに
 * 渡すかは呼び出し側が決める（#208）。絞り込みは部分一致で、判定はバックエンドが持つ。
 * </p>
 *
 * @param session このタブの管理セッション
 * @param by 絞り込む項目
 * @param keyword 入力された語
 */
export const searchAlbums = async (
  session: AdminSession,
  by: 'title' | 'catalogNumber',
  keyword: string,
): Promise<ApiResult<readonly AlbumCandidate[]>> => {
  const result = await request<Schemas['AdminAlbumListResponse']>(
    'GET',
    `/api/v1/admin/albums?page=0&size=${String(ALBUM_SEARCH_SIZE)}&${by}=${encodeURIComponent(keyword)}`,
    session,
  );

  return result.kind === 'ok' ? { kind: 'ok', value: result.value.items } : result;
};

/**
 * 記事が紹介する作品を末尾に追加する。
 *
 * <p>
 * 参照を持てるのは `ALBUM` 種別だけで、未存在・非公開などの判定はバックエンドが返す（DECISIONS 21）。
 * 画面は結果を扱うだけで、参照できるかどうかを先に判定しない。
 * </p>
 *
 * <p>
 * 紐付けは記事の世代を進めるため、編集を始めた時点の世代（`expectedRevision`）を送る。世代が古ければ
 * 409 が返る。応答は紐付け後の世代を返すため、GETで取り直さずそのまま次の条件にできる（#323）。
 * </p>
 */
export const appendArticleAlbum = (
  session: AdminSession,
  articleId: string,
  albumId: string,
  expectedRevision: number,
): Promise<ApiResult<Schemas['SetArticleAlbumResponse']>> =>
  request<Schemas['SetArticleAlbumResponse']>(
    'PUT',
    `/api/v1/articles/${encodeURIComponent(articleId)}/albums/${encodeURIComponent(albumId)}?expectedRevision=${String(expectedRevision)}`,
    session,
  );

/**
 * 記事から作品への参照を外す。
 *
 * <p>
 * 解除も記事の世代を進めるため、紐付けと同じ `expectedRevision` 契約を適用する。応答は解除後の世代を
 * 返すため、GETで取り直さずそのまま次の条件にできる（#323）。
 * </p>
 */
export const removeArticleAlbum = (
  session: AdminSession,
  articleId: string,
  albumId: string,
  expectedRevision: number,
): Promise<ApiResult<Schemas['RemoveArticleAlbumResponse']>> =>
  request<Schemas['RemoveArticleAlbumResponse']>(
    'DELETE',
    `/api/v1/articles/${encodeURIComponent(articleId)}/albums/${encodeURIComponent(albumId)}?expectedRevision=${String(expectedRevision)}`,
    session,
  );

/** 機会の条件は変更せず、記事の編集世代を条件に参照だけを変更する。 */
export const changeArticleDistribution = (
  session: AdminSession,
  articleId: string,
  distributionId: string,
  expectedRevision: number,
  method: 'PUT' | 'DELETE',
): Promise<ApiResult<Schemas['ChangeArticleDistributionResponse']>> =>
  request<Schemas['ChangeArticleDistributionResponse']>(
    method,
    `/api/v1/articles/${encodeURIComponent(articleId)}/distributions/${encodeURIComponent(distributionId)}?expectedRevision=${String(expectedRevision)}`,
    session,
  );

/** 空配列は日程の掲載を全て解除する。 */
export const selectArticleDays = (
  session: AdminSession,
  articleId: string,
  distributionId: string,
  expectedRevision: number,
  dayIds: readonly string[],
): Promise<ApiResult<Schemas['ChangeArticleDistributionResponse']>> =>
  request<Schemas['ChangeArticleDistributionResponse']>(
    'PUT',
    `/api/v1/articles/${encodeURIComponent(articleId)}/distributions/${encodeURIComponent(distributionId)}/days`,
    session,
    { expectedRevision, dayIds: [...dayIds] } satisfies Schemas['SelectArticleDaysRequest'],
  );

/** 掲載指定だけを記事の編集世代で更新する。 */
export const changeArticleMenu = (
  session: AdminSession,
  articleId: string,
  albumId: string,
  revision: number,
  method: 'PUT' | 'DELETE',
): Promise<ApiResult<Schemas['ChangeArticleMenuResponse'] | null>> =>
  request<Schemas['ChangeArticleMenuResponse'] | null>(
    method,
    `/api/v1/articles/${encodeURIComponent(articleId)}/menu/${encodeURIComponent(albumId)}?expectedRevision=${String(revision)}`,
    session,
  );
