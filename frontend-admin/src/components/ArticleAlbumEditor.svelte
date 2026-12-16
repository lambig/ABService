<script lang="ts">
  import { Badge } from '$components/ui/badge/index.js';
  import { Button } from '$components/ui/button/index.js';
  import {
    getAlbum,
    removeArticleAlbum,
    searchAlbums,
    appendArticleAlbum,
    type ArticleAlbumReference,
    type AlbumCandidate,
    type ApiResult,
  } from '$lib/api/client';
  import { isStaleRevisionConflict } from '$lib/api/http';
  import { applySessionResult, type AdminSession } from '$lib/session/credentials';

  /**
   * 記事が参照する作品。
   *
   * <p>
   * タグと同じく**本文の保存とは別の経路**で、押した時点で反映される。参照を持てるのは `ALBUM` 種別
   * だけで（DECISIONS 21）、この区画を出すかどうかは画面全体が種別から決める。
   * </p>
   *
   * <p>
   * 未存在・非公開などの判定はバックエンドが返す。画面は候補を並べ、返った結果を扱うだけで、参照できる
   * かどうかを先に判定しない。
   * </p>
   */
  type Props = {
    readonly session: AdminSession;
    /** 対象の記事。まだ作られていなければ null */
    readonly articleId: string | null;
    readonly albumReferences: readonly ArticleAlbumReference[];
    readonly disabled: boolean;
    readonly onBusy: (busy: boolean) => void;
    /**
     * 編集を始めた時点の記事の世代。まだ作られていなければ null。
     *
     * 付け外しは記事そのものを更新するため世代が進む（#323）。`articleId` が非nullのときは必ず持つ
     * （どちらも同じ対象から与えられるため）。
     */
    readonly expectedRevision: number | null;
    /** 鍵が断られたときに画面全体へ渡す。鍵待ちへ戻すかはこの区画では決めない */
    readonly onUnauthorized: (message: string) => void;
    /**
     * 参照の変更を画面全体へ渡す。失効した参照も紹介順に保持する。
     *
     * 付け外し後の記事の世代も渡す。**GETで世代を取り直さない**——応答が返した値をそのまま次の条件にする
     * （#323）。
     */
    readonly onChanged: (references: readonly ArticleAlbumReference[], revision: number) => void;
    /**
     * 付け外しが編集開始時点より後の保存によって断られた（stale revisionの409）ことを画面全体へ渡す。
     *
     * この区画には#287の競合UI（入力を保持し「最新を読み込む」へ導く）が無いため、通常の失敗
     * （鍵切れ・想定外のエラー等）とは分けて親へ委ねる。ALBUM以外の種別への操作を拒む409
     * （BUSINESS_RULE_VIOLATION）はここに含めない——読み直しても解決しないため。
     */
    readonly onConflict: () => void;
  };

  const {
    session,
    articleId,
    albumReferences,
    disabled,
    onBusy,
    expectedRevision,
    onUnauthorized,
    onChanged,
    onConflict,
  }: Props = $props();

  /** 探した結果。探していない状態と、探して0件だった状態を混ぜない */
  type Search =
    | { readonly kind: 'idle' }
    | { readonly kind: 'searching' }
    | { readonly kind: 'found'; readonly items: readonly AlbumCandidate[] }
    | { readonly kind: 'unavailable'; readonly message: string };

  /** 進行中のこと。1つずつしか受け付けない */
  type Operation =
    | { readonly kind: 'idle' }
    | { readonly kind: 'linking' }
    | { readonly kind: 'unlinking' }
    | { readonly kind: 'rejected'; readonly message: string };

  let search = $state<Search>({ kind: 'idle' });
  let operation = $state<Operation>({ kind: 'idle' });
  let keyword = $state('');
  let by = $state('title');

  /** 失敗した結果 */
  type ApiFailure = Exclude<ApiResult<unknown>, { readonly kind: 'ok' }>;

  const failureTextOf = (failure: ApiFailure): string =>
    failure.kind === 'unauthorized'
      ? 'セッションが終了しました。鍵を入力して再認証してください。'
      : failure.message;

  /**
   * 鍵が断られたかどうかで、画面全体へ渡すかを分ける。
   *
   * 鍵が断られたのはこの区画だけの問題ではない。ここへ「やり直す」だけを出して留めると、鍵の入力へ
   * 戻れないまま何度やり直しても断られる。
   */
  const ESCALATE = {
    ok: (): void => undefined,
    unauthorized: (message: string): void => {
      onUnauthorized(message);
    },
    failed: (): void => undefined,
  } satisfies Record<ApiResult<unknown>['kind'], (message: string) => void>;

  const targetOf = (ref: ArticleAlbumReference): string | null => ref.albumId ?? ref.formerAlbumId;
  const linked = (id: string): boolean => albumReferences.some((ref) => targetOf(ref) === id);

  const describeAlbum = async (id: string): Promise<string> => {
    const requestSession = session;
    const result = await getAlbum(requestSession, id);
    const message = result.kind === 'ok' ? '' : failureTextOf(result);
    applySessionResult(requestSession, result, () => {
      ESCALATE[result.kind](message);
    });
    return result.kind === 'ok'
      ? [result.value.title, result.value.catalogNumber].filter(Boolean).join(' · ')
      : id + ' — ' + message;
  };

  const searchWith = async (target: 'title' | 'catalogNumber', word: string): Promise<void> => {
    const requestSession = session;
    search = { kind: 'searching' };

    const result = await searchAlbums(session, target, word);
    return applySessionResult(requestSession, result, () => {
      const message = result.kind === 'ok' ? '' : failureTextOf(result);
      search =
        result.kind === 'ok'
          ? { kind: 'found', items: result.value }
          : { kind: 'unavailable', message };
      ESCALATE[result.kind](message);
    });
  };

  /**
   * 追加・解除した結果を反映する。
   *
   * <p>
   * 成功したときは、応答が返した世代を画面全体へ渡す。**世代を取り直すGETは挟まない**——別の操作が
   * 間に保存していれば、それを黙って追い越すことになる（#323）。
   * </p>
   *
   * <p>
   * stale revisionによる409は、この区画の「断られた」表示に留めず親へ渡す。#287の競合UI
   * （入力を保持し「最新を読み込む」へ導く）に接続するためで、この区画には復帰手段が無い。それ以外の
   * 失敗（鍵切れ・ALBUM以外への操作を拒む409・想定外のエラー）は、理由をこの区画に残す。
   * </p>
   */
  const applyLink = (
    result: ApiResult<{ revision: number }>,
    next: readonly ArticleAlbumReference[],
  ): void => {
    const message = result.kind === 'ok' ? '' : failureTextOf(result);
    const conflict = result.kind !== 'ok' && isStaleRevisionConflict(result);
    operation = [result.kind === 'ok', conflict].some(Boolean)
      ? { kind: 'idle' }
      : { kind: 'rejected', message };
    search = result.kind === 'ok' ? { kind: 'idle' } : search;
    ESCALATE[result.kind](message);

    const notify =
      result.kind === 'ok'
        ? () => {
            onChanged(next, result.value.revision);
          }
        : conflict
          ? onConflict
          : () => undefined;
    notify();
  };

  const linkWith = async (
    id: string,
    revision: number,
    candidate: AlbumCandidate,
  ): Promise<void> => {
    const requestSession = session;
    operation = { kind: 'linking' };

    onBusy(true);
    const result = await appendArticleAlbum(session, id, candidate.albumId, revision);
    onBusy(false);
    return applySessionResult(requestSession, result, () => {
      const ref = {
        albumId: candidate.albumId,
        formerAlbumId: null,
        albumReferenceLostAt: null,
        albumReferenceLostReason: null,
      };
      applyLink(
        result.kind === 'ok' &&
          (result.value as { albumId?: string } | null)?.albumId !== candidate.albumId
          ? invalidResponse
          : checked(result, id, revision),
        [...albumReferences, ref],
      );
    });
  };

  const invalidResponse = {
    kind: 'failed',
    reason: 'invalid-response',
    message: '変更の結果を確認できません。記事を読み直してください。',
  } as const;

  const checked = (
    result: ApiResult<{ articleId: string; revision: number }>,
    id: string,
    revision: number,
  ): ApiResult<{ revision: number }> => {
    const value: { articleId: string; revision: number } | null =
      result.kind === 'ok' ? result.value : null;
    const matches = [
      value?.articleId === id,
      Number.isSafeInteger(value?.revision),
      (value?.revision ?? revision) > revision,
    ].every(Boolean);
    return result.kind !== 'ok' ? result : matches ? result : invalidResponse;
  };

  const unlinkWith = async (id: string, revision: number, target: string): Promise<void> => {
    const requestSession = session;
    operation = { kind: 'unlinking' };
    onBusy(true);
    const result = await removeArticleAlbum(session, id, target, revision);
    onBusy(false);
    return applySessionResult(requestSession, result, () => {
      applyLink(
        checked(result, id, revision),
        albumReferences.filter((ref) => targetOf(ref) !== target),
      );
    });
  };

  const link = (candidate: AlbumCandidate): void => {
    const id = articleId;
    const revision = expectedRevision;
    void (id === null
      ? Promise.resolve()
      : revision === null
        ? Promise.resolve()
        : linkWith(id, revision, candidate));
  };

  const unlink = (target: string | null): void => {
    const id = articleId;
    const revision = expectedRevision;
    void (id === null
      ? Promise.resolve()
      : revision === null
        ? Promise.resolve()
        : target === null
          ? Promise.resolve()
          : unlinkWith(id, revision, target));
  };

  const submitSearch = (event: SubmitEvent): void => {
    event.preventDefault();
    void searchWith(by === 'catalogNumber' ? 'catalogNumber' : 'title', keyword);
  };

  /*
   * NARROWING-IN-TEMPLATE: テンプレートの分岐は型の絞り込みを持ち越せないため、状態から取り出した
   * 値をここで用意する。
   */
  const searchItems = $derived(search.kind === 'found' ? search.items : []);
  const searching = $derived(search.kind === 'searching');
  const searchMessage = $derived(search.kind === 'unavailable' ? search.message : null);

  /** 探して0件だった状態。探していない状態と混ぜない */
  const searchedEmpty = $derived(search.kind === 'found' && search.items.length === 0);
  const rejectedMessage = $derived(operation.kind === 'rejected' ? operation.message : null);

  /** 送信中は次の操作へ入らない */
  const busy = $derived(
    [disabled, operation.kind === 'linking', operation.kind === 'unlinking'].some(Boolean),
  );
  const searchDisabled = $derived([busy, searching, keyword === ''].some(Boolean));
