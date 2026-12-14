<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { listEvents, type EventPage } from '$lib/api/events';
  import EditorRecovery from '$components/EditorRecovery.svelte';
  import {
    distributionRecoveryValues,
    type DistributionLineEdit,
    type DistributionRecoveryValues,
  } from '$lib/editor/distribution-recovery';
  import type { RecoveryHandle, RecoverySnapshot } from '$lib/editor/editor-recovery';
  import ApiKeyForm from '$components/ApiKeyForm.svelte';
  import SessionControls from '$components/SessionControls.svelte';
  import ConfirmDialog from '$components/ConfirmDialog.svelte';
  import DistributionLineFields from '$components/DistributionLineFields.svelte';
  import { Button } from '$components/ui/button/index.js';
  import { searchAlbums, type AlbumCandidate, type ApiResult } from '$lib/api/client';
  import {
    addDistributionLine,
    createDistribution,
    deleteDistributionLine,
    DISTRIBUTION_STATUS,
    distributionFailureText,
    getDistribution,
    transitionDistribution,
    changeDistributionEvent,
    updateDistributionContext,
    updateDistributionLine,
    type DistributionContext,
    type DistributionDetail,
    type DistributionLine,
  } from '$lib/api/distributions';
  import {
    contextOf,
    EMPTY_DISTRIBUTION_CONTEXT,
    lineDraftOf,
    lineFieldsOf,
    priceInputError,
    priceLabel,
    type LineDraft,
  } from '$lib/api/distribution-form';
  import { isStaleRevisionConflict } from '$lib/api/http';
  import { applySessionResult, storedSession, type AdminSession } from '$lib/session/credentials';
  import { DISTRIBUTION_LIST_PATH, editDistributionPath } from '$lib/navigation/paths';

  const { mode }: { readonly mode: 'new' | 'edit' } = $props();
  let requestedId = $state<string | null>(
    untrack(() =>
      mode === 'edit' ? new URLSearchParams(location.search).get('distributionId') : null,
    ),
  );
  type Confirmation =
    | { readonly kind: 'event'; readonly event: EventPage['items'][number] | null }
    | { readonly kind: 'reload' | 'cancel' }
    | { readonly kind: 'delete'; readonly line: DistributionLine };
  let session = $state<AdminSession | null>(null);
  let detail = $state<DistributionDetail | null>(null);
  let context = $state<DistributionContext>(EMPTY_DISTRIBUTION_CONTEXT);
  let lineEdit = $state<DistributionLineEdit | null>(null);
  let recoveryHandle = $state<RecoveryHandle | undefined>();
  let recoveryGeneration = $state(0);
  let recoveryChoice = $state<'ready' | 'pending'>('ready');
  let continuedRecovery = $state(false);
  let createResultUnverified = $state(false);
  let editorActive = $state(true);
  onDestroy(() => {
    editorActive = false;
  });
  /** 離れた画面の応答で、現在のURLや復元した入力の退避を変更しない。 */
  const applyEditorResult = <T,>(
    current: AdminSession,
    result: ApiResult<T>,
    apply: () => void,
  ): void => {
    const update = editorActive
      ? () => {
          applySessionResult(current, result, apply);
        }
      : () => undefined;
    update();
  };
  let activity = $state<'idle' | 'loading' | 'saving' | 'searching'>('idle');
  let ready = $state(untrack(() => mode === 'new'));
  let message = $state<string | null>(null);
  let notice = $state<string | null>(null);
  let recovery = $state<'none' | 'conflict' | 'uncertain'>('none');
  let confirmation = $state<Confirmation | null>(null);
  let events = $state<EventPage | null>(null);
  let keyword = $state('');
  let candidates = $state<readonly AlbumCandidate[] | null>(null);

  const busy = $derived(activity !== 'idle');
  const cancelled = $derived(detail?.status === 'CANCELLED');
  const contextDirty = $derived(
    JSON.stringify(context) !==
      JSON.stringify(detail === null ? EMPTY_DISTRIBUTION_CONTEXT : contextOf(detail)),
  );
  const blocked = $derived(
    [busy, session === null, recovery !== 'none', cancelled, recoveryChoice === 'pending'].some(
      Boolean,
    ),
  );
  const otherBlocked = $derived([blocked, contextDirty, lineEdit !== null].some(Boolean));
  const contextDisabled = $derived([blocked, lineEdit !== null].some(Boolean));

  const acceptDetail = (value: DistributionDetail): void => {
    recoveryHandle?.clear();
    recoveryGeneration += 1;
    continuedRecovery = false;
    detail = value;
    requestedId = value.id;
    context = contextOf(value);
    lineEdit = null;
    ready = true;
    recovery = 'none';
    createResultUnverified = false;
    events = null;
    candidates = null;
    message = null;
  };
  const failure = (result: Exclude<ApiResult<unknown>, { kind: 'ok' }>): void => {
    message = distributionFailureText(result);
    continuedRecovery = result.kind === 'unauthorized';
    session = result.kind === 'unauthorized' ? null : session;
  };
  const load = async (current: AdminSession, id: string): Promise<void> => {
    activity = 'loading';
    const result = await getDistribution(current, id);
    applyEditorResult(current, result, () => {
      activity = 'idle';
      const apply =
        result.kind === 'ok'
          ? () => {
              acceptDetail(result.value);
            }
          : () => {
              failure(result);
            };
      apply();
    });
  };
  const acceptSession = (current: AdminSession): void => {
    session = current;
    message = null;
    void (ready
      ? Promise.resolve()
      : requestedId === null
        ? ((message = '頒布機会が指定されていません。'), Promise.resolve())
        : load(current, requestedId));
  };
  const initial = storedSession();
  const resume =
    initial === null
      ? () => undefined
      : () => {
          acceptSession(initial);
        };
  resume();

  /** 保存結果が不明な場合も自動再送せず、現在の状態の照会へ進む。 */
  const save = async (
    current: AdminSession,
    action: () => Promise<ApiResult<DistributionDetail>>,
  ): Promise<void> => {
    activity = 'saving';
    createResultUnverified = detail === null;
    message = null;
    notice = null;
    confirmation = null;
    const result = await action();
    applyEditorResult(current, result, () => {
      activity = 'idle';
      const apply =
        result.kind === 'ok'
          ? () => {
              acceptDetail(result.value);
              notice = '保存しました。';
              history.replaceState(null, '', editDistributionPath(result.value.id));
            }
          : () => {
              failure(result);
              recovery = isStaleRevisionConflict(result)
                ? 'conflict'
                : result.kind === 'failed' &&
                    [result.reason !== 'http', (result.status ?? 0) >= 500].some(Boolean)
                  ? 'uncertain'
                  : recovery;
              createResultUnverified = detail === null && recovery === 'uncertain';
            };
      apply();
    });
  };
  const submitContext = (event: SubmitEvent): void => {
    event.preventDefault();
    const current = session;
    const target = detail;
    void (current === null
      ? undefined
      : contextDisabled
        ? undefined
        : save(current, () =>
            target === null
              ? createDistribution(current, context)
              : updateDistributionContext(current, target, context),
          ));
  };
  const loadEvents = async (current: AdminSession, page: number): Promise<void> => {
    activity = 'searching';
    message = null;
    notice = null;
    const result = await listEvents(current, page);
    applyEditorResult(current, result, () => {
      activity = 'idle';
      const apply =
        result.kind === 'ok'
          ? () => {
              events = result.value;
            }
          : () => {
              failure(result);
            };
      apply();
    });
  };
  const browseEvents = (page: number): void => {
    void (session === null ? undefined : otherBlocked ? undefined : loadEvents(session, page));
  };
  const search = async (current: AdminSession): Promise<void> => {
    activity = 'searching';
    message = null;
    const result = await searchAlbums(current, 'title', keyword);
    applyEditorResult(current, result, () => {
      activity = 'idle';
      const apply =
        result.kind === 'ok'
          ? () => {
              candidates = result.value;
            }
          : () => {
              failure(result);
            };
      apply();
    });
  };
  const submitSearch = (event: SubmitEvent): void => {
    event.preventDefault();
    const current = session;
    void (current === null ? undefined : otherBlocked ? undefined : search(current));
  };
  const editLine = (line: DistributionLine): void => {
    lineEdit = {
      id: line.id,
      albumId: line.albumId,
      title: line.albumTitle ?? line.albumId,
      draft: lineDraftOf(line),
    };
    message = null;
  };
  const chooseAlbum = (album: AlbumCandidate): void => {
    lineEdit = {
      id: null,
      albumId: album.albumId,
      title: album.title,
      draft: lineDraftOf({ price: null, acquisitionMethod: null }),
    };
    message = null;
  };
  const changeLine = (draft: LineDraft): void => {
    lineEdit = lineEdit === null ? null : { ...lineEdit, draft };
  };
  const submitLine = (event: SubmitEvent): void => {
    event.preventDefault();
    const current = session;
    const target = detail;
    const edit = lineEdit;
    message = edit === null ? null : priceInputError(edit.draft);
    void (current === null
      ? undefined
      : target === null
        ? undefined
        : edit === null
          ? undefined
          : blocked
            ? undefined
            : message !== null
              ? undefined
              : save(current, () =>
                  edit.id === null
                    ? addDistributionLine(current, target, edit.albumId, lineFieldsOf(edit.draft))
                    : updateDistributionLine(current, target, edit.id, lineFieldsOf(edit.draft)),
                ));
  };
  const transition = (operation: 'confirm' | 'cancel'): void => {
    const current = session;
    const target = detail;
    void (current === null
      ? undefined
      : target === null
        ? undefined
        : otherBlocked
          ? undefined
          : save(current, () => transitionDistribution(current, target, operation)));
  };
  const reload = (): void => {
    const current = session;
    const id = detail?.id ?? requestedId;
    confirmation = null;
    void (current === null ? undefined : id === null ? undefined : load(current, id));
  };
  const confirmAction = (): void => {
    const current = session;
    const target = detail;
    const choice = confirmation;
    const execute =
      choice?.kind === 'reload'
        ? reload
        : choice?.kind === 'event' && current !== null && target !== null
          ? () => {
              void (otherBlocked
                ? undefined
                : save(current, () =>
                    changeDistributionEvent(
                      current,
                      target,
                      choice.event === null ? null : choice.event.id,
                    ),
                  ));
            }
          : choice?.kind === 'cancel'
            ? () => {
                transition('cancel');
              }
            : choice?.kind === 'delete' && current !== null && target !== null
              ? () => {
                  void save(current, () => deleteDistributionLine(current, target, choice.line.id));
                }
              : () => undefined;
    execute();
  };
  const restoreInput = (snapshot: RecoverySnapshot<DistributionRecoveryValues>): void => {
    context = snapshot.values.context;
    lineEdit = snapshot.values.lineEdit;
    createResultUnverified = detail === null && snapshot.values.createResultUnverified;
    recovery = createResultUnverified
      ? 'uncertain'
      : (detail?.revision ?? null) === snapshot.revision
        ? 'none'
        : 'conflict';
    detail = detail === null ? null : { ...detail, revision: snapshot.revision ?? detail.revision };
  };
  const logout = (): void => {
    continuedRecovery = false;
    recoveryGeneration += 1;
    session = null;
    detail = null;
    context = EMPTY_DISTRIBUTION_CONTEXT;
    lineEdit = null;
    events = null;
    candidates = null;
    activity = 'idle';
    ready = requestedId === null;
    recovery = 'none';
    createResultUnverified = false;
    message = null;
    notice = null;
    confirmation = null;
  };
  const FIELDS = [
    { key: 'name', label: '頒布機会名' },
    { key: 'channel', label: '経路' },
    { key: 'distributor', label: '頒布者' },
    { key: 'region', label: '地域' },
  ] as const;
  const DATES = [
    { key: 'startsOn', label: '開始日' },
    { key: 'endsOn', label: '終了日' },
  ] as const;
  const dialogTitle = $derived(
    confirmation?.kind === 'reload'
      ? '最新の内容を読み込む'
      : confirmation?.kind === 'event'
        ? confirmation.event === null
          ? '開催回との関連付けを解除'
          : '開催回を関連付ける'
        : confirmation?.kind === 'cancel'
          ? '頒布機会を取消する'
          : '明細を削除する',
  );
  const dialogDescription = $derived(
    confirmation?.kind === 'reload'
      ? '現在の未保存入力を破棄して、保存済みの最新内容へ置き換えます。'
      : confirmation?.kind === 'event'
        ? confirmation.event === null
          ? `「${detail?.eventName ?? ''}」との関連付けだけを解除します。開催回と頒布条件は残ります。`
          : `「${detail?.name ?? ''}」の開催回を「${confirmation.event.name}」（${confirmation.event.id}）に設定します。参加状態は変わりません。`
        : confirmation?.kind === 'cancel'
          ? '共通条件と明細は残ります。取消後は編集・再確定できません。'
          : `「${confirmation?.kind === 'delete' ? (confirmation.line.albumTitle ?? confirmation.line.albumId) : ''}」の明細と条件を削除します。お品書きの掲載除外とは異なる操作です。`,
  );
