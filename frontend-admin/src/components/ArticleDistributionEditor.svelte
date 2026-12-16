<script lang="ts">
  import { validSupplement } from '$lib/api/article-events';
  import { Button } from '$components/ui/button/index.js';
  import {
    changeArticleDistribution,
    selectArticleDays,
    getArticle,
    type AdminArticleDetail,
  } from '$lib/api/client';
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

  import { getEvent, EVENT_STATUS, eventFailureText, type EventDay } from '$lib/api/events';
  type Props = {
    session: AdminSession;
    articleId: string;
    expectedRevision: number;
    distributionIds: readonly string[];
    selected: AdminArticleDetail['events'];
    disabled: boolean;
    onBusy: (busy: boolean) => void;
    onUnauthorized: (message: string) => void;
    onChanged: (
      ids: readonly string[],
      revision: number,
      value?: Pick<AdminArticleDetail, 'events' | 'eventDetails'>,
    ) => void;
    onConflict: () => void;
    onUnknown: () => void;
  };
  const {
    session,
    articleId,
    expectedRevision,
    distributionIds,
    selected,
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
  const describe = async (current: AdminSession, id: string) => {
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
    return result.kind === 'ok'
      ? {
          unavailable: false,
          label: label(result.value),
          eventId: result.value.status === 'CONFIRMED' ? result.value.eventId : null,
        }
      : { unavailable: true, label: distributionFailureText(result), eventId: null };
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

  const chosen = (id: string): string[] =>
    selected.filter((day) => day.distributionId === id).map((day) => day.dayId);
  const canList = (day: EventDay): boolean =>
    day.date !== null &&
    day.listingRequested &&
    ['APPLIED', 'SELECTED', 'CONFIRMED'].includes(day.status);
  const openDays = async (id: string, eventId: string | null): Promise<void> => {
    const current = session;
    loading = true;
    message = null;
    const result = eventId === null ? null : await getEvent(current, eventId);
    loading = false;
    const show = (): void => {
      const value = result?.kind === 'ok' ? result.value : null;
      const available = value?.days.filter(canList) ?? [];
      const selectedDays = chosen(id);
      selection = {
        id,
        name: value?.name ?? '日程の掲載を解除',
        available,
        dayIds: selectedDays.filter((dayId) => available.some((day) => day.id === dayId)),
        missing: selectedDays.some((dayId) => available.every((day) => day.id !== dayId)),
      };
    };
    const finish =
      result === null
        ? show
        : () => {
            applySessionResult(current, result, () => {
              message = result.kind === 'ok' ? null : eventFailureText(result);
              const apply =
                result.kind === 'ok'
                  ? show
                  : result.kind === 'unauthorized'
                    ? () => {
                        onUnauthorized(eventFailureText(result));
                      }
                    : () => undefined;
              apply();
            });
          };
    finish();
  };
  type Selection = {
    id: string;
    name: string;
    available: EventDay[];
    dayIds: string[];
    missing: boolean;
  };
  let reloadKey = $state(0);
  let selection = $state<Selection | null>(null);
  const same = (left: readonly string[], right: readonly string[]): boolean =>
    left.length === right.length && right.every((id) => left.includes(id));

  const change = async (
    id: string,
    method: 'PUT' | 'DELETE' | 'DAYS',
    days: string[] = [],
  ): Promise<void> => {
    const others = (rows: AdminArticleDetail['events']): string[] =>
      rows
        .filter((row) => row.distributionId !== id)
        .map((row) => JSON.stringify([row.distributionId, row.dayId]));
    const unchanged = others(selected);
    const current = session;
    const revision = expectedRevision;
    const expected =
      method === 'DAYS'
        ? distributionIds
        : method === 'PUT'
          ? [...distributionIds, id]
          : distributionIds.filter((value) => value !== id);
    message = null;
    onBusy(true);
    const result =
      method === 'DAYS'
        ? await selectArticleDays(current, articleId, id, revision, days)
        : await changeArticleDistribution(current, articleId, id, revision, method);
    const refresh = [method === 'DAYS', method === 'DELETE' && chosen(id).length > 0].some(Boolean);
    const check = result.kind === 'ok' && refresh ? await getArticle(current, articleId) : null;
    onBusy(false);
    applySessionResult(current, check?.kind === 'unauthorized' ? check : result, () => {
      const valid =
        result.kind === 'ok' &&
        isObject(result.value) &&
        (check === null
          ? true
          : check.kind === 'ok' &&
            validSupplement(check.value, articleId) &&
            check.value.revision === result.value.revision &&
            same(check.value.distributionIds, expected) &&
            same(others(check.value.events), unchanged) &&
            same(
              check.value.events.filter((row) => row.distributionId === id).map((row) => row.dayId),
              days,
            )) &&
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
        check?.kind === 'unauthorized'
          ? () => {
              onUnknown();
              onUnauthorized(distributionFailureText(check));
            }
          : result.kind === 'ok'
            ? valid
              ? () => {
                  selection = null;
                  onChanged(
                    result.value.distributionIds,
                    result.value.revision,
                    check?.kind === 'ok'
                      ? { events: check.value.events, eventDetails: check.value.eventDetails }
                      : undefined,
                  );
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
                  : method === 'DAYS' && result.status === 409
                    ? () => {
                        selection = null;
                        reloadKey += 1;
                        message =
                          '掲載条件が変わりました。頒布機会を確認し、掲載日程を選び直してください。';
                      }
                    : () => undefined;
      notify();
    });
  };
</script>

<section aria-label="記事で言及する頒布機会" class="space-y-3 rounded-md border p-4">
  <h2 class="font-medium">頒布機会</h2>
  <p class="text-muted-foreground text-sm">
    参照の変更はすぐに保存されます。頒布条件や紹介する作品は変わりません。確定した機会の「掲載日程」から選んだ日だけ、記事に催事情報が載ります。
  </p>
  {#if message !== null}
    <p role="alert" class="text-destructive text-sm">{message}</p>
  {/if}
  <ul class="space-y-2" aria-label="参照中の頒布機会">
    {#each distributionIds as id (id)}
      {#key reloadKey}
        {@const description = describe(session, id)}
        <li class="flex flex-wrap items-center justify-between gap-2 text-sm">
          <div>
            {#await description}読み込んでいます…{:then info}{info.label}
              {#if info.unavailable}
                <Button
                  type="button"
                  variant="outline"
                  {disabled}
                  onclick={() => {
                    reloadKey += 1;
                  }}>頒布機会を再取得</Button
                >
              {:else if [info.eventId !== null, chosen(id).length > 0].some(Boolean)}
                <Button
                  type="button"
                  variant="outline"
                  disabled={[disabled, loading, selection !== null].some(Boolean)}
                  onclick={() => void openDays(id, info.eventId)}
                  >掲載日程（{chosen(id).length}日選択）</Button
                >
              {/if}{/await}
            <small class="text-muted-foreground block break-all">{id}</small>
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={[disabled, loading, selection !== null].some(Boolean)}
            onclick={() => void change(id, 'DELETE')}>参照を外す</Button
          >
          {#if selection?.id === id}
            {@const current = selection}
            <fieldset {disabled} class="w-full space-y-3 rounded-md border p-3">
              <legend class="font-medium">{current.name}</legend>
              <p>掲載したい参加日を選んでください。開催後も記事に残ります。</p>
              {#if current.missing}<p>
                  掲載条件を満たさなくなった日があります。保存すると選択から外れます。
                </p>{/if}
              {#each current.available as day (day.id)}
                <label class="flex items-center gap-2"
                  ><input type="checkbox" value={day.id} bind:group={current.dayIds} />{day.date}
                  {day.spaceNumber ?? EVENT_STATUS[day.status]}</label
                >
              {:else}<p>掲載できる日程がありません。</p>{/each}
              <div class="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onclick={() => {
                    selection = { ...current, dayIds: current.available.map((day) => day.id) };
                  }}>全日を選択</Button
                >
                <Button
                  type="button"
                  variant="outline"
                  onclick={() => {
                    selection = { ...current, dayIds: [] };
                  }}>全解除</Button
                >
                <Button
                  type="button"
                  disabled={same(current.dayIds, chosen(id))}
                  onclick={() => void change(id, 'DAYS', current.dayIds)}>掲載日程を保存</Button
                >
                <Button
                  type="button"
                  variant="ghost"
                  onclick={() => {
                    selection = null;
                  }}>閉じる</Button
                >
              </div>
            </fieldset>
          {/if}
        </li>
      {/key}
    {/each}
  </ul>
  <Button
    type="button"
    variant="outline"
    disabled={[disabled, loading, selection !== null].some(Boolean)}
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
              disabled={[disabled, loading, selection !== null].some(Boolean)}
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
