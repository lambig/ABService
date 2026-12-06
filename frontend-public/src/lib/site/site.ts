import { listSiteContents, type SiteContent } from '../api/client';

/**
 * サイトの文言（#230）。
 *
 * 文言はリポジトリへ置かず、管理画面から登録したものを引く。未登録のキーは応答に現れないため、利用側は
 * 「その区画を出さない」。
 *
 * 同じページの描画では取得中のPromiseも共有する。次の開発リクエストでは読み直し、
 * ビルド内のページ間共有は公開APIクライアントに任せる。取得失敗は呼出元へ返す。
 */
/* Requestを弱参照し、完了したページの文言を開発プロセスに保持し続けない。 */
const contentsByRequest = new WeakMap<Request, Promise<readonly SiteContent[]>>();
const contents = (request: Request): Promise<readonly SiteContent[]> => {
  const result = contentsByRequest.get(request) ?? listSiteContents();
  contentsByRequest.set(request, result);
  return result;
};

/**
 * 文言が無いときのサイト名。
 *
 * 未設定だとページのタイトルが空になるため、無内容な文字列を1つだけ置く（#230）。実際の名前はデータ側に
 * あり、ここからは読み取れない。
 */
const FALLBACK_SITE_NAME = 'Site';

const contentOf = async (request: Request, key: string): Promise<SiteContent | undefined> =>
  (await contents(request)).find((content) => content.key === key);

/** サイト名。ページのタイトル・ヘッダー・リンクプレビューに使う */
export const siteName = async (request: Request): Promise<string> =>
  (await contentOf(request, 'site.name'))?.content ?? FALLBACK_SITE_NAME;

/** サイトの説明。未登録なら undefined（メタ説明そのものを出さない） */
export const siteDescription = async (request: Request): Promise<string | undefined> =>
  (await contentOf(request, 'site.description'))?.content;

/** トップの紹介文。未登録なら undefined（紹介の区画ごと出さない） */
export const homeIntroduction = async (request: Request): Promise<SiteContent | undefined> =>
  contentOf(request, 'home.introduction');

/**
 * コピーライト表示の主体。未登録なら undefined（フッターの区画ごと出さない）。
 *
 * <p>
 * 持つのは主体だけで、年と記号は画面が組み立てる（#343 で決めた形）。**そのぶん表記の形はコード側に
 * 残る**——運営者が書き換えられるのは誰の権利かであって、記号や語順ではない。
 * </p>
 */
export const copyrightHolder = async (request: Request): Promise<string | undefined> =>
  (await contentOf(request, 'footer.copyright.holder'))?.content;

/**
 * 既定の名義。未登録なら undefined。
 *
 * サイト全体が1つの名義の作品を並べる場のため、既定の名義はどの作品にも同じ値が並ぶ。読み手にとって
 * 情報量が無く、そのぶん臨時ユニットのような例外が目立たなくなる（#348）。
 */
export const defaultArtistName = async (request: Request): Promise<string | undefined> =>
  (await contentOf(request, 'site.artist'))?.content;

/**
 * その作品の名義を画面に出すか。
 *
 * 既定の名義が未登録のときは出す。未登録を「すべて既定」と読むと、名義そのものが画面から消える
 * （#230 の「未設定ならその区画を出さない」は、文言が無いときに区画を出さない話であって、
 * 作品の持つ事実を消してよいという話ではない）。
 */
export const showsArtistName = async (
  request: Request,
  artistDisplayName: string,
): Promise<boolean> => artistDisplayName !== (await defaultArtistName(request));
