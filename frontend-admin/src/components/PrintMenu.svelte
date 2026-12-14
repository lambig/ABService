<script lang="ts">
  import { tick } from 'svelte';
  import ApiKeyForm from '$components/ApiKeyForm.svelte';
  import SessionControls from '$components/SessionControls.svelte';
  import { Button } from '$components/ui/button/index.js';
  import { request } from '$lib/api/client';
  import { distributionFailureText } from '$lib/api/distributions';
  import { applySessionResult, storedSession, type AdminSession } from '$lib/session/credentials';
  import {
    DISTRIBUTION_LIST_PATH,
    editDistributionPath,
    editAlbumPath,
    editEventPath,
  } from '$lib/navigation/paths';
  import {
    choicesFor,
    validMenu,
    missing,
    move,
    price,
    reason,
    type Menu,
    type Choice,
  } from '$lib/menu';

  const id = new URLSearchParams(window.location.search).get('distributionId') ?? '';
  let session = $state<AdminSession | null>(null);
  let menu = $state.raw<Menu | null>(null);
  let rows = $state.raw<Choice[]>([]);
  let day = $state('');
  let busy = $state(false);
  let message = $state<string | null>(null);
  let paper = $state<HTMLElement>();
  let width = $state(0);
  let size = $state(0);
  let height = $state(0);
  let room = $state(0);
  let cancelWait = $state<(() => void) | null>(null);
  let broken = $state(false);
  let printing = $state(false);
  const included = $derived(rows.filter((row) => row.include));
  const eventDay = $derived(menu?.days.find((item) => item.id === day));
  const scale = $derived(size > 0 ? Math.min(1, width / size) : 1);
  const overflow = $derived(height > room);
  const warning = $derived(menu === null ? '' : reason(menu, day, included));
  const update = (index: number, values: Partial<Choice>): void => {
    rows = rows.map((row, i) => (i === index ? { ...row, ...values } : row));
  };
  const clear = (): void => {
    cancelWait?.();
    cancelWait = null;
    session = null;
    menu = null;
    rows = [];
    day = '';
    message = null;
    busy = false;
    printing = false;
  };
  const display = (data: Menu): void => {
    const previous = menu;
    rows = choicesFor(data, previous === null ? null : rows);
    day = data.days.some((item) => item.id === day)
      ? day
      : previous === null && data.days.length === 1
        ? data.days[0].id
        : '';
    menu = data;
    broken = false;
    message =
      previous === null
        ? null
        : '元情報が変わりました。掲載作品と短文を確認し、もう一度印刷してください。';
  };

  /** 検査時も印刷時も同じ紙面を使う。未読込の画像や欠けた行は印刷しない。 */
  const inspect = async (sheet: HTMLElement, current: AdminSession): Promise<void> => {
    await tick();
    const images = Array.from(sheet.querySelectorAll('img'));
    const ready = Promise.all([
      document.fonts.ready,
      ...images.map((image) => image.decode()),
    ]).then(
      () => 'ready' as const,
      () => 'failed' as const,
    );
    const cancelled = new Promise<'cancelled'>((resolve) => {
      cancelWait = () => {
        resolve('cancelled');
      };
    });
    const result = await Promise.race([ready, cancelled]);
    const inactive = session !== current ? true : sheet !== paper;
    const finish = async (): Promise<void> => {
      cancelWait = null;
      broken = [images.length !== included.length, result === 'failed'].some(Boolean);
      const fits =
        sheet.scrollHeight <= sheet.clientHeight &&
        sheet.scrollWidth <= sheet.clientWidth &&
        height <= room;
      message =
        result === 'cancelled'
          ? '印刷を中止しました。掲載対象を確認して再試行できます。'
          : fits
            ? null
            : '紙面の幅または高さを超えています。掲載対象を減らしてください。';
      printing =
        session === current &&
        sheet === paper &&
        warning === '' &&
        result === 'ready' &&
        images.length === included.length &&
        fits;
      await tick();
      const print =
        printing && session === current
          ? () => {
              window.print();
            }
          : () => undefined;
      try {
        print();
      } finally {
        printing = false;
        busy = false;
      }
    };
    await (inactive ? undefined : finish());
  };
  const load = async (current: AdminSession, print = false): Promise<void> => {
    session = current;
    busy = true;
    message = null;
    const result = await request<Menu>(
      'GET',
      `/api/v1/admin/distributions/${encodeURIComponent(id)}/menu`,
      current,
    );
    applySessionResult(current, result, () => {
      const accept = (): void => {
        const same = result.kind === 'ok' && JSON.stringify(result.value) === JSON.stringify(menu);
        const show = same
          ? () => undefined
          : result.kind === 'ok'
            ? () => {
                display(result.value);
              }
            : () => undefined;
        show();
        const sheet = paper;
        const proceed =
          print && same && sheet !== undefined
            ? () => {
                void inspect(sheet, current);
              }
            : () => {
                busy = false;
              };
        proceed();
      };
      const fail = (): void => {
        const reset = result.kind === 'unauthorized' ? clear : () => undefined;
        reset();
        message =
          result.kind === 'ok' ? '頒布機会を確認できません。' : distributionFailureText(result);
        busy = false;
      };
      const finish = result.kind === 'ok' && validMenu(result.value, id) ? accept : fail;
      finish();
    });
  };
  const reload = (print: boolean): void => {
    void (session === null ? undefined : load(session, print));
  };
  const initial = storedSession();
  void (initial !== null && id !== '' ? load(initial) : undefined);