</script>

<section class="space-y-2">
  <h2 class="text-base font-medium">参照する作品</h2>
  <p class="text-muted-foreground text-sm">
    付け外しは押した時点で反映されます（本文の保存とは別の操作です）。
  </p>

  {#if articleId === null}
    <p class="text-muted-foreground text-sm">記事を作成すると、作品を参照できます。</p>
  {:else}
    <ol class="space-y-2">
      {#each albumReferences as ref, index (targetOf(ref))}
        <li class="flex flex-wrap items-center gap-2" data-album="linked">
          <span>{index + 1}.</span>
          {#if ref.albumId === null}
            <Badge variant="secondary">削除済み</Badge>
            <span class="text-sm">{ref.formerAlbumId} · {ref.albumReferenceLostAt}</span>
            <p class="text-sm">本文を確認し、この参照を外してから再公開してください。</p>
          {:else}
            {#await describeAlbum(ref.albumId)}
              <span class="text-sm">読み込み中…</span>
            {:then label}
              <Badge variant="secondary">{label}</Badge>
            {/await}
          {/if}
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onclick={() => {
              unlink(targetOf(ref));
            }}
          >
            参照を外す
          </Button>
        </li>
      {:else}
        <li class="text-muted-foreground text-sm">作品を参照していません。</li>
      {/each}
    </ol>

    <!--
      この区画は本体の保存のフォームの外に置かれる（画面全体がそう組んでいる）。したがってここで
      フォームを持てる。Enter で探せるのは、本体の保存を巻き込まないためでもある。
    -->
    <form class="flex flex-wrap items-center gap-2" onsubmit={submitSearch}>
      <label class="sr-only" for="album-search-by">探す項目</label>
      <select
        id="album-search-by"
        class="border-input bg-background rounded-md border px-3 py-2"
        bind:value={by}
        disabled={busy}
      >
        <option value="title">タイトル</option>
        <option value="catalogNumber">カタログナンバー</option>
      </select>

      <label class="sr-only" for="album-search-keyword">探す語</label>
      <input
        id="album-search-keyword"
        class="border-input bg-background rounded-md border px-3 py-2"
        type="text"
        bind:value={keyword}
        disabled={busy}
      />

      <Button type="submit" size="sm" variant="outline" disabled={searchDisabled}>探す</Button>
    </form>

    {#if searching}
      <p class="text-muted-foreground text-sm">探しています。</p>
    {:else if searchMessage !== null}
      <p class="text-destructive text-sm" role="alert">{searchMessage}</p>
    {:else if searchedEmpty}
      <p class="text-muted-foreground text-sm">見つかりませんでした。</p>
    {:else if searchItems.length > 0}
      <ul class="space-y-1" data-album="candidates">
        {#each searchItems as candidate (candidate.albumId)}
          <li class="flex items-center gap-2">
            <span class="text-sm">{candidate.title}</span>
            <span class="text-muted-foreground text-sm">{candidate.catalogNumber ?? '―'}</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={[busy, linked(candidate.albumId)].some(Boolean)}
              onclick={() => {
                link(candidate);
              }}
            >
              {linked(candidate.albumId) ? '参照中' : '参照する'}
            </Button>
          </li>
        {/each}
      </ul>
    {/if}

    {#if rejectedMessage !== null}
      <p class="text-destructive text-sm" role="alert">{rejectedMessage}</p>
    {/if}
  {/if}
</section>
