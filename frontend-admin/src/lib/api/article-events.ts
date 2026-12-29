import type { AdminArticleDetail } from './client';

type Selection = AdminArticleDetail['events'][number];
type Detail = AdminArticleDetail['eventDetails'][number];
const nonBlank = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;
const nullableText = (value: unknown): boolean =>
  value === null ? true : typeof value === 'string';
const calendarDate = (value: string): boolean => {
  const parsed = new Date(value + 'T00:00:00Z');
  return (
    Number.isFinite(parsed.valueOf()) &&
    parsed.toISOString().slice(0, 10) === value &&
    parsed.getUTCFullYear() > 0
  );
};
const validDay = (day: Detail['days'][number] | null): boolean =>
  day !== null &&
  nonBlank(day.date) &&
  /^\d{4}-\d{2}-\d{2}$/.test(day.date) &&
  calendarDate(day.date) &&
  nullableText(day.spaceNumber);
const validDetail = (item: Detail | null): boolean =>
  item !== null &&
  nonBlank(item.name) &&
  nullableText(item.country) &&
  nullableText(item.region) &&
  nullableText(item.locality) &&
  Array.isArray(item.days) &&
  item.days.length > 0 &&
  item.days.every(validDay);
const validSelection = (row: Selection | null): boolean =>
  row !== null &&
  nonBlank(row.distributionId) &&
  nonBlank(row.dayId) &&
  typeof row.visible === 'boolean';

const validMenuAlbum = (item: AdminArticleDetail['menuAlbums'][number] | null): boolean =>
  item !== null &&
  nonBlank(item.albumId) &&
  nonBlank(item.title) &&
  typeof item.published === 'boolean';

/** 欠損した応答で既存の日程やお品書きを上書きしない。 */
export const validSupplement = (
  article: AdminArticleDetail | null,
  id: string,
): article is AdminArticleDetail =>
  article !== null &&
  article.articleId === id &&
  Number.isInteger(article.revision) &&
  Array.isArray(article.distributionIds) &&
  article.distributionIds.every(nonBlank) &&
  Array.isArray(article.events) &&
  article.events.every(validSelection) &&
  article.events.every((row) => article.distributionIds.includes(row.distributionId)) &&
  new Set(article.events.map((row) => JSON.stringify([row.distributionId, row.dayId]))).size ===
    article.events.length &&
  Array.isArray(article.eventDetails) &&
  article.eventDetails.every(validDetail) &&
  Array.isArray(article.menuAlbums) &&
  article.menuAlbums.every(validMenuAlbum) &&
  new Set(article.menuAlbums.map((item) => item.albumId)).size === article.menuAlbums.length;

/** 版が同じなら参照・選択の集合も同じ。掲載可否と表示内容は催事の側で変わる。 */
export const sameSelections = (
  ids: readonly string[],
  rows: readonly Selection[],
  article: AdminArticleDetail,
): boolean => {
  const selected = new Set(rows.map((row) => JSON.stringify([row.distributionId, row.dayId])));
  return (
    ids.length === article.distributionIds.length &&
    ids.every((id) => article.distributionIds.includes(id)) &&
    selected.size === article.events.length &&
    article.events.every((row) => selected.has(JSON.stringify([row.distributionId, row.dayId])))
  );
};
