<script lang="ts">
  import { onDestroy } from 'svelte';
  import { observedAlbum, outcomeUnknown } from '$lib/api/album-recovery';
  import {
    runAlbumOperation,
    type AlbumOperation,
    type AlbumArticleEffect,
  } from '$lib/api/album-operation';
  import SessionControls from '$components/SessionControls.svelte';
  import ApiKeyForm from '$components/ApiKeyForm.svelte';
  import DestructiveConfirmDialog from '$components/DestructiveConfirmDialog.svelte';
  import { Badge } from '$components/ui/badge/index.js';
  import { Button } from '$components/ui/button/index.js';
  import * as Table from '$components/ui/table/index.js';
  import {
    EMPTY_PAGE,
    availablePageOf,
    isFirstPage,
    isLastPage,
    rangeOf,
  } from '$lib/api/list-page';
  import {
    getAlbum,
    deletionPreconditions,
    listAlbums,
    publishAlbum,
    unpublicationPreconditions,
    type AdminAlbum,
    type AdminAlbumPage,
    type ApiResult,
  } from '$lib/api/client';
  import { applySessionResult, storedSession, type AdminSession } from '$lib/session/credentials';
  import { formatCalendarDate } from '$lib/presentation/format';
  import {
    NEW_ALBUM_PATH,
    editAlbumPath,
    editArticlePath,
    albumAudioPath,
    albumProfilePath,
  } from '$lib/navigation/paths';

  /**
   * 事前確認を要する操作。
   *
   * 削除と非公開化は参照している記事に影響が及ぶ（`docs/ARCHITECTURE.md`）。公開は影響を及ばせない
   * ため、この型に含めず確認を挟まない。
   */
  type DestructiveOperation = AlbumOperation;

  /** 対話に並べる、影響を受けるもの1件 */
  type AffectedRow = { readonly key: string; readonly label: string };

  /**
   * 前提の照会1回を同定する印。
   *
   * 世代（順序）ではなく「いま待っている呼び出しか」の等値判定にだけ使う。順序も単調増加も要らない
   * ため可変のカウンタを持たない。取り消して同じ対象を開き直せば別の呼び出しなので、印は一致しない。
   */
  type AskId = symbol;

  /**
   * 確認の対話の状態。
   *
   * 対象と操作は開いている間ずっと必要なため各枝が持つ。
   *
   * **前提を取得できていない（`unavailable`）と、実行が失敗した（`rejected`）を同じ枝にしない。**
   * 前者のやり直し先は前提の照会、後者は操作の実行で、確定できるかどうかも違う。畳むと、影響範囲を
   * 確認できていない状態から実行へ進める経路ができる。
   *
   * `affected` の null は「まだ分かっていない」、空配列は「取得できて影響が無い」を表す。`message` の
   * null は「失敗していない」を表す。
   */
  type Confirmation =
    | { readonly kind: 'closed' }
    | {
        readonly kind: 'asking';
        readonly album: AdminAlbum;
        readonly operation: DestructiveOperation;
        readonly askId: AskId;
        readonly affected: null;
        readonly message: null;
      }
    | {
        readonly kind: 'unavailable';
        readonly album: AdminAlbum;
        readonly operation: DestructiveOperation;
        readonly affected: null;
        readonly message: string;
      }
    | {
        readonly kind: 'ready';
        readonly album: AdminAlbum;
        readonly operation: DestructiveOperation;
        readonly affected: readonly AffectedRow[];
        readonly message: null;
      }
    | {
        readonly kind: 'running';
        readonly album: AdminAlbum;
        readonly operation: DestructiveOperation;
        readonly affected: readonly AffectedRow[];
        readonly message: null;
      }
    | {
        readonly kind: 'rejected';
        readonly album: AdminAlbum;
        readonly operation: DestructiveOperation;
        readonly affected: readonly AffectedRow[];
        readonly message: string;
      };

  /** 確定できる状態。ここからだけ実行へ進む */
  type Confirmable = Extract<Confirmation, { readonly kind: 'ready' | 'rejected' }>;

  type RecoveryTarget = {
    readonly album: AdminAlbum;
    readonly operation: 'publish' | DestructiveOperation;
    readonly page: number;
  };

  type RecoveryCheck =
    | { readonly kind: 'idle' | 'checking' }
    | { readonly kind: 'failed' | 'observed'; readonly message: string };

  /**
   * 画面の状態。
   *
   * 鍵待ち・読み込み中・一覧・失敗を1つの型で表す。個別の真偽値を並べると、読み込み中でありながら
   * 一覧も出ている、といった表せてはいけない組み合わせが作れてしまう。確認の対話は一覧の中に持たせる
   * （一覧が出ていない状態で確認だけ開いている、という組み合わせを作らない）。
   */
  type View =
    | {
        readonly kind: 'locked';
        readonly message: string | null;
        readonly page: number;
        readonly recovery?: RecoveryTarget;
      }
    | { readonly kind: 'loading' }
    | { readonly kind: 'publishing' }
    | {
        readonly kind: 'unknown';
        readonly session: AdminSession;
        readonly target: RecoveryTarget;
        readonly check: RecoveryCheck;
      }
    | {
        readonly kind: 'ready';
        readonly session: AdminSession;
        readonly page: AdminAlbumPage;
        readonly confirmation: Confirmation;
      }
    /* 鍵を持ったまま失敗した状態。同じ鍵でやり直せるようにするため、ここで抱える */
    | {
        readonly kind: 'failed';
        readonly message: string;
        readonly session: AdminSession;
        readonly page: number;
      };

  let view = $state<View>({ kind: 'locked', message: null, page: 0 });
  /** 一覧の再取得と独立して保持する、直近の成功応答。明示ログアウトと次の実行開始で消す。 */
  let completed = $state<{
    readonly title: string;
    readonly operation: DestructiveOperation;
    readonly articles: readonly AlbumArticleEffect[];
  } | null>(null);
  let activeRequest = $state<AbortController | null>(null);
  const startRequest = (): AbortSignal => {
    activeRequest?.abort();
    activeRequest = new AbortController();
    return activeRequest.signal;
  };
  onDestroy(() => {
    activeRequest?.abort();
  });

  const unknownView = (session: AdminSession, target: RecoveryTarget): View => ({
    kind: 'unknown',
    session,
    target,
    check: { kind: 'idle' },
  });

  const recheck = async (): Promise<void> => {
    const current = view;
    return current.kind === 'unknown' && current.check.kind !== 'checking'
      ? checkWith(current.session, current.target)
      : undefined;
  };

  const checkWith = async (session: AdminSession, target: RecoveryTarget): Promise<void> => {
    const signal = startRequest();
    view = { kind: 'unknown', session, target, check: { kind: 'checking' } };
    const result = await getAlbum(session, target.album.albumId, signal);
    const observation = observedAlbum(result);
    return signal.aborted
      ? undefined
      : applySessionResult(session, result, () => {
          view =
            result.kind === 'unauthorized'
              ? {
                  kind: 'locked',
                  message: failureTextOf(result),
                  page: target.page,
                  recovery: target,
                }
              : {
                  kind: 'unknown',
                  session,
                  target,
                  check:
                    observation === null
                      ? {
                          kind: 'failed',
                          message: failureOf(result) ?? '現在の状態を確認できませんでした。',
                        }
                      : { kind: 'observed', message: observation },
                };
        });
  };

  const returnToList = (): void => {
    const current = view;
    void (current.kind === 'unknown' && current.check.kind === 'observed'
      ? load(current.session, current.target.page)
      : undefined);
  };

  const unlock = (session: AdminSession): void => {
    const current = view;
    void (current.kind === 'locked' && current.recovery !== undefined
      ? checkWith(session, current.recovery)
      : load(session, lockedPage));
  };

  /** 失敗した結果 */
  type ApiFailure = Exclude<ApiResult<unknown>, { readonly kind: 'ok' }>;

  /** 失敗の文言。文言の出所を1つにするため、どの操作の失敗もここを通す */
  const failureTextOf = (failure: ApiFailure): string =>
    failure.kind === 'unauthorized'
      ? 'セッションが終了しました。鍵を入力して再認証してください。'
      : failure.message;

  /** 成功なら null、失敗ならその文言 */
  const failureOf = (result: ApiResult<unknown>): string | null =>
    result.kind === 'ok' ? null : failureTextOf(result);

  const toView = (
    session: AdminSession,
    requested: number,
    result: ApiResult<AdminAlbumPage>,
  ): View =>
    result.kind === 'ok'
      ? { kind: 'ready', session, page: result.value, confirmation: { kind: 'closed' } }
      : result.kind === 'unauthorized'
        ? { kind: 'locked', message: failureTextOf(result), page: requested }
        : { kind: 'failed', message: result.message, session, page: requested };

  /** 削除などでページが範囲外になった場合だけ、存在する最終ページを読み直す。 */
  const applyListOutcome = async (
    session: AdminSession,
    requested: number,
    result: ApiResult<AdminAlbumPage>,
  ): Promise<void> => {
    const available = result.kind === 'ok' ? availablePageOf(result.value) : requested;
    return available === requested
      ? ((view = toView(session, requested, result)), undefined)
      : load(session, available);
  };

  const load = async (session: AdminSession, page: number): Promise<void> => {
    const signal = startRequest();
    view = { kind: 'loading' };

    const result = await listAlbums(session, page, signal);
    return signal.aborted
      ? undefined
      : applySessionResult(session, result, () => applyListOutcome(session, page, result));
  };

  /*
   * 覚えている鍵があれば、そのまま読みにいく。このコンポーネントは client:only で載るため、ここが
   * 動くのはブラウザだけになる（組み立ての時点で sessionStorage を触らない）。
   */
  const resume = async (): Promise<void> => {
    const session = storedSession();
    return session === null ? undefined : load(session, 0);
  };

  void resume();

  /* 同じ鍵でやり直す。到達できないだけの失敗は鍵の正しさとは別のため、入力からやり直させない */
  const retry = (): void => {
    const current = view;
    void (current.kind === 'failed' ? load(current.session, current.page) : Promise.resolve());
  };

  const lock = (): void => {
    activeRequest?.abort();
    completed = null;
    view = { kind: 'locked', message: null, page: 0 };
  };

  /* 確認の対話は一覧の中にあるため、差し替えも一覧の状態を保ったまま行う */
  const withConfirmation = (confirmation: Confirmation): void => {
    const current = view;
    view = current.kind === 'ready' ? { ...current, confirmation } : current;
  };

  const currentConfirmation = (): Confirmation => {
    const current = view;
    return current.kind === 'ready' ? current.confirmation : { kind: 'closed' };
  };

  /** 操作ごとの文言。何を問うているかは操作で変わるため、表で持つ */
  const OPERATION_TEXTS = {
    delete: {
      title: 'この作品を削除しますか',
      description: '削除すると元に戻せません。参照していた記事の参照は失効します。',
      affectedHeading: '影響を受ける記事',
      confirmLabel: '削除する',
    },
    unpublish: {
      title: 'この作品を非公開にしますか',
      description: '非公開にすると、公開サイトから見えなくなります。',
      affectedHeading: '連動して非公開になる記事',
      confirmLabel: '非公開にする',
    },
  } satisfies Record<
    DestructiveOperation,
    {
      readonly title: string;
      readonly description: string;
      readonly affectedHeading: string;
      readonly confirmLabel: string;
    }
  >;

  const toAffectedRow = (article: { readonly articleId: string; readonly title: string }) =>
    ({ key: article.articleId, label: article.title }) satisfies AffectedRow;

  /**
   * 操作ごとの前提の問い合わせ。
   *
   * 返る項目は操作で変わる（削除は失効と非公開化の別、非公開化は連動するものだけ）が、対話が並べるのは
   * 「どれが影響を受けるか」なので、この段で共通の行へ落とす。**どれが影響を受けるかの判定はしない**。
   */
  const ASK_PRECONDITIONS = {
    delete: async (
      session: AdminSession,
      albumId: string,
      signal: AbortSignal,
    ): Promise<ApiResult<readonly AffectedRow[]>> => {
      const result = await deletionPreconditions(session, albumId, signal);
      return result.kind === 'ok' ? { kind: 'ok', value: result.value.map(toAffectedRow) } : result;
    },
    unpublish: async (
      session: AdminSession,
      albumId: string,
      signal: AbortSignal,
    ): Promise<ApiResult<readonly AffectedRow[]>> => {
      const result = await unpublicationPreconditions(session, albumId, signal);
      return result.kind === 'ok' ? { kind: 'ok', value: result.value.map(toAffectedRow) } : result;
    },
  } satisfies Record<
    DestructiveOperation,
    (
      session: AdminSession,
      albumId: string,
      signal: AbortSignal,
    ) => Promise<ApiResult<readonly AffectedRow[]>>
  >;

  const ask = async (album: AdminAlbum, operation: DestructiveOperation): Promise<void> => {
    const current = view;
    return current.kind === 'ready'
      ? askWith(current.session, album, operation, current.page.page)
      : undefined;
  };

  const askWith = async (
    session: AdminSession,
    album: AdminAlbum,
    operation: DestructiveOperation,
    page: number,
  ): Promise<void> => {
    const askId = Symbol('ask');
    const signal = startRequest();
    withConfirmation({ kind: 'asking', album, operation, askId, affected: null, message: null });

    const result = await ASK_PRECONDITIONS[operation](session, album.albumId, signal);
    return signal.aborted
      ? undefined
      : applySessionResult(session, result, () => {
          view =
            result.kind === 'unauthorized'
              ? { kind: 'locked', message: failureTextOf(result), page }
              : view;
          applyAskOutcome(askId, album, operation, result);
        });
  };

  /*
   * STALE-COMPLETION: 対話は問い合わせ中でも閉じられる（返らない応答を待つ間ずっと閉じられないほうが
   * 困る）。閉じた後や別の対象を開いた後に返った応答を捨てるため、呼び出しごとの印で「いま待っている
   * ものか」を見る。作品と操作の一致では足りない——取り消して開き直した2回の照会は、成否も内容も
   * 一致するとは限らないため、古い方が新しい方を上書きし得る。
   */
  const applyAskOutcome = (
    askId: AskId,
    album: AdminAlbum,
    operation: DestructiveOperation,
    result: ApiResult<readonly AffectedRow[]>,
  ): void => {
    const confirmation = currentConfirmation();
    const awaited = confirmation.kind === 'asking' && confirmation.askId === askId;

    withConfirmation(awaited ? askOutcomeOf(album, operation, result) : confirmation);
  };

  const askOutcomeOf = (
    album: AdminAlbum,
    operation: DestructiveOperation,
    result: ApiResult<readonly AffectedRow[]>,
  ): Confirmation =>
    result.kind === 'ok'
      ? { kind: 'ready', album, operation, affected: result.value, message: null }
      : { kind: 'unavailable', album, operation, affected: null, message: failureTextOf(result) };

  /** 確定できる状態からだけ実行へ進む。前提を取得できていない状態からは進めない */
  const CONFIRMABLE_KINDS = ['ready', 'rejected'] as const;

  const confirmableOf = (confirmation: Confirmation): Confirmable | null =>
    CONFIRMABLE_KINDS.some((kind) => kind === confirmation.kind)
      ? (confirmation as Confirmable)
      : null;

  const confirm = async (): Promise<void> => {
    const current = view;
    const confirmable = confirmableOf(currentConfirmation());
    return current.kind === 'ready' && confirmable !== null
      ? runOperation(current.session, confirmable, current.page.page)
      : undefined;
  };

  const runOperation = async (
    session: AdminSession,
    confirmation: Confirmable,
    page: number,
  ): Promise<void> => {
    completed = null;
    withConfirmation({ ...confirmation, kind: 'running', message: null });
    const signal = startRequest();

    const result = await runAlbumOperation(
      confirmation.operation,
      session,
      confirmation.album.albumId,
      signal,
    );
    return signal.aborted
      ? undefined
      : applySessionResult(session, result, () => {
          const failure = failureOf(result);
          completed =
            result.kind === 'ok'
              ? {
                  title: confirmation.album.title,
                  operation: confirmation.operation,
                  articles: result.value,
                }
              : null;

          /* 成功なら一覧を読み直す（`load` が対話を閉じた状態へ戻す）。失敗なら影響一覧を残して再実行させる */
          withConfirmation(
            failure === null
              ? { kind: 'closed' }
              : { ...confirmation, kind: 'rejected', message: failure },
          );
          return outcomeUnknown(result)
            ? ((view = unknownView(session, {
                album: confirmation.album,
                operation: confirmation.operation,
                page,
              })),
              undefined)
            : result.kind === 'unauthorized'
              ? ((view = { kind: 'locked', message: failureTextOf(result), page }), undefined)
              : failure === null
                ? load(session, page)
                : undefined;
        });
  };

  /*
   * 実行中だけ閉じない（送信の結果を受け取る前に閉じると、成否が伝わらない）。問い合わせ中は閉じられる。
   * 遅れて返った照会は `applyAskOutcome` が捨てるため、閉じた対話が開き直すことはない。
   */
  const cancel = (): void => {
    const confirmation = currentConfirmation();
    const pending = confirmation.kind === 'asking' ? activeRequest : null;
    pending?.abort();
    withConfirmation(confirmation.kind === 'running' ? confirmation : { kind: 'closed' });
  };

  /** 取得できていない前提を問い直す。やり直し先が実行ではなく照会である状態からだけ呼ぶ */
  const retryPreconditions = async (): Promise<void> => {
    const confirmation = currentConfirmation();
    return confirmation.kind === 'unavailable'
      ? ask(confirmation.album, confirmation.operation)
      : undefined;
  };

  const publish = async (album: AdminAlbum): Promise<void> => {
    const current = view;
    return current.kind === 'ready' && current.confirmation.kind === 'closed'
      ? publishWith(current.session, album, current.page.page)
      : undefined;
  };

  /* 公開は影響を及ばせないため確認を挟まない。失敗は一覧の失敗として抱える（同じ鍵でやり直せる） */
  const publishWith = async (
    session: AdminSession,
    album: AdminAlbum,
    page: number,
  ): Promise<void> => {
    /* 公開中にページを送ると、完了後の再照会が移動先を上書きするため、実行中の状態に移す。 */
    completed = null;
    view = { kind: 'publishing' };
    const signal = startRequest();
    const result = await publishAlbum(session, album.albumId, signal);
    return signal.aborted
      ? undefined
      : applySessionResult(session, result, () => {
          const failure = failureOf(result);

          view = outcomeUnknown(result)
            ? unknownView(session, { album, operation: 'publish', page })
            : failure === null
              ? { kind: 'loading' }
              : listFailureOf(session, result, failure, page);
          return failure === null ? load(session, page) : undefined;
        });
  };

  const listFailureOf = (
    session: AdminSession,
    result: ApiResult<unknown>,
    failure: string,
    page: number,
  ): View =>
    result.kind === 'unauthorized'
      ? { kind: 'locked', message: failure, page }
      : { kind: 'failed', message: failure, session, page };

  /** 確認・実行中のページ移動を防ぎ、画面にある範囲だけを辿る。 */
  const goTo = (requested: number): void => {
    const current = view;
    void (current.kind === 'ready' &&
    current.confirmation.kind === 'closed' &&
    requested >= 0 &&
    requested < current.page.totalPages
      ? load(current.session, requested)
      : Promise.resolve());
  };

  /*
   * NARROWING-IN-TEMPLATE: テンプレートの分岐は型の絞り込みを持ち越せないため、状態から取り出した
   * 値をここで用意する。テンプレート側で `view.page` と書くと、型情報を使う検査が解決できない。
   */
  const page = $derived<AdminAlbumPage>(view.kind === 'ready' ? view.page : EMPTY_PAGE);
  const albums = $derived(page.items);
  const range = $derived(rangeOf(page));
  const lockedPage = $derived(view.kind === 'locked' ? view.page : 0);
  const lockMessage = $derived(view.kind === 'locked' ? view.message : null);
  const completion = $derived(view.kind === 'locked' ? null : completed);
  const recovery = $derived(view.kind === 'unknown' ? view : null);
  const recoveryMessage = $derived(
    recovery !== null && 'message' in recovery.check ? recovery.check.message : null,
  );
  const recoveryLabel = $derived(
    recovery === null
      ? ''
      : { publish: '公開', unpublish: '非公開化', delete: '削除' }[recovery.target.operation],
  );
  const failureMessage = $derived(view.kind === 'failed' ? view.message : null);
  const confirmation = $derived<Confirmation>(
    view.kind === 'ready' ? view.confirmation : { kind: 'closed' },
  );
  const previousDisabled = $derived(
    [isFirstPage(page), confirmation.kind !== 'closed'].some(Boolean),
  );
  const nextDisabled = $derived([isLastPage(page), confirmation.kind !== 'closed'].some(Boolean));
  const dialogTexts = $derived(
    confirmation.kind === 'closed' ? null : OPERATION_TEXTS[confirmation.operation],
  );

  /** null は「まだ分かっていない」。空配列（影響なし）と混ぜない */
  const dialogAffected = $derived<readonly AffectedRow[] | null>(
    confirmation.kind === 'closed' ? null : confirmation.affected,
  );
  const dialogFailure = $derived(confirmation.kind === 'closed' ? null : confirmation.message);

  /** 影響が分かっていないときに一覧の代わりに出す文言。状態ごとに理由が違う */
  const PENDING_NOTICES = {
    asking: '影響範囲を確認しています。',
    unavailable: '影響範囲を取得できていません。もう一度確認してください。',
    ready: '',
    running: '',
    rejected: '',
  } satisfies Record<Exclude<Confirmation['kind'], 'closed'>, string>;

  const dialogPendingNotice = $derived(
    confirmation.kind === 'closed' ? '' : PENDING_NOTICES[confirmation.kind],
  );

  /** 確定できるのは、前提を取得できている状態だけ */
  const confirmDisabled = $derived(confirmableOf(confirmation) === null);

  /** 実行中だけ取り消しを塞ぐ */
  const cancelDisabled = $derived(confirmation.kind === 'running');
  const dialogRunning = $derived(confirmation.kind === 'running');

  /** 問い直せるのは、やり直し先が照会である状態だけ */
  const dialogRetry = $derived(
    confirmation.kind === 'unavailable' ? () => void retryPreconditions() : null,
  );

  const stateLabel = (album: AdminAlbum): string =>
    album.publishedAt === null ? '下書き' : '公開';
