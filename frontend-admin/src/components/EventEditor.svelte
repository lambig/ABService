<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import EditorRecovery from '$components/EditorRecovery.svelte';
  import ApiKeyForm from '$components/ApiKeyForm.svelte';
  import SessionControls from '$components/SessionControls.svelte';
  import ConfirmDialog from '$components/ConfirmDialog.svelte';
  import { Button } from '$components/ui/button/index.js';
  import type { ApiResult } from '$lib/api/http';
  import {
    addEventDay,
    createEvent,
    correctEventDay,
    getEvent,
    writePlace,
    type PlaceDraft,
    renameEvent,
    eventFailureText,
    EVENT_STATUS,
    DECLINE_REASON,
    type EventDetail,
    type EventDay,
  } from '$lib/api/events';
  import {
    EMPTY_DAY,
    dayDraftOf,
    dayFieldsOf,
    eventRecoveryValues,
    type DayDraft,
    type EventDayEdit,
    type EventRecoveryValues,
  } from '$lib/editor/event-recovery';
  import type { RecoveryHandle, RecoverySnapshot } from '$lib/editor/editor-recovery';
  import { isStaleRevisionConflict } from '$lib/api/http';
  import { applySessionResult, storedSession, type AdminSession } from '$lib/session/credentials';
  import { EVENT_LIST_PATH, editEventPath } from '$lib/navigation/paths';
  const { mode }: { readonly mode: 'new' | 'edit' } = $props();
  let requestedId = $state<string | null>(
    untrack(() => (mode === 'edit' ? new URLSearchParams(location.search).get('eventId') : null)),
  );
  type Confirmation = { readonly kind: 'reload' | 'clear' };
  let session = $state<AdminSession | null>(null);
  let detail = $state<EventDetail | null>(null);
  let name = $state('');
  let place = $state<PlaceDraft | null>(null);
  let dayEdit = $state<EventDayEdit | null>(null);
  let recoveryHandle = $state<RecoveryHandle | undefined>();
  let recoveryGeneration = $state(0);
  let recoveryChoice = $state<'ready' | 'pending'>('ready');
  let continuedRecovery = $state(false);
  let saveResultUnverified = $state(false);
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
  let activity = $state<'idle' | 'loading' | 'saving'>('idle');
  let ready = $state(untrack(() => mode === 'new'));
  let message = $state<string | null>(null);
  let notice = $state<string | null>(null);
  let recovery = $state<'none' | 'conflict' | 'uncertain'>('none');
  let confirmation = $state<Confirmation | null>(null);
  const busy = $derived(activity !== 'idle');
  const nameDirty = $derived(name !== (detail?.name ?? ''));
  const blocked = $derived(
    [busy, session === null, recovery !== 'none', recoveryChoice === 'pending'].some(Boolean),
  );
  const daySaveBlocked = $derived(
    [blocked, dayEdit?.draft.status === 'DECLINED' && dayEdit.draft.declineReason === ''].some(
      Boolean,
    ),
  );
  const otherBlocked = $derived(
    [blocked, nameDirty, dayEdit !== null, place !== null].some(Boolean),
  );
  const nameDisabled = $derived([blocked, dayEdit !== null, place !== null].some(Boolean));

  const acceptDetail = (value: EventDetail): void => {
    recoveryHandle?.clear();
    recoveryGeneration += 1;
    continuedRecovery = false;
    detail = value;
    requestedId = value.id;
    name = value.name;
    dayEdit = null;
    place = null;
    ready = true;
    recovery = 'none';
    saveResultUnverified = false;
    message = null;
  };
  const failure = (result: Exclude<ApiResult<unknown>, { kind: 'ok' }>): void => {
    message = eventFailureText(result);
    continuedRecovery = result.kind === 'unauthorized';
    session = result.kind === 'unauthorized' ? null : session;
  };
  const load = async (current: AdminSession, id: string): Promise<void> => {
    activity = 'loading';
    const result = await getEvent(current, id);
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
        ? ((message = '開催回が指定されていません。'), Promise.resolve())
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
    action: () => Promise<ApiResult<EventDetail>>,
  ): Promise<void> => {
    activity = 'saving';
    saveResultUnverified = true;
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
              history.replaceState(null, '', editEventPath(result.value.id));
            }
          : () => {
              failure(result);
              recovery = isStaleRevisionConflict(result)
                ? 'conflict'
                : result.kind === 'failed' &&
                    [result.reason !== 'http', (result.status ?? 0) >= 500].some(Boolean)
                  ? 'uncertain'
                  : recovery;
              saveResultUnverified = recovery === 'uncertain';
            };
      apply();
    });
  };
  const submitName = (event: SubmitEvent): void => {
    event.preventDefault();
    const current = session;
    const target = detail;
    void (current === null
      ? undefined
      : nameDisabled
        ? undefined
        : save(current, () =>
            target === null ? createEvent(current, name) : renameEvent(current, target, name),
          ));
  };
  const changeDay = (fields: Partial<DayDraft>): void => {
    dayEdit = dayEdit === null ? null : { ...dayEdit, draft: { ...dayEdit.draft, ...fields } };
  };
  const editDay = (day: EventDay): void => {
    dayEdit = { id: day.id, draft: dayDraftOf(day) };
    message = null;
  };
  const submitDay = (event: SubmitEvent): void => {
    event.preventDefault();
    const current = session;
    const target = detail;
    const edit = dayEdit;
    void (current === null
      ? undefined
      : target === null
        ? undefined
        : edit === null
          ? undefined
          : daySaveBlocked
            ? undefined
            : save(current, () =>
                edit.id === null
                  ? addEventDay(current, target, edit.draft.date === '' ? null : edit.draft.date)
                  : correctEventDay(current, target, edit.id, dayFieldsOf(edit.draft)),
              ));
  };
  const changePlace = (value: PlaceDraft | null): void => {
    const current = session;
    const target = detail;
    confirmation = null;
    void (current === null
      ? undefined
      : target === null
        ? undefined
        : blocked
          ? undefined
          : save(current, () => writePlace(current, target, value)));
  };
  const reload = (): void => {
    const current = session;
    const id = detail?.id ?? requestedId;
    confirmation = null;
    void (current === null ? undefined : id === null ? undefined : load(current, id));
  };
  const restoreInput = (snapshot: RecoverySnapshot<EventRecoveryValues>): void => {
    name = snapshot.values.name;
    dayEdit = snapshot.values.dayEdit;
    place = snapshot.values.place ?? null;
    saveResultUnverified = snapshot.values.saveResultUnverified;
    recovery = saveResultUnverified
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
    name = '';
    dayEdit = null;
    place = null;
    activity = 'idle';
    ready = requestedId === null;
    recovery = 'none';
    saveResultUnverified = false;
    message = null;
    notice = null;
    confirmation = null;
  };