</script>

<div class="menu-controls">
  <SessionControls onLogout={clear} />
  <a class="text-sm underline" href={DISTRIBUTION_LIST_PATH}>頒布に戻る</a>
  <h1 class="mt-4 text-xl font-medium">お品書き</h1>
  {#if id === ''}<p>頒布機会を選んでください。</p>
  {:else if session === null}
    <ApiKeyForm {message} onSubmit={(current: AdminSession) => void load(current)} />
  {:else}
    <p class="my-2 text-sm">
      A4縦・1枚。掲載順・新作・紹介文はこの画面だけの設定です。印刷は下のボタンから用紙をA4、倍率を100%にして行ってください。
    </p>
    {#if message}<p role="alert" class="my-2 font-medium">{message}</p>{/if}
    {#if busy}<p role="status">元情報と紙面を確認しています…</p>{/if}
    {#if menu === null && message !== null}<Button
        onclick={() => {
          reload(false);
        }}>読み直す</Button
      >{/if}
  {/if}
</div>
{#if menu !== null && session !== null}
  <div class="workspace">
    <section class="menu-controls space-y-4">
      <h2 class="font-semibold">{menu.name.trim() ? menu.name : '頒布機会'}</h2>
      <div class="flex flex-wrap gap-3 text-sm underline">
        <a href={editDistributionPath(menu.id)}>頒布条件を編集</a>
        {#if menu.eventId}<a href={editEventPath(menu.eventId)}>開催回を編集</a>{/if}
      </div>
      <fieldset disabled={busy} class="min-w-0 space-y-3">
        <label class="block text-sm"
          >参加日とスペース
          <select class="mt-1 block w-full rounded-md border p-2" bind:value={day}>
            <option value="">参加確定日を選択</option>
            {#each menu.days as item (item.id)}
              <option value={item.id}
                >{item.occursOn ?? '日付未定'}
                {item.spaceNumber.trim() ? item.spaceNumber : 'スペース未登録'}</option
              >
            {/each}
          </select>
        </label>
        <p class="text-sm">掲載 {included.length} / {rows.length} 点</p>
        {#each rows as row, index (row.line.id)}
          {@const line = row.line}
          <fieldset class="min-w-0 space-y-2 rounded-md border p-3 text-sm">
            <legend class="max-w-full px-1 font-medium wrap-anywhere"
              >{line.title.trim() ? line.title : '作品名未登録'}</legend
            >
            <div class="flex flex-wrap items-center gap-3">
              <label
                ><input
                  type="checkbox"
                  checked={row.include}
                  onchange={(e) => {
                    update(index, { include: e.currentTarget.checked });
                  }}
                /> 掲載</label
              >
              <label
                ><input
                  type="checkbox"
                  disabled={row.include ? undefined : true}
                  checked={row.isNew}
                  onchange={(e) => {
                    update(index, { isNew: e.currentTarget.checked });
                  }}
                /> 新作</label
              >
              <Button
                variant="outline"
                size="sm"
                disabled={index === 0}
                onclick={() => {
                  rows = move(rows, index, -1);
                }}>上へ</Button
              >
              <Button
                variant="outline"
                size="sm"
                disabled={index === rows.length - 1}
                onclick={() => {
                  rows = move(rows, index, 1);
                }}>下へ</Button
              >
            </div>
            {#if missing(line).length > 0}
              <p>
                未登録 {missing(line).join('・')}
                <a class="underline" href={editAlbumPath(line.albumId)}>作品を編集</a>
              </p>
            {/if}
            {#if line.intros.length > 0}
              <label
                >紹介文
                <select
                  class="block w-full rounded-md border p-2"
                  disabled={row.include ? undefined : true}
                  value={row.intro?.articleId ?? ''}
                  onchange={(e) => {
                    const value = e.currentTarget.value;
                    update(index, {
                      intro: line.intros.find((item) => item.articleId === value) ?? null,
                    });
                  }}
                >
                  <option value="">載せない</option>
                  {#each line.intros as intro (intro.articleId)}<option value={intro.articleId}
                      >{intro.title.trim() ? intro.title : '見出しなし'} {intro.introShort}</option
                    >{/each}
                </select>
              </label>
            {:else}<p class="text-muted-foreground">紹介文の候補なし</p>{/if}
          </fieldset>
        {:else}
          <p>掲載できる公開作品がありません。</p>
        {/each}
      </fieldset>
      <div aria-live="polite" class="space-y-2 text-sm">
        {#if warning}<p>{warning}</p>{/if}
        {#if overflow}<p class="text-destructive font-medium">
            A4縦1枚に収まりません。掲載対象を減らしてください。
          </p>{/if}
        {#if broken}<p>
            ジャケットまたはフォントを読み込めません。掲載対象を確認して再試行してください。
          </p>{/if}
      </div>
      <div class="flex flex-wrap gap-2">
        {#if cancelWait !== null}<Button
            variant="outline"
            onclick={() => {
              cancelWait?.();
            }}>印刷を中止</Button
          >{/if}
        <Button
          disabled={busy}
          variant="outline"
          onclick={() => {
            reload(false);
          }}>再取得</Button
        >
        <Button
          disabled={[busy, overflow, warning !== ''].some(Boolean)}
          onclick={() => {
            reload(true);
          }}>印刷・PDF保存</Button
        >
      </div>
    </section>
    <div class="preview" bind:clientWidth={width}>
      <div class="frame" style:height={`${String((size * scale * 296.5) / 210)}px`}>
        <article
          class="paper"
          class:printing
          aria-label="お品書きの紙面"
          bind:this={paper}
          bind:offsetWidth={size}
          bind:clientHeight={room}
          style:transform={`scale(${String(scale)})`}
        >
          <div bind:offsetHeight={height}>
            <div class="heading">
              <p>{menu.eventName} {eventDay?.occursOn ?? ''}</p>
              <strong>{eventDay?.spaceNumber ?? 'スペース未選択'}</strong>
            </div>
            <div class="name">
              <h2>{menu.distributor}</h2>
              <span>お品書き</span>
            </div>
            {#each included as row (row.line.id)}
              <section class="work">
                {#if row.line.coverImageUrl}
                  <img src={row.line.coverImageUrl} alt={row.line.title} />
                {:else}<div class="missing">画像未登録</div>{/if}
                <div class="text">
                  <h3>
                    {#if row.isNew}<span>新作</span>{/if}{row.line.title}
                  </h3>
                  {#if row.intro}<p>{row.intro.introShort}</p>{/if}
                  <div class="terms">
                    <p>{row.line.acquisitionMethod}</p>
                    <b>{price(row.line)}</b>
                  </div>
                </div>
              </section>
            {/each}
          </div>
        </article>
      </div>
    </div>
  </div>
{/if}

<style>
  .workspace {
    display: grid;
    gap: 1.4rem;
    align-items: start;
    margin-top: 1rem;
    grid-template-columns: minmax(0, 1fr);
  }
  @media screen and (min-width: 850px) {
    .workspace {
      grid-template-columns: minmax(17rem, 1fr) minmax(0, 2fr);
    }
    .preview {
      position: sticky;
      top: 1rem;
    }
  }
  .preview {
    min-width: 0;
    background: #e8eceb;
    border: 10px solid #e8eceb;
  }
  .frame {
    position: relative;
    overflow: hidden;
  }
  .paper {
    position: absolute;
    inset: 0 auto auto 0;
    width: 210mm;
    height: 296.5mm;
    color: #172f30;
    background: white;
    transform-origin: top left;
    overflow-wrap: anywhere;
    font:
      500 12pt/1.45 'Yu Gothic',
      Meiryo,
      'Noto Sans CJK JP',
      sans-serif;
  }
  .paper > div {
    padding: 13mm;
  }
  .heading,
  .name,
  .terms {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 4mm;
  }
  .heading {
    color: #115d59;
    border-top: 2mm solid;
    padding-top: 3mm;
    font-size: 14pt;
    font-weight: 700;
  }
  .heading strong {
    font-size: 23pt;
    line-height: 1.2;
  }
  .name {
    border-bottom: 0.7mm solid;
    padding: 1.5mm 0 4mm;
  }
  .name h2 {
    font-size: 28pt;
    line-height: 1.2;
    font-weight: 900;
  }
  .name span {
    font-size: 14pt;
    letter-spacing: 0.18em;
    white-space: nowrap;
  }
  .work {
    display: grid;
    grid-template-columns: 43mm minmax(0, 1fr);
    gap: 6mm;
    border-bottom: 0.35mm solid #a3b5b3;
    padding: 5mm 0;
  }
  .work img,
  .missing {
    width: 43mm;
    height: 43mm;
    object-fit: contain;
  }
  .missing {
    border: 1px dashed;
    display: grid;
    place-items: center;
  }
  .text {
    display: flex;
    flex-direction: column;
    gap: 1mm;
  }
  .text h3 {
    font-weight: 800;
    font-size: 19pt;
    line-height: 1.3;
  }
  .text h3 span {
    display: inline-block;
    font-size: 12pt;
    color: #ba3722;
    border: 0.5mm solid;
    padding: 0.3mm 2mm;
    margin-right: 2mm;
    vertical-align: 2pt;
  }
  .terms {
    margin-top: auto;
    align-items: end;
    font-weight: 700;
  }
  .terms b {
    font-size: 26pt;
    line-height: 1.1;
    letter-spacing: -0.02em;
    color: #115d59;
  }
  @media print {
    .workspace,
    .preview,
    .frame {
      display: block;
      margin: 0;
      border: 0;
      position: static;
      height: auto !important;
      overflow: visible;
      background: white;
    }
    .paper {
      position: static;
      transform: none !important;
    }
    .paper:not(.printing) {
      display: none;
    }
  }
</style>
