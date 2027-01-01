<script lang="ts">
  import { displayTune, trackDraftOf } from '$lib/api/track-form';
  import { onDestroy, untrack } from 'svelte';
  import { PUBLIC_ASSET_BASE_PATH } from 'astro:env/client';
  import {
    connectDemos,
    renderArticle,
    renderArticleCategory,
    renderMenuLinks,
    renderArticleHeader,
    renderArticleBody,
    renderArticleBodyParts,
    renderPageFrame,
    renderSiteNav,
  } from 'abservice-public-presentation';
  import { validSupplement } from '$lib/api/article-events';
  import { Button } from '$components/ui/button/index.js';
  import {
    getAlbum,
    getArticle,
    listSiteContents,
    type AdminAlbumDetail,
    type AdminArticleTag,
    type AdminArticleDetail,
    type ApiResult,
  } from '$lib/api/client';
  import type { ArticleDraft } from '$lib/api/article-form';
  import { applySessionResult, type AdminSession } from '$lib/session/credentials';
  import { ARTICLE_PREVIEW_PATH } from '$lib/navigation/paths';

  /** 入力欄の隣で公開時の体裁を確認する。入力の描画と関連情報の取得を分ける。 */
  type Props = Readonly<{
    session: AdminSession;
    draft: ArticleDraft;
    previewTarget: (manual: boolean) => string | null;
    onRefresh: (article: AdminArticleDetail) => 'applied' | 'stale';
    menuAlbums?: AdminArticleDetail['menuAlbums'];
    events?: AdminArticleDetail['eventDetails'];
    tags: readonly AdminArticleTag[];
    albumIds: readonly string[];
    publishedAt: string | null;
    onUnauthorized: () => void;
  }>;
  const {
    session,
    draft,
    previewTarget,
    onRefresh,
    events = [],
    menuAlbums = [],
    tags,
    albumIds,
    publishedAt,
    onUnauthorized,
  }: Props = $props();
  type View =
    | { readonly kind: 'loading' }
    | { readonly kind: 'failed'; readonly message: string }
    | {
        readonly kind: 'ready';
        readonly stale: boolean;
        readonly name: string;
        readonly copyrightHolder: string | null;
        readonly albums: readonly AdminAlbumDetail[];
        readonly missing: readonly string[];
        readonly defaultArtistName: string | null;
      };
  let view = $state<View>({ kind: 'loading' });
  /** 別の版の日程は本文・見出しの再描画でも使わない。 */
  const visibleEvents = $derived(view.kind === 'ready' && view.stale ? [] : events);
  const missingIds = $derived(view.kind === 'ready' ? view.missing : []);
  let generation = $state(0);
  let frameDocument = $state.raw<Document | null>(null);
  onDestroy(() => {
    generation += 1;
  });

  const load = async (
    currentSession: AdminSession,
    currentAlbumIds: readonly string[],
    manual = false,
  ): Promise<void> => {
    generation += 1;
    const request = generation;
    const refreshId = previewTarget(manual);
    frameDocument = null;
    view = { kind: 'loading' };
    const [site, albums, article] = await Promise.all([
      listSiteContents(currentSession),
      Promise.all(currentAlbumIds.map((id) => getAlbum(currentSession, id))),
      refreshId === null ? null : getArticle(currentSession, refreshId),
    ]);
    const result: ApiResult<unknown> =
      article?.kind === 'unauthorized'
        ? article
        : (albums.find((item) => item.kind === 'unauthorized') ?? site);
    const loaded = albums.flatMap((item) => (item.kind === 'ok' ? [item.value] : []));
    const missing = currentAlbumIds.filter((_id, index) => {
      const item = albums[index];
      return item?.kind === 'failed' && item.status === 404;
    });
    return request !== generation
      ? undefined
      : applySessionResult(currentSession, result, () => {
          const refreshed =
            article?.kind === 'ok' &&
            refreshId !== null &&
            validSupplement(article.value, refreshId)
              ? article.value
              : null;
          const stale = refreshed !== null && onRefresh(refreshed) === 'stale';
          view =
            [article === null, refreshed !== null].some(Boolean) &&
            site.kind === 'ok' &&
            loaded.length + missing.length === currentAlbumIds.length
              ? {
                  kind: 'ready',
                  stale,
                  name: site.value.find((item) => item.key === 'site.name')?.content ?? 'Site',
                  copyrightHolder:
                    site.value.find((item) => item.key === 'footer.copyright.holder')?.content ??
                    null,
                  albums: loaded,
                  missing,
                  defaultArtistName:
                    site.value.find((item) => item.key === 'site.artist')?.content ?? null,
                }
              : {
                  kind: 'failed',
                  message: 'プレビューに必要な情報を読み込めませんでした。もう一度お試しください。',
                };
          [result]
            .filter((value) => value.kind === 'unauthorized')
            .forEach(() => {
              onUnauthorized();
            });
        });
  };
  $effect(() => {
    const currentSession = session;
    const currentAlbumIds = albumIds;
    untrack(() => {
      void load(currentSession, currentAlbumIds);
    });
  });

  /** 作品の取得結果が変わるときだけ全体を描画し、入力中に試聴を再起動しない。 */
  $effect(() => {
    const document = frameDocument;
    const context = view;
    untrack(() => {
      const container = document?.getElementById('article-preview');
      /* eslint-disable functional/immutable-data -- ブラウザ境界: 共有描画済みHTMLを静的なプレビュー文書へ渡す。 */
      void (container != null && context.kind === 'ready'
        ? (container.innerHTML = renderPageFrame(
            {
              name: context.name,
              copyrightHolder: context.copyrightHolder,
              year: new Date().getFullYear(),
              isHome: false,
            },
            renderArticle(
              {
                ...draft,
                events: visibleEvents,
                menuAlbums: context.stale ? [] : menuAlbums,
                publishedAt,
                tags: tags.map((tag) => tag.name),
                albums: context.albums.map((album) => ({
                  ...album,
                  tracks: album.tracks.map((track) => ({
                    ...track,
                    title: track.displayTitle,
                    tunes: trackDraftOf(track).tunes.map((row, index) => ({
                      ...displayTune(row),
                      publishedTuneId: track.tunes[index]?.publishedTuneId ?? null,
                      seq: index + 1,
                      linkUrl: row.linkUrl === '' ? null : row.linkUrl,
                    })),
                  })),
                })),
              },
              PUBLIC_ASSET_BASE_PATH,
              context.defaultArtistName,
            ),
            renderSiteNav(),
          ))
        : undefined);
      /* eslint-enable functional/immutable-data -- 全体のDOM反映はここまで。 */
      container?.querySelectorAll('[data-public-album]').forEach(connectDemos);
    });
  });
  /** 種別・見出し・本文だけを更新し、同じ作品のプレイヤーとスクロール位置を保持する。 */
  $effect(() => {
    const parts = renderArticleBodyParts(
      draft,
      PUBLIC_ASSET_BASE_PATH,
      view.kind === 'ready' ? view.albums.length : 0,
    );
    const regions = [
      ['[data-article-category]', renderArticleCategory(draft.articleType)],
      [
        '[data-article-header]',
        renderArticleHeader({
          ...draft,
          events: visibleEvents,
          publishedAt,
          tags: tags.map((tag) => tag.name),
        }),
      ],
      [
        '[data-article-body]',
        view.kind === 'ready' && view.albums.length === 0
          ? renderArticleBody(draft, PUBLIC_ASSET_BASE_PATH)
          : parts.lead,
      ],
      ['[data-article-details]', parts.details],
      ['[data-article-menu]', parts.section],
      [
        '[data-menu-links]',
        renderMenuLinks(draft.articleType, view.kind === 'ready' && view.stale ? [] : menuAlbums),
      ],
    ] as const;
    regions.forEach(([selector, html]) => {
      const container = frameDocument?.querySelector(selector);
      /* eslint-disable functional/immutable-data -- ブラウザ境界: 共有サニタイザーの出力だけを更新する。 */
      void (container != null && container.innerHTML !== html
        ? (container.innerHTML = html)
        : undefined);
      /* eslint-enable functional/immutable-data -- 入力領域のDOM反映はここまで。 */
    });
  });
  const loaded = (event: Event): void => {
    const document = (event.currentTarget as HTMLIFrameElement).contentDocument;
    const container = document?.getElementById('article-preview');
    frameDocument = document;
    view =
      container == null
        ? {
            kind: 'failed',
            message: 'プレビューの画面を読み込めませんでした。もう一度お試しください。',
          }
        : view;
    /* 外部CSSが遅れても初期描画を止めないよう、フレームのload後に書体を取得する。 */
    const fonts = document?.createElement('link');
    fonts?.setAttribute('rel', 'stylesheet');
    fonts?.setAttribute(
      'href',
      'https://fonts.googleapis.com/css2?family=Klee+One:wght@400;600&display=swap',
    );
    void (container != null && fonts != null ? document?.head.appendChild(fonts) : undefined);
    const stopNavigation = (event: Event): void => {
      const element = event.target as Element | null;
      [element]
        .filter((value) => value?.closest('a') != null)
        .forEach(() => {
          event.preventDefault();
        });
    };
    document?.addEventListener('click', stopNavigation);
    document?.addEventListener('auxclick', stopNavigation);
  };
