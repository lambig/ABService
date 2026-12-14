<script lang="ts">
  import ApiKeyForm from '$components/ApiKeyForm.svelte';
  import SessionControls from '$components/SessionControls.svelte';
  import { Button } from '$components/ui/button/index.js';
  import {
    DISTRIBUTION_STATUS,
    distributionFailureText,
    listDistributions,
    type DistributionPage,
  } from '$lib/api/distributions';
  import { EMPTY_PAGE, isFirstPage, isLastPage } from '$lib/api/list-page';
  import { applySessionResult, storedSession, type AdminSession } from '$lib/session/credentials';
  import { NEW_DISTRIBUTION_PATH, editDistributionPath, menuPath } from '$lib/navigation/paths';

  let session = $state<AdminSession | null>(null);
  let page = $state<DistributionPage>(EMPTY_PAGE);
  let busy = $state(false);
  let loaded = $state(false);
  let message = $state<string | null>(null);

  const load = async (current: AdminSession, index: number): Promise<void> => {
    session = current;
    busy = true;
    message = null;
    const result = await listDistributions(current, index);
    applySessionResult(current, result, () => {
      busy = false;
      page = result.kind === 'ok' ? result.value : page;
      loaded = result.kind === 'ok';
      message = result.kind === 'ok' ? null : distributionFailureText(result);
      session = result.kind === 'unauthorized' ? null : session;
    });
  };
  const changePage = (index: number): void => {
    const current = session;
    void (current === null ? undefined : load(current, index));
  };
  const initial = storedSession();
  void (initial === null ? undefined : load(initial, 0));
</script>

<SessionControls
  onLogout={() => {
    session = null;
    page = EMPTY_PAGE;
    loaded = false;
    busy = false;
    message = null;
  }}
/>
<div class="mb-5 flex items-center justify-between gap-3">
  <h1 class="text-xl font-medium">頒布</h1>
  <a class="text-sm underline" href={NEW_DISTRIBUTION_PATH}>頒布機会を登録</a>
</div>
{#if session === null}
  <ApiKeyForm {message} onSubmit={(current: AdminSession) => void load(current, page.page)} />
{:else if busy}
  <p role="status">読み込んでいます。</p>
{:else if message !== null}
  <p class="text-destructive text-sm whitespace-pre-line" role="alert">{message}</p>
  <Button
    type="button"
    onclick={() => {
      changePage(page.page);
    }}>読み直す</Button
  >
{:else if loaded}
  <p class="mb-3 text-sm">{page.totalElements}件</p>
  {#if page.items.length === 0}<p>頒布機会はありません。</p>{/if}
  <ul class="space-y-3">
    {#each page.items as item (item.id)}
      <li class="border-border rounded-md border p-4">
        <a class="font-medium underline" href={editDistributionPath(item.id)}>{item.name}</a>
        <p class="mt-2 text-sm">
          {DISTRIBUTION_STATUS[item.status]} / {item.channel} / {item.distributor} / {item.region}
        </p>
        <p class="text-muted-foreground text-sm">
          {item.startsOn ?? '開始未定'} 〜 {item.endsOn ?? '終了未定'} / 明細{item.lineCount}件
        </p>
        <a class="mt-2 inline-block text-sm underline" href={menuPath(item.id)}>お品書きを作る</a>
      </li>
    {/each}
  </ul>
  <div class="mt-4 flex items-center gap-3">
    <Button
      type="button"
      variant="outline"
      disabled={isFirstPage(page)}
      onclick={() => {
        changePage(page.page - 1);
      }}>前へ</Button
    >
    <span class="text-sm"
      >{page.totalPages === 0 ? 0 : page.page + 1} / {page.totalPages}ページ</span
    >
    <Button
      type="button"
      variant="outline"
      disabled={isLastPage(page)}
      onclick={() => {
        changePage(page.page + 1);
      }}>次へ</Button
    >
  </div>
{/if}