</script>

<SessionControls onLogout={logout} />
<a class="text-sm underline" href={DISTRIBUTION_LIST_PATH}>頒布一覧へ</a>
<h1 class="my-4 text-xl font-medium">{detail === null ? '頒布機会を登録' : detail.name}</h1>
{#if session === null}
  <ApiKeyForm {message} onSubmit={acceptSession} />
{/if}
{#if message !== null}<p class="text-destructive my-3 text-sm whitespace-pre-line" role="alert">
    {message}
  </p>{/if}
{#if notice !== null}<p class="my-3 text-sm" role="status">{notice}</p>{/if}
{#if recovery !== 'none'}
  <section class="border-border my-4 space-y-2 rounded-md border p-4" aria-label="保存結果の確認">
    <p>
      {recovery === 'conflict'
        ? '別の更新があります。入力を保持しています。最新の内容を確認してから編集してください。'
        : '保存結果を確認できません。入力を保持しています。再送せず、保存済みの内容を確認してください。'}
    </p>
    {#if [detail !== null, requestedId !== null].some(Boolean)}
      <Button
        type="button"
        disabled={[busy, session === null].some(Boolean)}
        onclick={() => {
          confirmation = { kind: 'reload' };
        }}>最新を読み込む</Button
      >
    {:else}
      <p>頒布一覧で登録結果を確認してください。</p>
    {/if}
  </section>
{/if}
{#if activity === 'loading'}<p role="status">読み込んでいます。</p>{/if}
{#if ready}
  {#if session !== null}
    {#key `${detail?.id ?? 'new'}:${String(recoveryGeneration)}`}
      <EditorRecovery
        bind:this={recoveryHandle}
        identity={{ editor: 'distribution', target: detail?.id ?? null }}
        values={{ context, lineEdit, createResultUnverified }}
        revision={detail?.revision ?? null}
        decode={distributionRecoveryValues}
        continued={continuedRecovery}
        onRestore={restoreInput}
        onPending={(pending: boolean) => {
          recoveryChoice = pending ? 'pending' : 'ready';
        }}
      />
    {/key}
  {/if}
  {#if detail !== null}<p class="my-3">状態: {DISTRIBUTION_STATUS[detail.status]}</p>{/if}
  {#if cancelled}<p class="my-3">取消済みです。共通条件と明細は保持され、編集できません。</p>{/if}
  <form class="my-5 space-y-4" onsubmit={submitContext}>
    <h2 class="text-lg font-medium">共通条件</h2>
    <div class="grid gap-3 sm:grid-cols-2">
      {#each FIELDS as field (field.key)}
        <label class="space-y-1"
          ><span class="block text-sm">{field.label}</span>
          <input
            class="border-input bg-background w-full rounded-md border px-3 py-2"
            type="text"
            required={['name', 'channel'].includes(field.key)}
            value={context[field.key]}
            disabled={contextDisabled}
            oninput={(event) => {
              context = { ...context, [field.key]: event.currentTarget.value };
            }}
          />
        </label>
      {/each}
      {#each DATES as field (field.key)}
        <label class="space-y-1"
          ><span class="block text-sm">{field.label}</span>
          <input
            class="border-input bg-background w-full rounded-md border px-3 py-2"
            type="date"
            value={context[field.key] ?? ''}
            disabled={contextDisabled}
            oninput={(event) => {
              context = {
                ...context,
                [field.key]: event.currentTarget.value === '' ? null : event.currentTarget.value,
              };
            }}
          />
        </label>
      {/each}
    </div>
    <p class="text-muted-foreground text-sm">
      頒布者・地域・期間は任意です。期間は片側だけ、または両側とも未定にできます。催事や記事の登録は不要です。
    </p>
    {#if detail?.status !== 'CANCELLED'}
      <Button type="submit" disabled={contextDisabled}
        >{detail === null ? '草案を登録' : '共通条件を保存'}</Button
      >
    {/if}
  </form>
  {#if detail !== null}
    {#if contextDirty}<p class="my-3 text-sm">
        開催回・明細・状態を変更する前に、共通条件を保存してください。
      </p>{/if}
    <section class="border-border my-6 space-y-3 border-t pt-5" aria-label="関連する開催回">
      <h2 class="text-lg font-medium">関連する開催回</h2>
      {#if detail.eventId === null}
        <p>開催回の指定なし</p>
      {:else}
        <p>
          {detail.eventName}
          <span class="text-muted-foreground text-xs break-all">{detail.eventId}</span>
        </p>
      {/if}
      {#if detail.status !== 'CANCELLED'}
        <p class="text-sm">本人の参加予定がない委託でも、開催回を指定できます。</p>
        <div class="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={otherBlocked}
            onclick={() => {
              browseEvents(0);
            }}>開催回を選ぶ</Button
          >
          {#if detail.eventId !== null}
            <Button
              type="button"
              variant="outline"
              disabled={otherBlocked}
              onclick={() => {
                confirmation = { kind: 'event', event: null };
              }}>関連付けを解除</Button
            >
          {/if}
        </div>
        {#if events !== null}
          {#if events.items.length === 0}<p>登録済みの開催回はありません。</p>{/if}
          <ul class="divide-border divide-y">
            {#each events.items as item (item.id)}
              <li class="flex flex-wrap items-center justify-between gap-2 py-3">
                <div>
                  <p>{item.name}（日程{item.dayCount}件）</p>
                  <p class="text-muted-foreground text-xs break-all">{item.id}</p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  disabled={[otherBlocked, item.id === detail.eventId].some(Boolean)}
                  onclick={() => {
                    confirmation = { kind: 'event', event: item };
                  }}>{item.id === detail.eventId ? '選択中' : 'この開催回を選ぶ'}</Button
                >
              </li>
            {/each}
          </ul>
          <div class="flex flex-wrap gap-2">
            {#if events.page > 0}<Button
                type="button"
                variant="outline"
                disabled={otherBlocked}
                onclick={() => {
                  browseEvents((events?.page ?? 1) - 1);
                }}>前の開催回一覧</Button
              >{/if}
            {#if events.page + 1 < events.totalPages}<Button
                type="button"
                variant="outline"
                disabled={otherBlocked}
                onclick={() => {
                  browseEvents((events?.page ?? 0) + 1);
                }}>次の開催回一覧</Button
              >{/if}
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onclick={() => {
                events = null;
              }}>候補を閉じる</Button
            >
          </div>
        {/if}
      {/if}
    </section>
    <section class="border-border my-6 space-y-4 border-t pt-5" aria-label="作品明細">
      <h2 class="text-lg font-medium">作品明細</h2>
      {#if detail.lines.length === 0}<p>明細はありません。</p>{/if}
      <ul class="space-y-3">
        {#each detail.lines as line (line.id)}
          <li
            class="border-border space-y-2 rounded-md border p-3"
            data-distribution-line={line.id}
          >
            <h3 class="font-medium">{line.albumTitle ?? '削除された作品'}</h3>
            {#if line.albumReferenceLostAt !== null}
              <p class="text-sm">作品参照失効 — 旧作品ID: {line.albumId}</p>
              <p class="text-sm">
                頒価と入手方法は保持されています。この明細はお品書きへ出力できません。
              </p>
            {:else}<p class="text-muted-foreground text-sm">
                {line.albumPublic ? '公開作品' : '非公開作品'}
              </p>{/if}
            <p>{priceLabel(line.price)} / {line.acquisitionMethod ?? '入手方法未定'}</p>
            {#if detail.status !== 'CANCELLED'}
              <div class="flex gap-3">
                <Button
                  type="button"
                  variant="outline"
                  disabled={otherBlocked}
                  onclick={() => {
                    editLine(line);
                  }}>明細を編集</Button
                >
                <Button
                  type="button"
                  variant="outline"
                  disabled={otherBlocked}
                  onclick={() => {
                    confirmation = { kind: 'delete', line };
                  }}>明細を削除</Button
                >
              </div>
            {/if}
          </li>
        {/each}
      </ul>
      {#if detail.status !== 'CANCELLED'}
        {#if lineEdit !== null}
          <form
            class="border-border space-y-3 rounded-md border p-4"
            onsubmit={submitLine}
            aria-label="明細の入力"
          >
            <h3 class="font-medium">{lineEdit.title}</h3>
            <DistributionLineFields
              value={lineEdit.draft}
              disabled={blocked}
              onChange={changeLine}
            />
            <div class="flex gap-3">
              <Button type="submit" disabled={blocked}
                >{lineEdit.id === null ? '明細を追加' : '明細を保存'}</Button
              >
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onclick={() => {
                  lineEdit = null;
                }}>明細の編集をやめる</Button
              >
            </div>
          </form>
        {:else}
          <form class="flex flex-wrap items-end gap-3" onsubmit={submitSearch}>
            <label class="space-y-1"
              ><span class="block text-sm">作品名</span>
              <input
                class="border-input bg-background rounded-md border px-3 py-2"
                type="search"
                bind:value={keyword}
                disabled={otherBlocked}
              />
            </label>
            <Button type="submit" variant="outline" disabled={otherBlocked}>作品を探す</Button>
          </form>
          {#if candidates !== null}
            <p class="text-muted-foreground text-sm">
              候補は最大20件です。見つからない場合は作品名を絞ってください。
            </p>
            {#if candidates.length === 0}<p>見つかりませんでした。</p>{/if}
            <ul class="space-y-2">
              {#each candidates as album (album.albumId)}
                <li class="flex items-center gap-3" data-album-candidate={album.albumId}>
                  <span>{album.title}</span><span class="text-muted-foreground text-sm"
                    >{album.catalogNumber ?? ''}</span
                  >
                  <Button
                    type="button"
                    variant="outline"
                    disabled={otherBlocked}
                    onclick={() => {
                      chooseAlbum(album);
                    }}>この作品を選ぶ</Button
                  >
                </li>
              {/each}
            </ul>
          {/if}
        {/if}
        <p class="text-muted-foreground text-sm">
          確定には1件以上の明細と、各明細の頒価・入手方法が必要です。確定してもサイトへ公開されません。
        </p>
        <div class="flex gap-3">
          {#if detail.status === 'DRAFT'}<Button
              type="button"
              disabled={otherBlocked}
              onclick={() => {
                transition('confirm');
              }}>確定する</Button
            >{/if}
          <Button
            type="button"
            variant="outline"
            disabled={otherBlocked}
            onclick={() => {
              confirmation = { kind: 'cancel' };
            }}>取消する</Button
          >
        </div>
      {/if}
    </section>
  {/if}
{:else if session !== null && activity === 'idle' && requestedId !== null}
  <Button type="button" onclick={reload}>読み直す</Button>
{/if}
<ConfirmDialog
  open={confirmation !== null}
  title={dialogTitle}
  description={dialogDescription}
  confirmLabel={confirmation?.kind === 'reload'
    ? '入力を破棄して読み込む'
    : confirmation?.kind === 'event'
      ? confirmation.event === null
        ? '解除する'
        : '関連付ける'
      : confirmation?.kind === 'cancel'
        ? '取消する'
        : '明細を削除'}
  confirmDisabled={[busy, session === null].some(Boolean)}
  cancelDisabled={busy}
  running={false}
  failureMessage={null}
  onRetry={null}
  onConfirm={confirmAction}
  onCancel={() => {
    confirmation = null;
  }}
/>
