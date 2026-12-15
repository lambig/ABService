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
    albumProfilePath,
    editEventPath,
  } from '$lib/navigation/paths';
  import {
    choicesFor,
    captionFor,
    tag,
    sortByClassification,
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
        <Button
          variant="outline"
          size="sm"
          onclick={() => {
            rows = sortByClassification(rows);
          }}>先頭の分類で並べる</Button
        >
        <p class="text-sm">
          トラッド → オリジナル → アレンジ（原作名順） → 未分類。同じ分類では今の順序を保ちます。
        </p>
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
            <a
              class="underline"
              href={albumProfilePath(line.albumId)}
              target="_blank"
              rel="noopener">分類とひとことを編集（別タブ）</a
            >
            <label
              >紹介文
              <select
                class="block w-full rounded-md border p-2"
                disabled={row.include ? undefined : true}
                value={row.useAlbum ? 'album' : (row.intro?.articleId ?? '')}
                onchange={(e) => {
                  const value = e.currentTarget.value;
                  update(index, {
                    useAlbum: value === 'album',
                    intro: line.intros.find((item) => item.articleId === value) ?? null,
                  });
                }}
              >
                <option value="album"
                  >アルバム {line.caption.trim() ? line.caption : '未登録（省略）'}</option
                >
                <option value="">載せない</option>
                {#each line.intros as intro (intro.articleId)}<option value={intro.articleId}
                    >{intro.title.trim() ? intro.title : '見出しなし'} {intro.introShort}</option
                  >{/each}
              </select>
            </label>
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
            <header class="heading">
              <svg aria-hidden="true" viewBox="0 0 1000 153" preserveAspectRatio="none">
                <path d="M0 0H146L70 153H0Z" fill="#087972" />
                <circle cx="66" cy="80" r="81" fill="#d34327" />
                {#each Array.from({ length: 12 }, (_, index) => index) as i (i)}
                  <circle
                    cx="66"
                    cy="80"
                    r={32 + i * 3.5}
                    stroke="#ffe8ab"
                    stroke-width=".8"
                    fill="none"
                  />
                {/each}
                <circle cx="66" cy="80" r="26" fill="#ffbe45" />
                <circle cx="66" cy="80" r="6" fill="#142741" />
                {#each Array.from({ length: 10 }, (_, index) => index) as i (i)}
                  <path
                    d={`M440 ${String(142 + i * 2)} Q590 ${String(125 - i * 7)} 656 ${String(78 + i * 5)} T900 ${String(16 + i * 5)}`}
                    stroke={i < 5 ? '#087972' : '#ffbe45'}
                    stroke-width="2.4"
                    fill="none"
                  />
                {/each}
                <path
                  d="M598 21l3 9 9 3-9 3-3 9-3-9-9-3 9-3z M679 48l4 12 12 4-12 4-4 12-4-12-12-4 12-4z M721 17l2 7 7 2-7 2-2 7-2-7-7-2 7-2z M554 75l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"
                  fill="#ffbe45"
                />
                <path
                  d="M776 0H1000V153H776L788 141L776 129 788 117 776 105 788 93 776 81 788 69 776 57 788 45 776 33 788 21Z"
                  fill="#ffbe45"
                />
              </svg>
              <div class="name">
                <p>{menu.eventName} {eventDay?.occursOn ?? ''}</p>
                <h2>{menu.distributor}</h2>
              </div>
              <div class="space">スペース<strong>{eventDay?.spaceNumber ?? '未選択'}</strong></div>
            </header>
            <p class="banner">お品書き</p>
            <div
              class="catalog"
              class:short={[included.length <= 12, included.length === 16].some(Boolean)}
              class:dense={included.length > 15}
            >
              {#each included as row (row.line.id)}
                <section class="work" class:fresh={row.isNew}>
                  <div class="pair">
                    {#if row.line.coverImageUrl}
                      <img src={row.line.coverImageUrl} alt={row.line.title} />
                    {:else}<div class="missing">画像未登録</div>{/if}
                    {#if [row.isNew, row.line.classifications.length, captionFor(row)].some(Boolean)}
                      <div class="note">
                        {#if row.isNew}<span class="tag premiere">新作</span>{/if}
                        {#each row.line.classifications as entry (JSON.stringify(entry))}<span
                            class="tag">{tag(entry)}</span
                          >{/each}
                        {#if captionFor(row)}<p>{captionFor(row)}</p>{/if}
                      </div>
                    {/if}
                  </div>
                  <h3>{row.line.title}</h3>
                  <div class="terms">
                    <p>{row.line.acquisitionMethod}</p>
                    <b>{price(row.line)}</b>
                  </div>
                </section>
              {/each}
            </div>
            <div class="edge"></div>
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
    color: #142741;
    background: white;
    transform-origin: top left;
    overflow-wrap: anywhere;
    font:
      500 10pt/1.3 'Yu Gothic',
      Meiryo,
      'Noto Sans CJK JP',
      sans-serif;
    print-color-adjust: exact;
  }
  .paper > div {
    padding: 8mm;
  }
  .heading {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 22%;
    align-items: center;
    min-height: 30mm;
    background: #142741;
    isolation: isolate;
    font-size: 9pt;
    font-weight: bold;
  }
  .heading svg {
    position: absolute;
    width: 100%;
    height: 100%;
    z-index: -1;
  }
  .name {
    margin: 2mm 0 2mm 33mm;
    color: #fff1bc;
    max-width: 52%;
  }
  .name h2 {
    font:
      bold 19pt/1.3 'Yu Mincho',
      'Noto Serif CJK JP',
      serif;
    color: white;
  }
  .space {
    margin: 2mm 3mm;
    padding: 1.5mm 0;
    text-align: center;
    border-block: 0.65mm dotted;
  }
  .space strong {
    display: block;
    font-size: 18pt;
    line-height: 1.2;
  }
  .banner {
    display: flex;
    align-items: center;
    gap: 3mm;
    color: #087972;
    font-size: 9pt;
    font-weight: bold;
    letter-spacing: 0.45em;
    height: 8mm;
  }
  .banner::before,
  .banner::after {
    content: '';
    flex: 1;
    height: 1mm;
    border-block: 0.25mm solid;
  }
  /* 内容が多い行は自然に伸ばし、印刷前の実寸検査で超過を検出する。 */
  .catalog {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    grid-auto-rows: minmax(47.6mm, auto);
    min-height: 238mm;
    align-content: stretch;
    column-gap: 4mm;
  }
  .catalog:has(.work:nth-child(-n + 9):last-child) {
    min-height: 0;
  }
  .dense {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
  .work {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    position: relative;
    gap: 0.7mm;
    padding: 1.55mm 0.45mm;
    border-bottom: 0.25mm solid #7ea3a2;
  }
  .pair {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 2mm;
    min-height: 27mm;
  }
  .pair img,
  .missing {
    flex: none;
    width: 17.7mm;
    height: 24.5mm;
    object-fit: contain;
  }
  .fresh img,
  .fresh .missing {
    width: 19.5mm;
    height: 27mm;
  }
  .short img {
    width: 22mm;
    height: 31mm;
  }
  .short .fresh img {
    width: 24.2mm;
    height: 34.1mm;
  }
  .missing {
    border: 1px dashed;
    display: grid;
    place-items: center;
  }
  .note {
    flex: 1;
    min-width: 0;
    font-size: 9pt;
    line-height: 1.4;
  }
  .tag {
    display: inline-block;
    max-width: 100%;
    border: 0.23mm solid #087972;
    color: #085851;
    background: #edf8ef;
    border-radius: 1mm;
    font-size: 7pt;
    line-height: 1.25;
    font-weight: 700;
    padding: 0.16mm 0.6mm;
    margin: 0 0.4mm 0.55mm 0;
  }
  .dense .note {
    font-size: 7.5pt;
    line-height: 1.27;
  }
  .work h3 {
    font-size: 11pt;
    font-weight: 800;
    line-height: 1.14;
    text-wrap: balance;
  }
  .dense h3 {
    font-size: 10.1pt;
  }
  .premiere {
    color: #a4230d;
    background: #ffead5;
    border-color: #bf361d;
    padding-inline: 1mm;
    font-weight: 800;
  }
  .terms {
    display: flex;
    align-items: center;
    gap: 1mm;
    font-size: 8pt;
    color: #087972;
    font-weight: bold;
  }
  .terms::before {
    content: '';
    flex: 1;
    border-bottom: 0.35mm dotted #998d80;
  }
  .terms p {
    order: -1;
  }
  .terms b {
    font:
      bold 12.6pt/1.1 Arial,
      sans-serif;
    color: #142741;
  }
  .edge {
    margin-top: 1mm;
    height: 1.15mm;
    background: repeating-linear-gradient(
      -46deg,
      #087972 0 1.8mm,
      white 1.8mm 2.6mm,
      #ffbe45 2.6mm 4.4mm,
      white 4.4mm 5.2mm,
      #d34327 5.2mm 7mm,
      white 7mm 7.8mm
    );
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