</script>

<SessionControls onLogout={lock} />

{#if completion !== null}
  <section class="mb-6 space-y-3 rounded-md border p-4" aria-label="作品操作の実行結果">
    <p role="status">
      「{completion.title}」を{completion.operation === 'delete' ? '削除' : '非公開に'}しました。
    </p>
    <h2 class="font-medium">実際に影響を受けた記事（{completion.articles.length}件）</h2>
    {#if completion.articles.length === 0}
      <p class="text-muted-foreground">影響を受けた記事はありません。</p>
    {:else}
      <ul class="space-y-2">
        {#each completion.articles as article (article.articleId)}
          <li class="break-words">
            <a class="underline underline-offset-4" href={editArticlePath(article.articleId)}
              >{article.title}</a
            >
            <p class="text-muted-foreground text-sm">{article.description}</p>
          </li>
        {/each}
      </ul>
    {/if}
    <Button
      type="button"
      size="sm"
      variant="outline"
      onclick={() => {
        completed = null;
      }}>実行結果を閉じる</Button
    >
  </section>
{/if}

{#if view.kind === 'locked'}
  <ApiKeyForm message={lockMessage} onSubmit={unlock} />
{:else if recovery !== null}
  <section class="max-w-xl space-y-4" aria-label="操作結果の確認">
    <p role="alert">
      「{recovery.target.album.title}」の{recoveryLabel}結果を確認できませんでした。
    </p>
    <p class="text-muted-foreground">
      サーバーで処理が完了している可能性があります。同じ操作を再送せず、現在の状態を確認してください。
    </p>
    {#if recoveryMessage !== null}
      <p role="status">{recoveryMessage}</p>
    {/if}
    {#if recovery.check.kind === 'checking'}
      <p role="status">現在の状態を確認しています。</p>
    {/if}
    {#if recovery.check.kind === 'observed'}
      <p class="text-muted-foreground">
        これは再照会時点の状態です。元の処理がまだ続いている場合や、別の操作が反映された場合もあります。再操作の前に状態を確かめてください。
      </p>
      <Button type="button" variant="outline" onclick={returnToList}>一覧を読み直す</Button>
    {/if}
    <Button
      type="button"
      disabled={recovery.check.kind === 'checking'}
      onclick={() => void recheck()}>現在の状態を確認</Button
    >
  </section>
{:else if view.kind === 'loading'}
  <p class="text-muted-foreground">読み込んでいます。</p>
{:else if view.kind === 'publishing'}
  <p class="text-muted-foreground" role="status">公開しています。</p>
{:else if failureMessage !== null}
  <div class="max-w-md space-y-4">
    <p class="text-destructive" role="alert">{failureMessage}</p>

    <div class="flex items-center gap-4">
      <Button type="button" onclick={retry}>再試行</Button>
    </div>
  </div>
{:else}
  <div class="space-y-4">
    <div class="flex items-baseline justify-between">
      <p class="text-muted-foreground text-sm">{page.totalElements} 件</p>
      <div class="flex items-center gap-4">
        <a class="text-sm underline underline-offset-4" href={NEW_ALBUM_PATH}>作品を追加する</a>
      </div>
    </div>

    {#if albums.length === 0}
      <p class="text-muted-foreground">登録された作品はありません。</p>
    {:else}
      <Table.Root>
        <Table.Header>
          <Table.Row>
            <Table.Head>タイトル</Table.Head>
            <Table.Head>アーティスト</Table.Head>
            <Table.Head>カタログナンバー</Table.Head>
            <Table.Head>リリース日</Table.Head>
            <Table.Head>状態</Table.Head>
            <Table.Head>操作</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {#each albums as album (album.albumId)}
            <Table.Row>
              <!--
                文言の長い列だけ折り返させ、行数を抑える（#359）。表のセルは既定で折り返さないため、
                長いタイトルが表を横へ押し広げ、右端の操作が画面の外へ出る。折り返しだけを許すと今度は
                1行が何十行にもなり、一覧を目で追えなくなる。**一覧は行を見分ける場**で、全文を読む場
                ではない（全文は編集の画面が持つ）。隠れるのは見た目だけで、文言は要素の中に残る。
                他の列（品番・日付・状態・操作）は短く、折り返すと読みにくくなるため既定のまま。

                幅は指定しない。指定すると表がその幅まで縮まなくなり、折り返さない列（日付・状態・操作）の
                幅と合わせて器を超える——字幅は環境で変わるので、収まるかどうかも環境で変わる。
                折り返せる列が要るだけ縮めば、表は必ず器へ収まる。

                品番も長くなりうる（100文字まで）ため折り返させる。語の切れ目を持たないので、
                どこでも折る（`break-all`）。実際の品番は短く、折れるのは長いものだけ。
              -->
              <Table.Cell class="whitespace-normal">
                <span class="line-clamp-2 break-words">{album.title}</span>
              </Table.Cell>
              <Table.Cell class="whitespace-normal">
                <span class="line-clamp-2 break-words">{album.artistDisplayName}</span>
              </Table.Cell>
              <Table.Cell class="whitespace-normal">
                <span class="line-clamp-2 break-all">{album.catalogNumber ?? '―'}</span>
              </Table.Cell>
              <Table.Cell>{formatCalendarDate(album.releaseDate)}</Table.Cell>
              <Table.Cell>
                <Badge variant={album.publishedAt === null ? 'secondary' : 'default'}>
                  {stateLabel(album)}
                </Badge>
              </Table.Cell>
              <Table.Cell>
                <!--
                  操作ごとに幅を固定する（#345）。公開の切り替えは状態で文言が変わるため、詰めて並べると
                  その右にある削除の位置が行ごとに動く。一覧は同じ操作を縦に目で追う場で、右端が破壊的な
                  操作であるため、位置が動かないことを優先する。
                -->
                <div class="grid grid-cols-[5rem_8rem_auto] items-center gap-2">
                  <div class="flex flex-col gap-2">
                    <a
                      class="text-sm underline underline-offset-4"
                      href={editAlbumPath(album.albumId)}
                    >
                      編集する
                    </a>
                    <a
                      class="text-sm underline underline-offset-4"
                      href={albumProfilePath(album.albumId)}>分類とひとこと</a
                    >
                    <a
                      class="text-sm underline underline-offset-4"
                      href={albumAudioPath(album.albumId)}>試聴用FLAC</a
                    >
                  </div>
                  {#if album.publishedAt === null}
                    <Button size="sm" variant="outline" onclick={() => void publish(album)}>
                      公開する
                    </Button>
                  {:else}
                    <Button
                      size="sm"
                      variant="outline"
                      onclick={() => void ask(album, 'unpublish')}
                    >
                      非公開にする
                    </Button>
                  {/if}
                  <Button size="sm" variant="destructive" onclick={() => void ask(album, 'delete')}>
                    削除する
                  </Button>
                </div>
              </Table.Cell>
            </Table.Row>
          {/each}
        </Table.Body>
      </Table.Root>
      <nav class="flex items-center justify-between" aria-label="作品一覧のページ送り">
        <p class="text-muted-foreground text-sm">{range.first}–{range.last} 件目</p>
        <div class="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={previousDisabled}
            onclick={() => {
              goTo(page.page - 1);
            }}
          >
            前のページ
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={nextDisabled}
            onclick={() => {
              goTo(page.page + 1);
            }}
          >
            次のページ
          </Button>
        </div>
      </nav>
    {/if}
  </div>

  {#if dialogTexts !== null}
    <DestructiveConfirmDialog
      open={confirmation.kind !== 'closed'}
      title={dialogTexts.title}
      description={dialogTexts.description}
      affectedHeading={dialogTexts.affectedHeading}
      confirmLabel={dialogTexts.confirmLabel}
      affected={dialogAffected}
      pendingNotice={dialogPendingNotice}
      {confirmDisabled}
      {cancelDisabled}
      running={dialogRunning}
      failureMessage={dialogFailure}
      onRetry={dialogRetry}
      onConfirm={() => void confirm()}
      onCancel={cancel}
    />
  {/if}
{/if}
