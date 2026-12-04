/** ビルド内の公開API照会を、本文の読取りまたはキャンセル完了まで1件ずつ進める。 */
export const createJsonFetcher = (
  baseUrl: string,
  fetcher: typeof fetch = fetch,
  options: { readonly memoize?: boolean } = {},
) => {
  const queue = { tail: Promise.resolve() };

  const request = <T>(path: string): Promise<T> => {
    const result = queue.tail.then(async () => {
      const response = await fetcher(`${baseUrl}${path}`);
      const body: unknown = response.ok
        ? await response.json()
        : await Promise.resolve(response.body?.cancel()).then(() =>
            Promise.reject(
              new Error(`GET ${path} が失敗しました（HTTP ${String(response.status)}）`),
            ),
          );
      return body as T;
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
