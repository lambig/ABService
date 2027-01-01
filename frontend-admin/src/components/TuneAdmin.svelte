<script lang="ts">
  import { editAlbumPath } from '$lib/navigation/paths';
  import ScorePreview from './ScorePreview.svelte';
  import ApiKeyForm from '$components/ApiKeyForm.svelte';
  import SessionControls from '$components/SessionControls.svelte';
  import { Button } from '$components/ui/button/index.js';
  import { applySessionResult, storedSession, type AdminSession } from '$lib/session/credentials';
  import { EMPTY_PAGE, isFirstPage, isLastPage, availablePageOf } from '$lib/api/list-page';
  import type { ApiResult } from '$lib/api/http';
  import {
    listTunes,
    tuneUsages,
    type TuneUsage,
    saveTune,
    changePublication,
    deleteTune,
    textFields,
    type Tune,
    type TunePage,
    type TuneFields,
  } from '$lib/api/tunes';

  let session = $state<AdminSession | null>(null);
  let page = $state<TunePage>(EMPTY_PAGE);
  let term = $state('');
  let filter = $state('');
  let busy = $state(false);
  let error = $state<string | null>(null);
  let notice = $state('');
  const isDraft = (tune: Tune) => (tune.published ? false : true);
  const example = 'X:1\nM:4/4\nL:1/8\nK:D\nDEFG A2 A2 | BAGF E2 D2 |]';
  let abc = $state('');
  const emptyDraft = () => ({
    unnamed: false,
    title: '',
    tuneKind: 'TRAD',
    tempo: undefined,
    text: {},
  });
  let draft = $state<{
    unnamed: boolean;
    title: string;
    tuneKind: string;
    tempo: number | undefined;
    text: Record<string, string>;
  }>(emptyDraft());
  let rendered = $state('');
  let aliases = $state<{ id: string | null; title: string }[]>([]);
  let selected = $state<Tune | null>(null);
  let usages = $state<readonly TuneUsage[] | null>(null);
  let mode = $state<'usages' | 'list' | 'edit' | 'delete' | 'publication'>('list');
  let originalError = $state('');
  const field = 'mt-1 block w-full rounded-md border border-input bg-background px-3 py-2';
  const close = (): void => {
    mode = 'list';
    selected = null;
    usages = null;
    abc = '';
    draft = emptyDraft();
    rendered = '';
    error = null;
    originalError = '';
  };
  const open = (next: typeof mode, tune: Tune | null): void => {
    close();
    mode = next;
    selected = tune;
    aliases = Object.entries(tune?.synonyms ?? {}).map(([id, title]) => ({ id, title }));
    abc = tune?.scoreAbc ?? '';
    rendered = '';
    draft = {
      unnamed: tune?.unnamed ?? false,
      title: tune?.unnamed ? '' : (tune?.title ?? ''),
      tuneKind: tune?.tuneKind ?? 'TRAD',
      tempo: tune?.defaultTempo ?? undefined,
      text: Object.fromEntries(textFields.map(([key]) => [key, tune?.[key] ?? ''])),
    };
    notice = '';
  };
  const run = async <T,>(
    current: AdminSession,
    operation: () => Promise<ApiResult<T>>,
    done: (data: T) => void,
  ): Promise<void> => {
    busy = true;
    error = null;
    originalError = '';
    const result = await operation();
    applySessionResult(current, result, () => {
      busy = false;
      session = result.kind === 'unauthorized' ? null : session;
      const failure = result.kind === 'failed' ? result : null;
      originalError =
        failure?.problem?.errors?.find((item) => item.field === 'originalWorkTitle')?.message ?? '';
      error =
        result.kind === 'unauthorized'
          ? '再認証してください。'
          : failure === null
            ? null
            : failure.problem?.type === 'urn:abservice:error:CONFLICTING_UPDATE'
              ? '別の操作で曲が変わりました。入力内容を控え、検索し直して最新の内容を確認してください。'
              : mode === 'delete' && failure.status === 409
                ? '削除できません。参照している作品から先に紐付けを外してください。'
                : [
                    failure.problem?.detail ?? failure.message,
                    ...(failure.problem?.errors ?? []).map((item) => item.message),
                  ].join(' ');
      const success =
        result.kind === 'ok'
          ? () => {
              done(result.value);
            }
          : null;
      success?.();
    });
  };
  const showUsages = (current: AdminSession, tune: Tune): Promise<void> => {
    open('usages', tune);
    return run(
      current,
      () => tuneUsages(current, tune.tuneId),
      ({ tune: latest, rows }) => {
        selected = latest;
        usages = rows;
      },
    );
  };
  const load = (current: AdminSession, index: number): Promise<void> => {
    session = current;
    return run(
      current,
      () => listTunes(current, filter, index),
      (data) => {
        page = data;
        void (mode === 'usages' && selected !== null
          ? showUsages(current, selected)
          : availablePageOf(data) === index
            ? undefined
            : load(current, availablePageOf(data)));
      },
    );
  };
  const finished = (current: AdminSession, message: string): void => {
    close();
    notice = message;
    void load(current, page.page);
  };
  const submit = (
    event: SubmitEvent & { currentTarget: HTMLFormElement },
    current: AdminSession,
  ): void => {
    event.preventDefault();
    const fields: TuneFields = {
      unnamed: draft.unnamed,
      ...(draft.unnamed ? {} : { title: draft.title }),
      synonyms: draft.unnamed
        ? {}
        : Object.fromEntries(
            aliases.flatMap(({ id, title }) => (id === null ? [] : [[id, title]])),
          ),
      newSynonyms: draft.unnamed
        ? []
        : aliases.filter(({ id }) => id === null).map(({ title }) => title),
      tuneKind: draft.tuneKind,
      ...(abc.trim() === '' ? {} : { scoreAbc: abc }),
      ...Object.fromEntries(
        textFields.flatMap(([key]) => {
          const value = draft.text[key] ?? '';
          return value === '' && selected?.[key] !== '' ? [] : [[key, value]];
        }),
      ),
      ...(draft.tempo === undefined ? {} : { defaultTempo: draft.tempo }),
    };
    const id = selected?.tuneId ?? null;
    void run(
      current,
      () => saveTune(current, selected, fields),
      (saved) => {
        filter = saved.title;
        term = filter;
        page = EMPTY_PAGE;
        finished(current, id === null ? '非公開で登録しました。' : '保存しました。');
      },
    );
  };
  const initial = storedSession();
  void (initial === null ? undefined : load(initial, 0));
