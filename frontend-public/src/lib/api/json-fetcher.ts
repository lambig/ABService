/** ビルド内の公開API照会を、本文の読取りまたはキャンセル完了まで1件ずつ進める。 */
export const createJsonFetcher = (
  baseUrl: string,
  fetcher: typeof fetch = fetch,
  options: { readonly memoize?: boolean; readonly timeoutMs?: number } = {},
) => {
  const queue = { tail: Promise.resolve() };
  const timeoutMs = options.timeoutMs ?? 30_000;

  const request = <T>(path: string): Promise<T> => {
    const result = queue.tail.then(async () => {
      /* 待機列の時間を含めず、接続・本文読取り・キャンセルを同じ期限で終える。 */
      const controller = new AbortController();
      const timeoutError = new Error(
        `GET ${path} がタイムアウトしました（${String(timeoutMs)} ms）`,
      );
      const timer = setTimeout(() => {
        controller.abort(timeoutError);
      }, timeoutMs);
      try {
        const response = await fetcher(`${baseUrl}${path}`, { signal: controller.signal });
        const body: unknown = response.ok
          ? await response.json()
          : await Promise.resolve(response.body?.cancel()).then(() =>
              Promise.reject(
                new Error(`GET ${path} が失敗しました（HTTP ${String(response.status)}）`),
              ),
            );
        return body as T;
      } catch (cause) {
        throw controller.signal.aborted ? timeoutError : cause;
      } finally {
        clearTimeout(timer);
      }
    });
    /* 複数ページから共有するI/O待ち行列の末尾だけを更新し、取得結果や公開データは変更しない。 */
    /* eslint-disable-next-line functional/immutable-data -- 同時に呼ばれるビルド時I/Oを同じ待ち行列へ追加するため */
    queue.tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  };

  const responses = new Map<string, Promise<unknown>>();
  const memoized = <T>(path: string): Promise<T> => {
    const result = responses.get(path) ?? request<T>(path);
    /* 進行中・成功・失敗を同じビルドで共有し、失敗後に別の内容で部分的に成功させない。 */
    /* eslint-disable-next-line functional/immutable-data -- ビルド単位のI/O結果を同じパスの呼出元で共有するため */
    responses.set(path, result);
    return result as Promise<T>;
  };
  return options.memoize === true ? memoized : request;
};
