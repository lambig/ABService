import { request } from './client';
import type { AdminSession } from '$lib/session/credentials';
import type { ApiResult } from './http';
import type { components } from './schema';
type Schemas = components['schemas'];
export type EventDetail = Schemas['EventDetailResponse'];
export type EventDay = Schemas['EventDayResponse'];
export type EventPage = Schemas['EventListResponse'];
export type DayFields = Omit<EventDay, 'id'>;
type Target = Pick<EventDetail, 'id' | 'revision'>;
export const EVENT_STATUS = {
  NONE: '未設定',
  CONSIDERING: '検討中',
  APPLYING: '申込準備中',
  APPLIED: '申込済み',
  SELECTED: '当選',
  CONFIRMED: '参加確定',
  DECLINED: '不参加',
} as const satisfies Readonly<Record<EventDay['status'], string>>;
export const DECLINE_REASON = {
  NOT_SELECTED: '落選',
  CANCELLED_BY_USER: '参加辞退',
  EVENT_CANCELLED: '開催中止',
} as const satisfies Readonly<Record<NonNullable<EventDay['declineReason']>, string>>;
export const eventFailureText = (result: Exclude<ApiResult<unknown>, { kind: 'ok' }>): string =>
  result.kind === 'unauthorized'
    ? 'セッションが終了しました。再認証すると入力を続けられます。'
    : [
        result.problem?.detail ?? result.message,
        ...(result.problem?.errors ?? []).map((error) => `${error.field}: ${error.message}`),
      ].join('\n');
const nonEmpty = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;
const validSummary = (item: EventPage['items'][number] | null): boolean =>
  item !== null &&
  nonEmpty(item.id) &&
  nonEmpty(item.name) &&
  Number.isInteger(item.dayCount) &&
  item.dayCount >= 0;
export const listEvents = async (
  session: AdminSession,
  page = 0,
): Promise<ApiResult<EventPage>> => {
  const result = await request<EventPage>(
    'GET',
    `/api/v1/admin/events?page=${String(page)}&size=20`,
    session,
  );
  const value = result.kind === 'ok' ? result.value : null;
  return result.kind !== 'ok'
    ? result
    : value !== null &&
        value.page === page &&
        Number.isInteger(value.totalPages) &&
        value.totalPages >= 0 &&
        Array.isArray(value.items) &&
        value.items.every(validSummary) &&
        new Set(value.items.map((item) => item.id)).size === value.items.length
      ? result
      : {
          kind: 'failed',
          reason: 'invalid-response',
          message: '開催回一覧の応答を確認できません。',
        };
};
const validDay = (day: EventDay | null): boolean =>
  day !== null &&
  nonEmpty(day.id) &&
  [day.date === null, typeof day.date === 'string'].some(Boolean) &&
  typeof day.status === 'string' &&
  Object.hasOwn(EVENT_STATUS, day.status) &&
  [day.spaceNumber === null, typeof day.spaceNumber === 'string'].some(Boolean) &&
  [
    day.declineReason === null,
    typeof day.declineReason === 'string' && Object.hasOwn(DECLINE_REASON, day.declineReason),
  ].some(Boolean) &&
  typeof day.listingRequested === 'boolean';
/** 保存済みと扱う前に、編集を継続できる開催回と日程の応答かを確認する。 */
const detailResult = async (
  response: Promise<ApiResult<EventDetail>>,
  expectedId?: string,
): Promise<ApiResult<EventDetail>> => {
  const result = await response;
  const value = result.kind === 'ok' ? result.value : null;
  return result.kind !== 'ok'
    ? result
    : value !== null &&
        nonEmpty(value.id) &&
        [expectedId === undefined, value.id === expectedId].some(Boolean) &&
        nonEmpty(value.name) &&
        Number.isInteger(value.revision) &&
        value.revision >= 0 &&
        value.revision <= 2147483647 &&
        [value.country, value.region, value.locality, value.timeZone].every((part) =>
          part === null ? true : nonEmpty(part),
        ) &&
        (value.country === null
          ? [value.region, value.locality, value.timeZone].every((part) => part === null)
          : nonEmpty(value.region) && nonEmpty(value.locality)) &&
        Array.isArray(value.days) &&
        value.days.every(validDay) &&
        new Set(value.days.map((day) => day.id)).size === value.days.length
      ? result
      : { kind: 'failed', reason: 'invalid-response', message: '開催回の応答を確認できません。' };
};
export const getEvent = (session: AdminSession, id: string): Promise<ApiResult<EventDetail>> =>
  detailResult(
    request<EventDetail>('GET', `/api/v1/admin/events/${encodeURIComponent(id)}`, session),
    id,
  );
export const createEvent = (session: AdminSession, name: string): Promise<ApiResult<EventDetail>> =>
  detailResult(
    request<EventDetail>('POST', '/api/v1/events', session, {
      name,
    } satisfies Schemas['CreateEventRequest']),
  );
export const renameEvent = (
  session: AdminSession,
  target: Target,
  name: string,
): Promise<ApiResult<EventDetail>> =>
  detailResult(
    request<EventDetail>('PUT', `/api/v1/events/${encodeURIComponent(target.id)}/name`, session, {
      name,
      expectedRevision: target.revision,
    } satisfies Schemas['RenameEventRequest']),
    target.id,
  );
export const addEventDay = (
  session: AdminSession,
  target: Target,
  date: string | null,
): Promise<ApiResult<EventDetail>> =>
  detailResult(
    request<EventDetail>('POST', `/api/v1/events/${encodeURIComponent(target.id)}/days`, session, {
      date,
      expectedRevision: target.revision,
    } satisfies Schemas['AddEventDayRequest']),
    target.id,
  );
export const correctEventDay = (
  session: AdminSession,
  target: Target,
  dayId: string,
  fields: DayFields,
): Promise<ApiResult<EventDetail>> =>
  detailResult(
    request<EventDetail>(
      'PUT',
      `/api/v1/events/${encodeURIComponent(target.id)}/days/${encodeURIComponent(dayId)}`,
      session,
      { ...fields, expectedRevision: target.revision } satisfies Schemas['CorrectEventDayRequest'],
    ),
    target.id,
  );
export type PlaceDraft = { country: string; region: string; locality: string; timeZone: string };
export const writePlace = (
  session: AdminSession,
  target: Target,
  place: PlaceDraft | null,
): Promise<ApiResult<EventDetail>> => {
  const path = `/api/v1/events/${encodeURIComponent(target.id)}/location`;
  return detailResult(
    place === null
      ? request<EventDetail>(
          'DELETE',
          path + '?expectedRevision=' + String(target.revision),
          session,
        )
      : request<EventDetail>('PUT', path, session, {
          expectedRevision: target.revision,
          country: place.country,
          region: place.region.trim(),
          locality: place.locality.trim(),
          ...(place.country === 'JP'
            ? { timeZone: 'Asia/Tokyo' }
            : place.timeZone.trim() === ''
              ? {}
              : { timeZone: place.timeZone.trim() }),
        } satisfies Schemas['SetEventLocationRequest']),
    target.id,
  );
};