</script>

<section class="min-w-0 space-y-2 lg:sticky lg:top-6" aria-label="公開レイアウトのプレビュー">
  <h2 class="text-base font-medium">公開レイアウトのプレビュー</h2>
  <p class="text-muted-foreground text-sm">
    入力内容を表示しています。保存・公開は行いません。リンク先への移動はできません。
  </p>
  {#if publishedAt === null}<p class="text-muted-foreground text-sm">
      未公開のため公開日は表示しません。
    </p>{/if}
  {#if view.kind === 'loading'}
    <p role="status">プレビューを準備しています。</p>
  {:else if view.kind === 'failed'}
    <p role="alert">{view.message}</p>
    <Button type="button" variant="outline" onclick={() => void load(session, albumIds, true)}
      >再試行</Button
    >
  {:else}
    {#if view.stale}
      <p role="alert" class="text-destructive text-sm">
        記事の版が変わったか、掲載日の選択を確認できないため、日程を非表示にしています。未保存の入力を控え、記事を読み直してください。
      </p>
    {/if}
    {#if missingIds.length > 0}
      <p role="alert" class="text-destructive text-sm">
        見つからない作品（{missingIds.join(
          '、',
        )}）を除いて表示しています。入力は保持しています。記事を読み直す前に、未保存の本文を控えてください。
      </p>
    {/if}
    <Button type="button" variant="outline" onclick={() => void load(session, albumIds, true)}
      >関連情報を更新</Button
    >
    <iframe
      title="公開記事のプレビュー"
      class="h-[70vh] w-full border"
      src={ARTICLE_PREVIEW_PATH}
      sandbox="allow-same-origin allow-scripts"
      referrerpolicy="no-referrer"
      onload={loaded}
    ></iframe>
  {/if}
</section>
