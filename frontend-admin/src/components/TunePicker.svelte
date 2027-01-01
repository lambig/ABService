<script lang="ts">
  import { Button } from '$components/ui/button/index.js';
  import { applySessionResult, storedSession } from '$lib/session/credentials';
  import { isFirstPage, isLastPage } from '$lib/api/list-page';
  import { listTunes, type Tune, type TunePage } from '$lib/api/tunes';
  import type { TuneDraft } from '$lib/api/track-form';

  const {
    tune,
    disabled,
    onChange,
  }: {
    tune: TuneDraft;
    disabled: boolean;
    onChange: (next: TuneDraft) => void;
  } = $props();
  let term = $state('');
  let page = $state<TunePage | null>(null);
  let busy = $state(false);
  let error = $state('');
  const search = async (index: number): Promise<void> => {
    const current = storedSession();
    busy = true;
    error = '';
    page = null;
    const result = current === null ? null : await listTunes(current, term, index);
    const applied =
      current !== null &&
      result !== null &&
      applySessionResult(current, result, () => {
        page = result.kind === 'ok' ? result.value : null;
        error = result.kind === 'failed' ? result.message : '';
        return result.kind !== 'unauthorized';
      });
    error = applied === true ? error : 'セッションが終了しました。再認証してください。';
    busy = false;
  };
  const select = (item: Tune): void => {
    onChange({
      ...tune,
      master: {
        tuneId: item.tuneId,
        masterTitle: item.title,
        synonymId: '',
        synonyms: item.synonyms,
        defaultComposerCredit: item.defaultComposerCredit ?? '',
        defaultArrangerCredit: item.defaultArrangerCredit ?? '',
      },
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
    <label class="block"
      >表示する曲名
      <select
        class={field}
        value={master.synonymId}
        onchange={(event) => {
          onChange({ ...tune, master: { ...master, synonymId: event.currentTarget.value } });
        }}
      >
        <option value="">正式名 · {master.masterTitle}</option>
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
        >正式名で検索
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
              <strong>{item.title}</strong>
              <p>
                {[
                  item.tuneKind,
                  item.tuneType,
                  item.defaultComposerCredit,
                  item.defaultArrangerCredit,
                  item.defaultKey,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              <p class="text-muted-foreground">{item.tuneId}</p>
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
