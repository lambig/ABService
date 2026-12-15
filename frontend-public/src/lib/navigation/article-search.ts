/** 一覧の公開日と月の境界を日本時間に揃える。 */
const monthFormat = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Tokyo',
  year: 'numeric',
  month: '2-digit',
});
export const publicMonth = (publishedAt: string | null): string =>
  publishedAt === null ? '' : monthFormat.format(new Date(publishedAt));
export type SearchEntry = Readonly<{ month: string; tags: readonly string[] }>;
export const searchEntries = (
  entries: readonly SearchEntry[],
  params: URLSearchParams,
): readonly number[] => {
  const month = params.get('month') ?? '';
  const tags = params.getAll('tag');
  return entries.flatMap((item, index) =>
    [month === '', month === item.month].some(Boolean) &&
    tags.every((tag) => item.tags.includes(tag))
      ? [index]
      : [],
  );
};
