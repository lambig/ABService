<script lang="ts">
  import { Button } from '$components/ui/button/index.js';
  import { type TuneSearch, selectionOf, unresolved } from '$lib/editor/tune-selection';
  import { isFirstPage, isLastPage } from '$lib/api/list-page';
  import { type Tune, type TunePage } from '$lib/api/tunes';
  import type { TuneDraft } from '$lib/api/track-form';

  const {
    tune,
    searchTunes,
    disabled,
    onChange,
  }: {
    tune: TuneDraft;
    searchTunes: TuneSearch;
    disabled: boolean;
    onChange: (next: TuneDraft) => void;
  } = $props();
  let previewId = $state('');
  let term = $state('');
  let page = $state<TunePage | null>(null);
  let busy = $state(false);
  let error = $state('');
  const search = async (index: number): Promise<void> => {
    previewId = '';
    busy = true;
    error = '';
    page = null;
    const result = await searchTunes(term, index);
    page = result?.kind === 'ok' ? result.value : null;
    error = result?.kind === 'failed' ? result.message : '';
    busy = false;
  };
  const select = (item: Tune): void => {
    onChange({
      ...tune,
      master: selectionOf(item),
    });
    page = null;
  };
  const detach = (): void => {
    const {
      tuneTitle,
      composerCreditOverride,
      arrangerCreditOverride,
      sourcePerformerCredit,
      linkUrl,
    } = tune;
    onChange({
      tuneTitle,
      composerCreditOverride,
      arrangerCreditOverride,
      sourcePerformerCredit,
      linkUrl,
    });
  };
  const field = 'border-input bg-background block w-full rounded-md border px-3 py-2';
</script>

<fieldset class="space-y-2 text-sm" {disabled}>
  <legend class="font-medium">曲マスタ</legend>
  {#if tune.master}
    {@const master = tune.master}
    <p class="break-all">{master.masterTitle} · {master.tuneId}</p>
    {#if unresolved(master)}
      <p role="alert">選んだ曲か別名を確認できません。紐付けを解除して選び直してください。</p>
    {/if}
    <label class="block"
      >表示する曲名
      <select
        class={field}
        disabled={master.masterTitle === ''}
        value={master.synonymId}
        onchange={(event) => {
          onChange({ ...tune, master: { ...master, synonymId: event.currentTarget.value } });
        }}
      >
        {#if unresolved(master) && master.synonymId}<option disabled value={master.synonymId}
            >確認できない選択</option
          >{/if}
        <option value="">曲マスタ · {master.masterTitle}</option>
        {#each Object.entries(master.synonyms) as [id, title] (id)}
          <option value={id}>別名 · {title}</option>
        {/each}
      </select>
    </label>
    <p>
      作曲・編曲の空欄には曲マスタの値を使います。曲ページが非公開でも、公開作品には選んだ曲名と作曲・編曲が表示されます。
    </p>
    <Button type="button" size="sm" variant="outline" onclick={detach}>紐付けを解除</Button>
  {:else}
    <div class="flex items-end gap-2">
      <label class="flex-1"
        >正式名で検索（無名曲は表示語）
        <input
          type="search"
          class={field}
          disabled={busy}
          bind:value={term}
          oninput={() => {
            page = null;
          }}
          onkeydown={(event) => {
            const submit = () => {
              event.preventDefault();
              void search(0);
            };
            const enter = event.isComposing ? null : event.key === 'Enter' ? submit : null;
            enter?.();
          }}
        />
      </label>
      <Button type="button" size="sm" variant="outline" disabled={busy} onclick={() => search(0)}
        >候補を検索</Button
      >
    </div>
    {#if error}<p role="alert">{error}</p>{/if}
    {#if page}
      {@const result = page}
      <p role="status">{result.totalElements}件</p>
      <ul class="space-y-2">
        {#each result.items as item (item.tuneId)}
          <li class="flex items-center gap-2">
            <div class="min-w-0 flex-1 break-all">
              <strong>{item.title}{item.unnamed ? '（無名曲）' : ''}</strong>
              <p>
                {[
                  item.tuneKind,
                  item.tuneType,
                  item.defaultComposerCredit,
                  item.defaultArrangerCredit,
                  item.defaultKey,
                  item.originalWorkTitle,
                  item.originalWorkCredit,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              <p class="text-muted-foreground">{item.tuneId}</p>
              {#if item.scoreAbc}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-expanded={previewId === item.tuneId}
                  onclick={() => {
                    previewId = previewId === item.tuneId ? '' : item.tuneId;
                  }}>{previewId === item.tuneId ? '譜面を閉じる' : '譜面を確認'}</Button
                >
                {#if previewId === item.tuneId}
                  {@const abc = item.scoreAbc}
                  {#await import('./ScorePreview.svelte')}
                    読み込んでいます。
                  {:then preview}
                    <preview.default source={abc} />
                  {:catch}
                    譜面を読み込めませんでした。
                  {/await}
                {/if}
              {/if}
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onclick={() => {
                select(item);
              }}>この曲を選ぶ</Button
            >
          </li>
        {/each}
      </ul>
      {#if result.totalPages > 1}
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={isFirstPage(result)}
          onclick={() => search(result.page - 1)}>前の候補</Button
        >
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={isLastPage(result)}
          onclick={() => search(result.page + 1)}>次の候補</Button
        >
      {/if}
    {/if}
  {/if}
</fieldset>
