<script lang="ts">
  import ApiKeyForm from '$components/ApiKeyForm.svelte';
  import SessionControls from '$components/SessionControls.svelte';
  import { Button } from '$components/ui/button/index.js';
  import { request, type ApiResult } from '$lib/api/client';
  import { isStaleRevisionConflict } from '$lib/api/http';
  import type { components } from '$lib/api/schema';
  import { applySessionResult, storedSession, type AdminSession } from '$lib/session/credentials';
  import { ALBUM_LIST_PATH, albumIdIn } from '$lib/navigation/paths';
  import { tag } from '$lib/menu';

  type Profile = components['schemas']['AlbumProfileResponse'];
  type Entry = Profile['classifications'][number];
  const id = albumIdIn(window.location.search) ?? '';
  let session = $state<AdminSession | null>(null);
  let profile = $state.raw<Profile | null>(null);
  let entries = $state.raw<Entry[]>([]);
  let caption = $state('');
  let source = $state('');
  let message = $state<string | null>(null);
  let busy = $state(false);
  const contains = (kind: string, name: string | null): boolean =>
    entries.some((entry) => entry.kind === kind && entry.source === name);
  const clear = (): void => {
    session = null;
    profile = null;
    entries = [];
    caption = '';
    source = '';
    busy = false;
    message = null;
  };
  const fail = (result: Exclude<ApiResult<unknown>, { kind: 'ok' }>): void => {
    const reset = result.kind === 'unauthorized' ? clear : () => undefined;
    reset();
    message =
      result.kind === 'unauthorized'
        ? 'セッションが終了しました。'
        : isStaleRevisionConflict(result)
          ? '別の編集が保存されています。入力を控えてから最新の内容を読み直してください。'
          : result.message;
  };
  const display = (data: Profile): void => {
    profile = data;
    entries = data.classifications;
    caption = data.caption;
    source = '';
  };
  const load = async (current: AdminSession): Promise<void> => {
    busy = true;
    session = current;
    message = null;
    const result = await request<Profile>(
      'GET',
      `/api/v1/admin/albums/${encodeURIComponent(id)}/profile`,
      current,
    );
    applySessionResult(current, result, () => {
      const finish =
        result.kind === 'ok'
          ? () => {
              display(result.value);
            }
          : () => {
              fail(result);
            };
      finish();
      busy = false;
    });
  };
  const save = async (current: AdminSession, data: Profile): Promise<void> => {
    busy = true;
    message = null;
    const body: components['schemas']['SetAlbumProfileRequest'] = {
      expectedRevision: data.revision,
      caption,
      classifications: entries.map((entry) =>
        entry.source === null ? { kind: entry.kind } : { kind: entry.kind, source: entry.source },
      ),
    };
    const result = await request<components['schemas']['SetAlbumProfileResponse']>(
      'PUT',
      `/api/v1/albums/${encodeURIComponent(id)}/profile`,
      current,
      body,
    );
    applySessionResult(current, result, () => {
      const finish =
        result.kind === 'ok'
          ? () => {
              const names = entries.flatMap((entry) =>
                entry.source === null ? [] : [entry.source],
              );
              display({
                ...data,
                revision: result.value.revision,
                caption: caption.trim(),
                classifications: entries,
                sources: [...new Set([...data.sources, ...names])].sort((a, b) =>
                  a.localeCompare(b, 'ja'),
                ),
              });
              message = '保存しました。開いているお品書きには「再取得」で反映できます。';
            }
          : () => {
              fail(result);
            };
      finish();
      busy = false;
    });
  };
  const add = (kind: string, name: string | null): void => {
    entries = [...entries, { kind, source: name }];
    source = kind === 'ARRANGEMENT' ? '' : source;
    message = null;
  };
  const move = (item: Entry, position: number): void => {
    const next = entries.filter((entry) => entry !== item);
    entries = [...next.slice(0, position), item, ...next.slice(position)];
    message = null;
  };
  const initial = storedSession();
  void (initial !== null && id !== '' ? load(initial) : undefined);
