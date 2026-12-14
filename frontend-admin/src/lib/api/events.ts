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
export const listEvents = (session: AdminSession, page = 0): Promise<ApiResult<EventPage>> =>
  request('GET', `/api/v1/admin/events?page=${String(page)}&size=20`, session);
export const getEvent = (session: AdminSession, id: string): Promise<ApiResult<EventDetail>> =>
  request('GET', `/api/v1/admin/events/${encodeURIComponent(id)}`, session);
export const createEvent = (session: AdminSession, name: string): Promise<ApiResult<EventDetail>> =>
  request('POST', '/api/v1/events', session, { name } satisfies Schemas['CreateEventRequest']);
export const renameEvent = (
  session: AdminSession,
  target: Target,
  name: string,
): Promise<ApiResult<EventDetail>> =>
  request('PUT', `/api/v1/events/${encodeURIComponent(target.id)}/name`, session, {
    name,
    expectedRevision: target.revision,
  } satisfies Schemas['RenameEventRequest']);
export const addEventDay = (
  session: AdminSession,
  target: Target,
  date: string | null,
): Promise<ApiResult<EventDetail>> =>
  request('POST', `/api/v1/events/${encodeURIComponent(target.id)}/days`, session, {
    date,
    expectedRevision: target.revision,
  } satisfies Schemas['AddEventDayRequest']);
export const correctEventDay = (
  session: AdminSession,
  target: Target,
  dayId: string,
  fields: DayFields,
): Promise<ApiResult<EventDetail>> =>
  request(
    'PUT',
    `/api/v1/events/${encodeURIComponent(target.id)}/days/${encodeURIComponent(dayId)}`,
    session,
    { ...fields, expectedRevision: target.revision } satisfies Schemas['CorrectEventDayRequest'],
  );
