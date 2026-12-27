import type { RootContent } from 'hast';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';
import remarkDirective from 'remark-directive';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';

import { rehypeRestrictImageSource } from './asset-image.js';
import { remarkDetailsDirective } from './details.js';
import { rehypeUnwrapLinks } from './links.js';

/**
 * 描画の設定。
 *
 * 値の出所は利用側が持つ。パッケージが環境変数を読むと純粋関数でなくなり、ビルド時（公開サイト）と
 * ブラウザ（管理画面のプレビュー）で参照先が変わって「同じ関数」の保証が崩れる。
 */
export type RenderOptions =
  | {
      /** アセットの配信ベースパス（例: `/assets`）。同一 origin の root-relative path を指定する（ルート `/` は不可）。画像の `src` をURL解決後もこの配下に限る */
      readonly assetBasePath: string;
    }
  | {
      /**
       * 通信の無い端末（試聴端末）向け。画像はすべて除き、リンクは文字だけを残す。
       * 画像は配布物に含まれず取得できない。リンクを開くと試聴の画面から離れ、戻る経路が無い。
       */
      readonly offline: true;
    };

/**
 * 許可するタグの一覧。
 *
 * `rehype-sanitize` の既定に `details` / `summary` を加える。既定に無いのは、これらが生HTMLとして
 * 書かれることを想定した一覧だから。ここでは**描画側が組み立てたタグ**を通すために加える。入力の生HTMLは
 * パースしない（`remarkRehype` に `allowDangerousHtml` を渡さず、`rehype-raw` も使わない）ため、
 * 入力から `<details>` が入る経路はない。
 */
const sanitizeSchema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), 'details', 'summary'],
};

const renderer = (options: RenderOptions) => {
  const offline = 'offline' in options;
  return unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkDirective)
    .use(remarkDetailsDirective)
    .use(remarkRehype)
    .use(rehypeSanitize, sanitizeSchema)
    .use(rehypeRestrictImageSource, offline ? undefined : options.assetBasePath)
    /* A boolean option to .use() switches a plugin on or off in unified; register it only when offline instead. */
    .use(offline ? [rehypeUnwrapLinks] : [])
    .use(rehypeStringify);
};

const isHeading = (node: RootContent): boolean =>
  node.type === 'element' && /^h[1-6]$/u.test(node.tagName);

/** 文書直下のプレーンな見出しだけを指定できる。子見出しは節に含め、末尾の脚注は元の位置に残す。 */
const sectionRange = (nodes: readonly RootContent[], heading: string): readonly [number, number] => {
  const start = nodes.findIndex((node) =>
    node.type === 'element' && isHeading(node) && node.children.length === 1 &&
    node.children[0]?.type === 'text' && node.children[0].value === heading,
  );
  const first = nodes[start];
  const end = nodes.findIndex((node, index) =>
    index > start && first?.type === 'element' && node.type === 'element' &&
    [isHeading(node) && node.tagName <= first.tagName, node.tagName === 'section'].some(Boolean),
  );
  return start < 0 ? [nodes.length, nodes.length] : [start, end < 0 ? nodes.length : end];
};

/**
 * 冒頭の説明と、次の見出しから始まる補足を描画する。
 * 文書全体を変換してから最上位の節だけで分けるため、参照リンク・脚注・入れ子を保つ。
 * 最初が見出しの場合は説明を空にし、見出しが無ければ全文を説明にする。
 * @param markdown 入力のMarkdown。
 * @param options アセット等の描画設定。
 * @param separateHeading 補足から独立させる節の見出し。最初の一致だけを対象にする。
 * @returns サニタイズ済みの説明・補足と、指定した節のHTML。
 */
export function renderMarkupParts(
  markdown: string,
  options: RenderOptions,
  separateHeading?: string,
): Readonly<{ lead: string; details: string; section?: string }> {
  const processor = renderer(options);
  const tree = processor.runSync(processor.parse(markdown));
  const boundary = tree.children.findIndex(isHeading);
  const split = boundary === -1 ? tree.children.length : boundary;
  const lead = processor.stringify({ ...tree, children: tree.children.slice(0, split) });
  const rest = tree.children.slice(split);
  const stringify = (children: RootContent[]): string => processor.stringify({ ...tree, children });
  const [start, end] = separateHeading === undefined
    ? [rest.length, rest.length]
    : sectionRange(rest, separateHeading);
  return start === rest.length
    ? { lead, details: stringify(rest) }
    : {
        lead,
        details: stringify([...rest.slice(0, start), ...rest.slice(end)]),
        section: stringify(rest.slice(start, end)),
      };
}

/**
 * Markdown をサニタイズ済みの HTML へ描画する。
 *
 * <p>
 * 公開サイトはビルド時、管理画面のプレビューはブラウザで、同じこの関数を呼ぶ（DECISIONS 24）。同期で
 * 処理するため、Astro のテンプレートでも Svelte のリアクティブ式でもそのまま使える。
 * </p>
 *
 * <p>
 * 通す構文は CommonMark + GFM と、折りたたみのディレクティブ記法（`:::details[ラベル]`）。**生HTMLは
 * 描画の対象にせず、タグもテキストも出力しない**（`remarkRehype` に `allowDangerousHtml` を渡さない
 * ため、html ノードごと落ちる）。落ちるのは生HTMLの部分だけで、前後の Markdown は描画される。
 * **クラスは出力しない**（スタイルは利用側が祖先要素のクラスで当てる。DECISIONS 25）。
 * </p>
 *
 * @param markdown
 *            入力の Markdown
 * @param options
 *            描画の設定
 * @returns サニタイズ済みの HTML 文字列
 */
export function renderMarkup(markdown: string, options: RenderOptions): string {
  return String(renderer(options).processSync(markdown));
}
