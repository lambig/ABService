<script lang="ts">
  import { Button } from '$components/ui/button/index.js';
  import { validSupplement } from '$lib/api/article-events';
  import {
    listAlbums,
    getArticle,
    changeArticleMenu,
    type AdminAlbumPage,
    type AdminArticleDetail,
  } from '$lib/api/client';
  import { isStaleRevisionConflict } from '$lib/api/http';
  import { isFirstPage, isLastPage } from '$lib/api/list-page';
  import { applySessionResult, type AdminSession } from '$lib/session/credentials';

  type Props = {
    session: AdminSession;
    articleId: string;
    expectedRevision: number;
    selected: AdminArticleDetail['menuAlbums'];
    disabled: boolean;
    onBusy: (busy: boolean) => void;
    onUnauthorized: (message: string) => void;
    onChanged: (article: AdminArticleDetail) => void;
    onConflict: () => void;
    onUnknown: () => void;
  };
  const {
    session,
    articleId,
    expectedRevision,
    selected,
    disabled,
    onBusy,
    onUnauthorized,
    onChanged,
    onConflict,
    onUnknown,
  }: Props = $props();
  let page = $state<AdminAlbumPage | null>(null);
  let loading = $state(false);
  let message = $state('');
  const expired = (): void => {
    onUnauthorized('鍵を入れ直して、記事を再取得してください。');
  };
  const candidates = $derived(
    page?.items.filter(
      (album) =>
        album.publishedAt !== null && selected.every((item) => item.albumId !== album.albumId),
    ) ?? [],
  );

  const load = async (index: number): Promise<void> => {
    const current = session;
    loading = true;
    message = '';
    const result = await listAlbums(current, index);
    applySessionResult(current, result, () => {
      loading = false;
      page = result.kind === 'ok' ? result.value : null;
      message =
        result.kind === 'failed' ? '作品一覧を取得できません。もう一度お試しください。' : '';
      (result.kind === 'unauthorized' ? expired : undefined)?.();
    });
  };

  const change = async (albumId: string, include: boolean): Promise<void> => {
    const current = session;
    const id = articleId;
    const revision = expectedRevision;
    message = '';
    onBusy(true);
    const result = await changeArticleMenu(
      current,
      id,
      albumId,
      revision,
      include ? 'PUT' : 'DELETE',
    );
    const saved =
      result.kind === 'ok' &&
      result.value?.articleId === id &&
      Number.isSafeInteger(result.value.revision) &&
      result.value.revision > revision
        ? result.value
        : null;
    const check = saved === null ? null : await getArticle(current, id);
    onBusy(false);
    applySessionResult(current, check ?? result, () => {
      const article = check?.kind === 'ok' ? check.value : null;
      const matches =
        validSupplement(article, id) &&
        article.revision === saved?.revision &&
        article.menuAlbums.some((item) => item.albumId === albumId) === include;
      const refused = result.kind === 'failed' && [400, 404, 409].includes(result.status ?? 0);
      message = refused ? '掲載の変更ができません。記事と作品の公開状態を確認してください。' : '';
      const finish =
        check?.kind === 'unauthorized'
          ? () => {
              onUnknown();
              expired();
            }
          : result.kind === 'unauthorized'
            ? expired
            : isStaleRevisionConflict(result)
              ? onConflict
              : refused
                ? undefined
                : matches
                  ? () => {
                      onChanged(article);
                    }
                  : onUnknown;
      finish?.();
    });
  };
</script>

<section aria-label="お品書き" class="space-y-3 rounded-md border p-4">
  <h2 class="font-medium">お品書き</h2>
  <p class="text-muted-foreground text-sm">
    このイベントに持ち込む作品を選びます。追加・解除は本文と別にすぐ保存されます。公開中の記事には公開ページの再生成後に反映されます。新譜紹介は変わりません。
  </p>
  <ul aria-label="掲載作品" class="space-y-2">
    {#each selected as item (item.albumId)}
      <li class="flex flex-wrap items-center justify-between gap-2">
        <span>{item.title}{item.published ? '' : '（非公開・再公開時に掲載）'}</span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          {disabled}
          aria-label={item.title + 'をお品書きから外す'}
          onclick={() => void change(item.albumId, false)}>外す</Button
        >
      </li>
    {:else}
      <li class="text-muted-foreground text-sm">掲載作品はありません。</li>
    {/each}
  </ul>
  <Button
    type="button"
    variant="outline"
    disabled={[disabled, loading].some(Boolean)}
    onclick={() => void load(0)}>お品書きの作品を選ぶ</Button
  >
  {#if message}<p role="alert">{message}</p>{/if}
  {#if loading}
    <p role="status">作品を読み込んでいます。</p>
  {:else if page !== null}
    <ul aria-label="追加できる公開作品" class="max-h-72 space-y-2 overflow-y-auto">
      {#each candidates as album (album.albumId)}
        <li class="flex flex-wrap items-center justify-between gap-2">
          <span>{album.title} {album.catalogNumber ?? ''}</span>
          <Button
            type="button"
            size="sm"
            {disabled}
            aria-label={album.title + 'をお品書きに追加'}
            onclick={() => void change(album.albumId, true)}>追加</Button
          >
        </li>
      {:else}
        <li>このページに追加できる公開作品はありません。</li>
      {/each}
    </ul>
    {#if page.totalPages > 1}
      <div class="flex items-center gap-2">
        <Button
          type="button"
          disabled={[disabled, isFirstPage(page)].some(Boolean)}
          variant="outline"
          onclick={() => void load((page?.page ?? 0) - 1)}>前の作品</Button
        >
        <span>{page.page + 1} / {page.totalPages}</span>
        <Button
          type="button"
          disabled={[disabled, isLastPage(page)].some(Boolean)}
          variant="outline"
          onclick={() => void load((page?.page ?? 0) + 1)}>次の作品</Button
        >
      </div>
    {/if}
  {/if}
</section>