</script>

<SessionControls onLogout={logout} />
<a class="text-sm underline" href={EVENT_LIST_PATH}>開催回一覧へ</a>
<h1 class="my-4 text-xl font-medium">{detail === null ? '開催回を登録' : detail.name}</h1>
{#if session === null}<ApiKeyForm {message} onSubmit={acceptSession} />{/if}
{#if message !== null}<p class="text-destructive my-3 whitespace-pre-line" role="alert">
    {message}
  </p>{/if}
{#if notice !== null}<p role="status">{notice}</p>{/if}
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
    {:else}<p>開催回一覧で登録結果を確認してください。</p>{/if}
  </section>
{/if}
{#if activity === 'loading'}<p role="status">読み込んでいます。</p>{/if}
{#if ready}
  {#if [session !== null, continuedRecovery].some(Boolean)}
    {#key `${detail?.id ?? 'new'}:${String(recoveryGeneration)}`}
      <EditorRecovery
        bind:this={recoveryHandle}
        identity={{ editor: 'event', target: detail?.id ?? null }}
        values={{
          name,
          dayEdit,
          place: place === null ? null : { ...place },
          saveResultUnverified,
        }}
        revision={detail?.revision ?? null}
        decode={eventRecoveryValues}
        onRestore={restoreInput}
        onPending={(pending: boolean) => {
          recoveryChoice = pending ? 'pending' : 'ready';
        }}
      />
    {/key}
  {/if}
  <form class="my-5 space-y-3" onsubmit={submitName}>
    <label class="block"
      >開催回名<input
        class="border-input bg-background mt-1 block w-full rounded-md border px-3 py-2"
        required
        maxlength="255"
        bind:value={name}
        disabled={nameDisabled}
      /></label
    >
    <Button type="submit" disabled={nameDisabled}
      >{detail === null ? '開催回を登録' : '名前を保存'}</Button
    >
  </form>
  {#if detail !== null}
    {@const saved = detail}
    <section class="border-border my-6 space-y-3 border-t pt-5" aria-label="開催地">
      <h2 class="text-lg font-medium">開催地</h2>
      <p class="text-sm">全日程に共通です。参加予定の掲載には開催地とタイムゾーンが必要です。</p>
      {#if saved.country !== null}
        <p class="wrap-anywhere">
          {saved.country} / {saved.region} / {saved.locality} / {saved.timeZone ?? '時間帯未登録'}
        </p>
      {/if}
      {#if place === null}
        <Button
          type="button"
          variant="outline"
          disabled={otherBlocked}
          onclick={() => {
            place = {
              country: saved.country ?? 'JP',
              region: saved.region ?? '',
              locality: saved.locality ?? '',
              timeZone: saved.country === 'JP' ? '' : (saved.timeZone ?? ''),
            };
          }}>{saved.country === null ? '開催地を登録' : '開催地を訂正'}</Button
        >
        {#if saved.country !== null}
          <Button
            type="button"
            variant="outline"
            disabled={otherBlocked}
            onclick={() => {
              confirmation = { kind: 'clear' };
            }}>開催地を解除</Button
          >
        {/if}
      {:else}
        <form
          class="space-y-4"
          onsubmit={(event) => {
            event.preventDefault();
            const current = place;
            const submit =
              current === null
                ? () => undefined
                : () => {
                    changePlace(current);
                  };
            submit();
          }}
        >
          <fieldset disabled={blocked} class="grid gap-3 sm:grid-cols-2">
            <label
              >国コード（英字2文字）<input
                class="border-input bg-background mt-1 block w-full rounded-md border px-3 py-2"
                required
                maxlength="2"
                pattern="[A-Za-z][A-Za-z]"
                value={place.country}
                oninput={(event) => {
                  const country = event.currentTarget.value.toUpperCase();
                  place = place === null ? null : { ...place, country, timeZone: '' };
                }}
              /></label
            >
            <label
              >都道府県・州など<input
                class="border-input bg-background mt-1 block w-full rounded-md border px-3 py-2"
                required
                maxlength="255"
                bind:value={place.region}
              /></label
            >
            <label
              >市・郡など<input
                class="border-input bg-background mt-1 block w-full rounded-md border px-3 py-2"
                required
                maxlength="255"
                bind:value={place.locality}
              /></label
            >
            {#if place.country === 'JP'}<p>タイムゾーン<br />Asia/Tokyo（日本時間）</p>
            {:else}
              <label
                >タイムゾーン<input
                  class="border-input bg-background mt-1 block w-full rounded-md border px-3 py-2"
                  list="zones"
                  placeholder="Europe/Dublin"
                  bind:value={place.timeZone}
                /></label
              >
              <datalist id="zones"
                >{#each Intl.supportedValuesOf('timeZone') as zone (zone)}<option value={zone}
                  ></option>{/each}</datalist
              >
            {/if}
          </fieldset>
          <Button type="submit" disabled={blocked}>開催地を保存</Button>
          <Button
            type="button"
            variant="outline"
            disabled={blocked}
            onclick={() => {
              place = null;
            }}>開催地の編集をやめる</Button
          >
        </form>
      {/if}
    </section>
    {#if nameDirty}<p>開催地や日程を変更する前に、開催回名を保存してください。</p>{/if}
    <section class="border-border my-6 space-y-4 border-t pt-5" aria-label="日程と参加">
      <h2 class="text-lg font-medium">日程と参加</h2>
      <p class="text-sm">
        日付未定の日程も登録できます。不参加の日程も履歴として残ります。掲載希望は参加状態とは別に保持します。
      </p>
      {#if detail.days.length === 0}<p>日程はありません。</p>{/if}
      <ul class="space-y-3">
        {#each detail.days as day, index (day.id)}
          <li class="border-border space-y-2 rounded-md border p-3" data-event-day={day.id}>
            <h3 class="font-medium">日程{index + 1}: {day.date ?? '日付未定'}</h3>
            <p>
              {EVENT_STATUS[day.status]}{day.spaceNumber === null
                ? ''
                : ` / 配置番号: ${day.spaceNumber}`}{day.declineReason === null
                ? ''
                : ` / ${DECLINE_REASON[day.declineReason]}`}
            </p>
            <p>掲載希望: {day.listingRequested ? 'あり' : 'なし'}</p>
            <Button
              type="button"
              variant="outline"
              disabled={otherBlocked}
              onclick={() => {
                editDay(day);
              }}>日程を編集</Button
            >
          </li>
        {/each}
      </ul>
      <Button
        type="button"
        disabled={otherBlocked}
        onclick={() => {
          dayEdit = { id: null, draft: { ...EMPTY_DAY } };
        }}>日程を追加</Button
      >
      {#if dayEdit !== null}
        <form
          class="border-border space-y-4 rounded-md border p-4"
          aria-label="日程の編集"
          onsubmit={submitDay}
        >
          <h3>{dayEdit.id === null ? '日程を追加' : '日程を編集'}</h3>
          <label class="block"
            >日付<input
              class="border-input bg-background mt-1 block rounded-md border px-3 py-2"
              type="date"
              value={dayEdit.draft.date}
              oninput={(event) => {
                changeDay({ date: event.currentTarget.value });
              }}
              disabled={blocked}
            /></label
          >
          <p class="text-sm">空欄は日付未定です。</p>
          {#if dayEdit.id !== null}
            <label class="block"
              >参加状態<select
                class="border-input bg-background mt-1 block rounded-md border px-3 py-2"
                value={dayEdit.draft.status}
                onchange={(event) => {
                  changeDay({ status: event.currentTarget.value as DayDraft['status'] });
                }}
                disabled={blocked}
              >
                {#each Object.entries(EVENT_STATUS) as [value, label] (value)}<option {value}
                    >{label}</option
                  >{/each}
              </select></label
            >
            {#if dayEdit.draft.status === 'CONFIRMED'}
              <label class="block"
                >配置番号<input
                  class="border-input bg-background mt-1 block rounded-md border px-3 py-2"
                  required
                  value={dayEdit.draft.spaceNumber}
                  oninput={(event) => {
                    changeDay({ spaceNumber: event.currentTarget.value });
                  }}
                  disabled={blocked}
                /></label
              >
            {:else if dayEdit.draft.status === 'DECLINED'}
              <label class="block"
                >不参加理由<select
                  class="border-input bg-background mt-1 block rounded-md border px-3 py-2"
                  required
                  value={dayEdit.draft.declineReason}
                  onchange={(event) => {
                    changeDay({
                      declineReason: event.currentTarget.value as DayDraft['declineReason'],
                    });
                  }}
                  disabled={blocked}
                >
                  <option value="" disabled>理由を選択してください</option>
                  {#each Object.entries(DECLINE_REASON) as [value, label] (value)}<option {value}
                      >{label}</option
                    >{/each}
                </select></label
              >
            {/if}
            <label class="flex gap-2"
              ><input
                type="checkbox"
                checked={dayEdit.draft.listingRequested}
                onchange={(event) => {
                  changeDay({ listingRequested: event.currentTarget.checked });
                }}
                disabled={blocked}
              />掲載を希望する</label
            >
          {/if}
          <div class="flex gap-3">
            <Button type="submit" disabled={daySaveBlocked}
              >{dayEdit.id === null ? '日程を登録' : '日程を保存'}</Button
            >
            <Button
              type="button"
              variant="outline"
              disabled={blocked}
              onclick={() => {
                dayEdit = null;
              }}>日程の編集をやめる</Button
            >
          </div>
        </form>
      {/if}
    </section>
  {/if}
{:else if session !== null && activity === 'idle' && requestedId !== null}
  <Button type="button" onclick={reload}>読み直す</Button>
{/if}
<ConfirmDialog
  open={confirmation !== null}
  title={confirmation?.kind === 'clear' ? '開催地を解除しますか？' : '最新の内容を読み込む'}
  description={confirmation?.kind === 'clear'
    ? '開催地を解除すると、日程は残り、参加予定の掲載対象から外れます。'
    : '現在の未保存入力を破棄して、保存済みの最新内容へ置き換えます。'}
  confirmLabel={confirmation?.kind === 'clear' ? '解除する' : '入力を破棄して読み込む'}
  confirmDisabled={[busy, session === null].some(Boolean)}
  cancelDisabled={busy}
  running={false}
  failureMessage={null}
  onRetry={null}
  onConfirm={confirmation?.kind === 'clear'
    ? () => {
        changePlace(null);
      }
    : reload}
  onCancel={() => {
    confirmation = null;
  }}
/>