</script>

<SessionControls onLogout={clear} />
<a class="text-sm underline" href={ALBUM_LIST_PATH}>作品一覧に戻る</a>
<h1 class="mt-5 text-xl font-semibold">分類とひとこと</h1>
{#if id === ''}<p>作品を選んでください。</p>
{:else if session === null}
  <ApiKeyForm {message} onSubmit={(current: AdminSession) => void load(current)} />
{:else}
  {@const current = session}
  <fieldset class="my-4 max-w-2xl space-y-5 text-sm" disabled={busy}>
    {#if profile}
      {@const data = profile}
      <h2 class="text-lg font-semibold wrap-anywhere">{profile.title}</h2>
      <label class="block"
        >ひとこと
        <input
          class="mt-1 block w-full rounded-md border p-2"
          maxlength="120"
          bind:value={caption}
          oninput={() => {
            message = null;
          }}
        />
      </label>
      <p>お品書きでは16〜24文字が目安です。空欄なら省略します。記事の短文にも切り替えられます。</p>
      <h3 class="font-semibold">分類</h3>
      <p>先頭の分類で並べ替えます。選んだ分類はすべて紙面に載ります。</p>
      <ol class="space-y-2">
        {#each entries as item, index (JSON.stringify(item))}
          <li class="flex flex-wrap items-center gap-2 rounded-md border p-2">
            <span class="min-w-0 flex-1 wrap-anywhere">{index + 1}. {tag(item)}</span>
            <Button
              variant="outline"
              size="sm"
              disabled={index === 0}
              onclick={() => {
                move(item, index - 1);
              }}>上へ</Button
            >
            <Button
              variant="outline"
              size="sm"
              disabled={index === entries.length - 1}
              onclick={() => {
                move(item, index + 1);
              }}>下へ</Button
            >
            <Button
              variant="outline"
              size="sm"
              onclick={() => {
                entries = entries.filter((entry) => entry !== item);
                message = null;
              }}>外す</Button
            >
          </li>
        {:else}<li>未分類</li>{/each}
      </ol>
      <div class="flex flex-wrap gap-2">
        <Button
          variant="outline"
          disabled={contains('TRAD', null)}
          onclick={() => {
            add('TRAD', null);
          }}>トラッドを追加</Button
        >
        <Button
          variant="outline"
          disabled={contains('ORIGINAL', null)}
          onclick={() => {
            add('ORIGINAL', null);
          }}>オリジナルを追加</Button
        >
      </div>
      <div class="flex flex-wrap items-end gap-2">
        <label class="min-w-0 flex-1"
          >原作・シリーズ名
          <input
            class="mt-1 block w-full rounded-md border p-2"
            list="sources"
            maxlength="100"
            bind:value={source}
            placeholder="選択または新しく入力"
          />
        </label>
        <datalist id="sources"
          >{#each profile.sources as name (name)}<option value={name}></option>{/each}</datalist
        >
        <Button
          variant="outline"
          disabled={[source.trim() === '', contains('ARRANGEMENT', source.trim())].some(Boolean)}
          onclick={() => {
            add('ARRANGEMENT', source.trim());
          }}>アレンジを追加</Button
        >
      </div>
      {#if source.trim()}<p>
          {contains('ARRANGEMENT', source.trim())
            ? '追加済みです。入力欄を空にしてください。'
            : '「アレンジを追加」で分類に含めてください。'}
        </p>{/if}
      <Button disabled={source.trim() !== ''} onclick={() => void save(current, data)}>保存</Button>
    {/if}
    <Button variant="outline" onclick={() => void load(current)}
      >{profile ? '入力を破棄して読み直す' : '読み直す'}</Button
    >
    {#if message}<p role="status">{message}</p>{/if}
  </fieldset>
{/if}