</script>

<SessionControls
  onLogout={() => {
    session = null;
    close();
    page = EMPTY_PAGE;
    notice = '';
    busy = false;
    term = '';
    filter = '';
  }}
/>
<h1 class="mb-5 text-xl font-medium">チューン</h1>
{#if session === null}
  <ApiKeyForm
    message={error}
    onSubmit={(current: AdminSession) => {
      void load(current, 0);
    }}
  />
{:else}
  {@const current = session}
  {#if error !== null}<p class="text-destructive mb-3" role="alert">{error}</p>{/if}
  {#if notice}<p class="mb-3" role="status">{notice}</p>{/if}
  <fieldset disabled={busy} class="space-y-4">
    {#if mode === 'list'}
      <div class="flex flex-wrap items-end gap-3">
        <form
          class="flex flex-1 items-end gap-2"
          onsubmit={(event) => {
            event.preventDefault();
            filter = term;
            notice = '';
            void load(current, 0);
          }}
        >
          <label class="flex-1 text-sm"
            >曲名<input class={field} type="search" bind:value={term} /></label
          >
          <Button type="submit" variant="outline">検索</Button>
        </form>
        <Button
          type="button"
          onclick={() => {
            open('edit', null);
          }}>チューンを登録</Button
        >
      </div>
      <p class="text-muted-foreground text-sm">
        {busy ? '読み込んでいます。' : `${String(page.totalElements)}件`}
      </p>
      <ul class="space-y-3">
        {#each page.items as tune (tune.tuneId)}
          <li class="rounded-md border p-4">
            <div class="flex items-center justify-between gap-2">
              <strong>{tune.title}{tune.unnamed ? '（無名曲）' : ''}</strong><span class="text-sm"
                >{tune.published ? '公開中' : '非公開'}</span
              >
            </div>
            <p class="text-muted-foreground mt-1 text-sm">
              {[tune.tuneKind, tune.tuneType, tune.defaultComposerCredit, tune.defaultKey]
                .filter(Boolean)
                .join(' · ')}
            </p>
            <p class="text-muted-foreground mt-1 text-xs break-all">ID {tune.tuneId}</p>
            <div class="mt-3 flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                onclick={() => {
                  void showUsages(current, tune);
                }}>使用箇所</Button
              >
              <Button
                type="button"
                variant="outline"
                onclick={() => {
                  open('edit', tune);
                }}>詳細・訂正</Button
              >
              <Button
                type="button"
                variant="outline"
                onclick={() => {
                  open('publication', tune);
                }}>{tune.published ? '非公開にする' : '公開する'}</Button
              >
              <Button
                type="button"
                variant="ghost"
                onclick={() => {
                  open('delete', tune);
                }}>削除</Button
              >
            </div>
          </li>
        {/each}
      </ul>
      {#if page.totalPages > 1}
        <div class="flex items-center gap-3">
          <Button
            type="button"
            variant="outline"
            disabled={isFirstPage(page)}
            onclick={() => {
              void load(current, page.page - 1);
            }}>前へ</Button
          >
          <span>{page.page + 1} / {page.totalPages}</span>
          <Button
            type="button"
            variant="outline"
            disabled={isLastPage(page)}
            onclick={() => {
              void load(current, page.page + 1);
            }}>次へ</Button
          >
        </div>
      {/if}
    {:else if mode === 'usages' && selected}
      {@const target = selected}
      <h2 class="font-medium">{usages === null ? '使用箇所' : target.title + ' の使用箇所'}</h2>
      <p class="text-muted-foreground text-sm break-all">ID {target.tuneId}</p>
      <div class="flex flex-wrap gap-3">
        <Button type="button" variant="outline" onclick={close}>戻る</Button>
        <Button
          type="button"
          variant="outline"
          onclick={() => {
            void showUsages(current, target);
          }}>再確認</Button
        >
      </div>
      {#if busy}
        <p role="status">作品を確認しています。</p>
      {:else if usages !== null}
        <p role="status">{usages.length}か所（非公開の作品を含む）</p>
        <ol class="divide-y">
          {#each usages as row (JSON.stringify([row.albumId, row.trackNo, row.seq]))}
            <li class="space-y-1 py-3">
              <a class="underline underline-offset-4" href={editAlbumPath(row.albumId)}
                >{row.title}を編集</a
              >
              <span class="text-sm">{row.published ? '公開中' : '非公開'}</span>
              <p>
                {row.trackNo}曲目 · {row.seq}チューン目 · {row.synonymId
                  ? '別名'
                  : target.unnamed
                    ? '無名曲'
                    : '正式名'}
              </p>
              <p class="text-muted-foreground text-xs break-all">作品ID {row.albumId}</p>
            </li>
          {/each}
        </ol>
      {/if}
      <details class="space-y-2 rounded-md border p-4 text-sm">
        <summary class="cursor-pointer font-medium">表記の訂正と重複の整理方法</summary>
        <p>
          誤記は「詳細・訂正」で同じ曲を直します。同じ曲の別表記は別名に追加します。曲名だけで判断せず、譜面・作者・出典を照合し、別曲や判断できない曲は両方残します。
        </p>
        <p>
          二重登録と確認できたら、残す曲と廃止する曲のIDを控え、必要な別名や譜面を残す曲に用意します。各作品で現在のIDと曲順を照合し、該当行の紐付けを解除して残す曲を選び、別名も選び直します。表記・作曲・編曲・出典を確認し、作品ごとに保存します。
        </p>
        <p>
          中断しても保存済みの作品は変更後の曲を、未保存の作品は元の曲を参照します。再開時や競合時は使用箇所を再確認してください。残りが0か所になり、譜面や公開状態も確認できたら廃止する曲を削除します。公開ページの再生成後、旧URLは404になります。
        </p>
      </details>
    {:else if mode === 'edit'}
      <h2 class="font-medium">{selected === null ? '新規登録' : selected.title}</h2>
      <p class="text-muted-foreground text-sm">
        {selected?.published
          ? '公開中です。訂正内容も次の公開ページ再生成で反映されます。'
          : '保存後も非公開です。'}
      </p>
      <form
        class="grid gap-4 sm:grid-cols-2"
        onsubmit={(event) => {
          submit(event, current);
        }}
      >
        <div class="space-y-2">
          <label class="flex items-center gap-2"
            ><input type="checkbox" bind:checked={draft.unnamed} />無名曲として登録</label
          >
          {#if draft.unnamed}<p class="text-muted-foreground text-sm">
              曲名と別名は保存しません。作品では無名曲の表示語が使われます。
            </p>{:else}<label
              >曲名<textarea rows="1" class={field} required name="title" bind:value={draft.title}
              ></textarea></label
            >
          {/if}
        </div>
        <fieldset hidden={draft.unnamed} disabled={draft.unnamed} class="space-y-2">
          <legend>別名（シノニム）</legend>
          <p class="text-muted-foreground text-sm">
            訂正はこの別名を選んだ作品に反映されます。使用中の別名は作品で選択を変更してから削除してください。
          </p>
          {#each aliases as alias, index (index)}
            <div class="flex items-end gap-2">
              <label class="flex-1"
                >別名 {index + 1}<input class={field} required bind:value={alias.title} /></label
              >
              <Button
                type="button"
                variant="outline"
                onclick={() => {
                  aliases = aliases.filter((_, i) => i !== index);
                }}>別名を削除</Button
              >
            </div>
          {/each}
          <Button
            type="button"
            variant="outline"
            onclick={() => {
              aliases = [...aliases, { id: null, title: '' }];
            }}>別名を追加</Button
          >
        </fieldset>
        <label
          >種別<select name="tuneKind" class={field} bind:value={draft.tuneKind}>
            {#each ['TRAD', 'ORIGINAL', 'ARRANGEMENT'] as kind (kind)}
              <option value={kind}>{kind}</option>
            {/each}
          </select></label
        >
        {#each textFields as [key, label] (key)}
          <label
            >{label}<textarea rows="1" name={key} class={field} bind:value={draft.text[key]}
            ></textarea>
            {#if key === 'originalWorkTitle'}<span class="text-muted-foreground text-sm"
                >ARRANGEMENT の場合は必須です。</span
              >
              {#if originalError}<span class="text-destructive block text-sm">{originalError}</span
                >{/if}{/if}</label
          >
        {/each}
        <label
          >テンポ（BPM）<input
            class={field}
            type="number"
            name="defaultTempo"
            bind:value={draft.tempo}
          /></label
        >
        <section class="min-w-0 space-y-2 sm:col-span-2">
          <label class="block"
            >代表譜（ABC記譜）
            <textarea
              class={field + ' font-mono text-sm'}
              rows="8"
              maxlength="8192"
              spellcheck="false"
              bind:value={abc}
              required={selected?.published === true}
              aria-describedby="abc-help"
              placeholder={example}></textarea>
          </label>
          <p id="abc-help" class="text-muted-foreground text-sm">
            {selected?.published
              ? '譜面を外すには先に非公開にしてください。'
              : '譜面なしで保存できます。公開には代表譜が必要です。'}
            M（拍子）、L（単位音長）、K（調）、単旋律の順に入力してください。譜面の調は上のキーとは個別に保存します。全体8192文字、旋律は各行256文字・音符1つ以上、調号は7個まで。音価は全音符から64分音符まで（付点は1つまで）。テンポの基準音価は分子1か3、分母2・4・8・16を指定します。行頭の音符と反復終端は「C
            :|」のように空けます。
          </p>
          {#if abc.trim()}<ScorePreview
              source={abc}
              onRendered={(value: string) => {
                rendered = value;
              }}
            />{/if}
        </section>
        <div class="flex gap-3 sm:col-span-2">
          <Button type="submit" disabled={abc.trim() !== '' && rendered !== abc}>保存</Button
          ><Button type="button" variant="outline" onclick={close}>戻る</Button>
        </div>
      </form>
    {:else if selected !== null}
      {@const tune = selected}
      <h2 class="font-medium">{tune.title}</h2>
      <p class="text-muted-foreground text-sm break-all">ID {tune.tuneId}</p>
      <p>
        {[tune.tuneKind, ...textFields.map(([key]) => tune[key]), tune.defaultTempo]
          .filter(Boolean)
          .join(' · ')}
      </p>
      <p>
        {mode === 'delete'
          ? 'この曲を削除します。元に戻せません。公開中の曲は再生成後に旧URLが404になります。'
          : tune.published
            ? 'この曲を非公開にします。'
            : 'この曲の入力内容を公開します。作品の公開状態には影響しません。'}
      </p>
      <p class="text-muted-foreground text-sm">
        公開サイトには公開ページの再生成後に反映されます。
      </p>
      {#if mode === 'publication' && isDraft(tune)}
        {#if tune.scoreAbc}
          <ScorePreview
            source={tune.scoreAbc}
            onRendered={(value: string) => {
              rendered = value;
            }}
          />
        {:else}
          <p class="text-destructive">「詳細・訂正」で代表譜を保存してから公開してください。</p>
        {/if}
      {/if}
      <div class="flex gap-3">
        {#if mode === 'delete'}
          <Button
            type="button"
            variant="destructive"
            onclick={() =>
              void run(
                current,
                () => deleteTune(current, tune),
                () => {
                  finished(current, '削除しました。');
                },
              )}>削除を確定</Button
          >
        {:else}
          <Button
            type="button"
            disabled={isDraft(tune) && [rendered === '', rendered !== tune.scoreAbc].some(Boolean)}
            onclick={() =>
              void run(
                current,
                () => changePublication(current, tune),
                () => {
                  finished(current, '公開状態を変更しました。');
                },
              )}>{tune.published ? '非公開を確定' : '公開を確定'}</Button
          >
        {/if}
        <Button type="button" variant="outline" onclick={close}>戻る</Button>
      </div>
    {/if}
  </fieldset>
{/if}
