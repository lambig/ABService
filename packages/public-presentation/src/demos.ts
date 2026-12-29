import { escape } from "./html";

/** 公開用の版だけを受け取る。任意のURLやストレージのキーを再生先にしない。 */
export type Demo = Readonly<{ version: string }>;

const versionPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const renderDemos = (demos: readonly Demo[], title: string): string =>
  demos.filter(({ version }) => versionPattern.test(version)).map(({ version }, index, list) => {
    const number = list.length > 1 ? ` ${String(index + 1)}` : "";
    const label = `${escape(title)} の試聴${number}`;
    return `<div data-demo="${version}" class="space-y-2"><button hidden type="button" class="rounded-full border px-5 py-3" aria-label="${label}を再生">▶ 試聴する${number}</button><audio hidden controls preload="none" class="w-full" aria-label="${label}"></audio><p role="status" class="text-sm"></p></div>`;
  }).join("");

const attach = (button: HTMLButtonElement, player: HTMLAudioElement, message: Element, version: string): void => {
  /* eslint-disable functional/immutable-data -- ブラウザの再生要素は操作後にだけ音源と接続する。 */
  const failed = (): void => {
    message.textContent = "試聴できませんでした。時間をおいて再度お試しください。";
    button.hidden = false;
    player.hidden = true;
  };
  button.hidden = false;
  player.addEventListener("error", failed);
  button.addEventListener("click", () => {
    message.textContent = "";
    player.src = `/demos/${version}.m4a`;
    player.hidden = false;
    button.hidden = true;
    player.focus();
    // NOTE: 読み込み中の一時停止でも play は AbortError になるため、操作を維持し、実際の取得失敗は error で扱う。
    void player.play().catch((reason: unknown) => {
      const interrupted = typeof reason === "object" && reason !== null && "name" in reason && reason.name === "AbortError";
      const handle = interrupted ? () => undefined : failed;
      handle();
    });
  });
  /* eslint-enable functional/immutable-data -- DOMの更新はここまで。 */
};

/** プレビュー文書はスクリプト禁止のため、親画面からも同じ処理を取り付ける。 */
export const connectDemos = (root: ParentNode): void => {
  Array.from(root.querySelectorAll<HTMLElement>("[data-album-audio] > [data-demo]")).flatMap((row) => {
    const version = row.dataset.demo ?? "";
    const button = row.querySelector<HTMLButtonElement>("button[hidden]");
    const player = row.querySelector("audio");
    const message = row.querySelector('[role="status"]');
    return button !== null && player !== null && message !== null && versionPattern.test(version)
      ? [{ button, player, message, version }]
      : [];
  }).forEach(({ button, player, message, version }) => {
    attach(button, player, message, version);
  });
};
