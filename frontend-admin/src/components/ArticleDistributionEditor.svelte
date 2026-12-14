<script lang="ts">
  import { Button } from '$components/ui/button/index.js';
  import { changeArticleDistribution } from '$lib/api/client';
  import {
    DISTRIBUTION_STATUS,
    distributionFailureText,
    getDistribution,
    listDistributions,
    type DistributionPage,
    type DistributionSummary,
  } from '$lib/api/distributions';
  import { isStaleRevisionConflict } from '$lib/api/http';
  import { isFirstPage, isLastPage } from '$lib/api/list-page';
  import { applySessionResult, type AdminSession } from '$lib/session/credentials';

  type Props = {
    session: AdminSession;
    articleId: string;
    expectedRevision: number;
    distributionIds: readonly string[];
    disabled: boolean;
    onBusy: (busy: boolean) => void;
    onUnauthorized: (message: string) => void;
    onChanged: (ids: readonly string[], revision: number) => void;
    onConflict: () => void;
    onUnknown: () => void;
  };
  const {
    session,
    articleId,
    expectedRevision,
    distributionIds,
    disabled,
    onBusy,
    onUnauthorized,
    onChanged,
    onConflict,
    onUnknown,
  }: Props = $props();
  let page = $state<DistributionPage | null>(null);
  let loading = $state(false);
  let message = $state<string | null>(null);
  type Label = Pick<
    DistributionSummary,
    'name' | 'channel' | 'status' | 'startsOn' | 'distributor'
  >;
  const label = (item: Label): string =>
    [item.name, item.channel, item.distributor, item.startsOn, DISTRIBUTION_STATUS[item.status]]
      .filter(Boolean)
      .join(' / ');

  /** 選択中の機会は候補のページに関係なく表示する。 */
  const describe = async (current: AdminSession, id: string): Promise<string> => {
    const result = await getDistribution(current, id);
    applySessionResult(current, result, () => {
      const notify =
        result.kind === 'unauthorized'
          ? () => {
              onUnauthorized(distributionFailureText(result));
            }
          : () => undefined;
      notify();
    });
    return result.kind === 'ok' ? label(result.value) : distributionFailureText(result);
  };

  const load = async (index: number): Promise<void> => {
    const current = session;
    loading = true;
    message = null;
    const result = await listDistributions(current, index);
    applySessionResult(current, result, () => {
      loading = false;
      page = result.kind === 'ok' ? result.value : page;
      message = result.kind === 'ok' ? null : distributionFailureText(result);
      const notify =
        result.kind === 'unauthorized'
          ? () => {
              onUnauthorized(distributionFailureText(result));
            }
          : () => undefined;
      notify();
    });
  };

  const isObject = (value: unknown): boolean => typeof value === 'object' && value !== null;

  const change = async (id: string, method: 'PUT' | 'DELETE'): Promise<void> => {
    const current = session;
    const revision = expectedRevision;
    const expected =
      method === 'PUT' ? [...distributionIds, id] : distributionIds.filter((value) => value !== id);
    message = null;
    onBusy(true);
    const result = await changeArticleDistribution(current, articleId, id, revision, method);
    onBusy(false);
    applySessionResult(current, result, () => {
      const valid =
        result.kind === 'ok' &&
        isObject(result.value) &&
        result.value.articleId === articleId &&
        Number.isInteger(result.value.revision) &&
        result.value.revision > revision &&
        Array.isArray(result.value.distributionIds) &&
        result.value.distributionIds.length === expected.length &&
        expected.every((item) => result.value.distributionIds.includes(item));
      const uncertain =
        result.kind === 'failed' &&
        [result.reason !== 'http', (result.status ?? 500) >= 500].some(Boolean);
      message =
        result.kind !== 'ok'
          ? distributionFailureText(result)
          : valid
            ? null
            : '変更結果を確認できません。未保存の入力を控え、記事を読み直してください。';
      const notify =
        result.kind === 'ok'
          ? valid
            ? () => {
                onChanged(result.value.distributionIds, result.value.revision);
              }
            : onUnknown
          : result.kind === 'unauthorized'
            ? () => {
                onUnauthorized(distributionFailureText(result));
              }
            : uncertain
              ? onUnknown
              : isStaleRevisionConflict(result)
                ? onConflict
                : () => undefined;
      notify();
    });
  };
</script>

<section aria-label="記事で言及する頒布機会" class="space-y-3 rounded-md border p-4">
  <h2 class="font-medium">頒布機会</h2>
  <p class="text-muted-foreground text-sm">
    参照の変更はすぐに保存されます。頒布条件や紹介する作品は変わりません。機会の情報は公開記事には表示されません。
  </p>
  {#if message !== null}
    <p role="alert" class="text-destructive text-sm">{message}</p>
  {/if}
  <ul class="space-y-2" aria-label="参照中の頒布機会">
    {#each distributionIds as id (id)}
      {@const description = describe(session, id)}
      <li class="flex flex-wrap items-center justify-between gap-2 text-sm">
        <div>
          {#await description}読み込んでいます…{:then name}{name}{/await}
          <small class="text-muted-foreground block break-all">{id}</small>
        </div>
        <Button
          type="button"
          variant="outline"
          disabled={[disabled, loading].some(Boolean)}
          onclick={() => void change(id, 'DELETE')}>参照を外す</Button
        >
      </li>
    {/each}
  </ul>
  <Button
    type="button"
    variant="outline"
    disabled={[disabled, loading].some(Boolean)}
    onclick={() => void load(0)}>頒布機会を探す</Button
  >
  {#if page !== null}
    <ul class="space-y-2" aria-label="頒布機会の候補">
      {#each page.items as item (item.id)}
        <li class="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-sm">
          <div>
            {label(item)}<small class="text-muted-foreground block break-all">{item.id}</small>
          </div>
          {#if distributionIds.includes(item.id)}
            <span>参照中</span>
          {:else}
            <Button
              type="button"
              disabled={[disabled, loading].some(Boolean)}
              onclick={() => void change(item.id, 'PUT')}>この記事で参照する</Button
            >
          {/if}
        </li>
      {:else}
        <li>頒布機会はありません。</li>
      {/each}
    </ul>
    <div class="flex items-center gap-3">
      <Button
        type="button"
        variant="outline"
        disabled={[disabled, loading, isFirstPage(page)].some(Boolean)}
        onclick={() => void load((page?.page ?? 1) - 1)}>前の候補</Button
      >
      <Button
        type="button"
        variant="outline"
        disabled={[disabled, loading, isLastPage(page)].some(Boolean)}
        onclick={() => void load((page?.page ?? 0) + 1)}>次の候補</Button
      >
      <Button
        type="button"
        variant="ghost"
        disabled={loading}
        onclick={() => {
          page = null;
        }}>候補を閉じる</Button
      >
    </div>
  {/if}
</section>
