import { request } from './client';
import type { AdminSession } from '$lib/session/credentials';
import type { ApiResult } from './http';

import type { components } from './schema';

type Schemas = components['schemas'];
export type DistributionDetail = Schemas['DistributionDetailResponse'];
export type DistributionLine = Schemas['DistributionLineResponse'];
export type DistributionSummary = Schemas['DistributionSummaryResponse'];
export type DistributionPage = Schemas['DistributionListResponse'];
export type DistributionPrice = Schemas['DistributionPriceResponse'];
export type DistributionContext = Pick<
  DistributionDetail,
  'name' | 'channel' | 'distributor' | 'region' | 'startsOn' | 'endsOn'
>;
export type DistributionLineFields = Pick<DistributionLine, 'price' | 'acquisitionMethod'>;
/** 一覧・詳細のどちらからも、読んだ世代をそのまま更新条件へ渡す。 */
type DistributionTarget = Pick<DistributionDetail, 'id' | 'revision'>;

export const DISTRIBUTION_STATUS = {
  DRAFT: '草案',
  CONFIRMED: '確定',
  CANCELLED: '取消済み',
} as const satisfies Readonly<Record<Schemas['DistributionStatusResponse'], string>>;

export const distributionFailureText = (
  result: Exclude<ApiResult<unknown>, { kind: 'ok' }>,
): string =>
  result.kind === 'unauthorized'
    ? 'セッションが終了しました。再認証すると入力を続けられます。'
    : [
        result.problem?.detail ?? result.message,
        ...(result.problem?.errors ?? []).map((error) => `${error.field}: ${error.message}`),
      ].join('\n');

export const listDistributions = (
  session: AdminSession,
  page = 0,
): Promise<ApiResult<DistributionPage>> =>
  request('GET', `/api/v1/admin/distributions?page=${String(page)}&size=20`, session);
const nonBlank = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;
const nullableText = (value: unknown): boolean =>
  value === null ? true : typeof value === 'string';
const validPrice = (price: DistributionPrice | null): boolean =>
  price === null
    ? true
    : typeof price === 'object' &&
      Number.isInteger(price.amount) &&
      price.amount >= 0 &&
      price.amount <= 2147483647 &&
      nonBlank(price.currencyCode);
const validLine = (line: DistributionLine | null): boolean =>
  line !== null &&
  nonBlank(line.id) &&
  nonBlank(line.albumId) &&
  nullableText(line.albumTitle) &&
  (line.albumPublic === null ? true : typeof line.albumPublic === 'boolean') &&
  validPrice(line.price) &&
  nullableText(line.acquisitionMethod) &&
  nullableText(line.albumReferenceLostAt);
/** 関連付けの応答も編集内容全体を置き換えるため、明細まで確認する。 */
const validDetail = (value: DistributionDetail | null, id: string): value is DistributionDetail =>
  value !== null &&
  value.id === id &&
  Number.isInteger(value.revision) &&
  value.revision >= 0 &&
  value.revision <= 2147483647 &&
  nonBlank(value.name) &&
  nonBlank(value.channel) &&
  typeof value.distributor === 'string' &&
  typeof value.region === 'string' &&
  nullableText(value.startsOn) &&
  nullableText(value.endsOn) &&
  typeof value.status === 'string' &&
  Object.hasOwn(DISTRIBUTION_STATUS, value.status) &&
  (value.eventId === null
    ? value.eventName === null
    : nonBlank(value.eventId) && nonBlank(value.eventName)) &&
  Array.isArray(value.lines) &&
  value.lines.every(validLine) &&
  new Set(value.lines.map((line) => line.id)).size === value.lines.length;
export const getDistribution = async (
  session: AdminSession,
  id: string,
): Promise<ApiResult<DistributionDetail>> => {
  const result = await request<DistributionDetail>(
    'GET',
    `/api/v1/admin/distributions/${encodeURIComponent(id)}`,
    session,
  );
  return result.kind !== 'ok'
    ? result
    : validDetail(result.value, id)
      ? result
      : { kind: 'failed', reason: 'invalid-response', message: '頒布機会の詳細を確認できません。' };
};
export const createDistribution = (
  session: AdminSession,
  fields: DistributionContext,
): Promise<ApiResult<DistributionDetail>> =>
  request(
    'POST',
    '/api/v1/distributions',
    session,
    fields satisfies Schemas['CreateDistributionRequest'],
  );
export const updateDistributionContext = (
  session: AdminSession,
  target: DistributionTarget,
  fields: DistributionContext,
): Promise<ApiResult<DistributionDetail>> =>
  request('PUT', `/api/v1/distributions/${encodeURIComponent(target.id)}/context`, session, {
    ...fields,
    expectedRevision: target.revision,
  } satisfies Schemas['ChangeDistributionContextRequest']);
export const changeDistributionEvent = async (
  session: AdminSession,
  target: DistributionTarget,
  eventId: string | null,
): Promise<ApiResult<DistributionDetail>> => {
  const path = `/api/v1/distributions/${encodeURIComponent(target.id)}/event`;
  const result = await (eventId === null
    ? request<DistributionDetail>(
        'DELETE',
        `${path}?expectedRevision=${String(target.revision)}`,
        session,
      )
    : request<DistributionDetail>('PUT', `${path}/${encodeURIComponent(eventId)}`, session, {
        expectedRevision: target.revision,
      } satisfies Schemas['DistributionRevisionRequest']));
  const value = result.kind === 'ok' ? result.value : null;
  return result.kind !== 'ok'
    ? result
    : validDetail(value, target.id) && value.eventId === eventId && value.revision > target.revision
      ? result
      : {
          kind: 'failed',
          reason: 'invalid-response',
          message: '開催回の関連付け結果を確認できません。',
        };
};
export const addDistributionLine = (
  session: AdminSession,
  target: DistributionTarget,
  albumId: string,
  fields: DistributionLineFields,
): Promise<ApiResult<DistributionDetail>> =>
  request('POST', `/api/v1/distributions/${encodeURIComponent(target.id)}/lines`, session, {
    ...fields,
    albumId,
    expectedRevision: target.revision,
  } satisfies Schemas['AddDistributionLineRequest']);
export const updateDistributionLine = (
  session: AdminSession,
  target: DistributionTarget,
  lineId: string,
  fields: DistributionLineFields,
): Promise<ApiResult<DistributionDetail>> =>
  request(
    'PUT',
    `/api/v1/distributions/${encodeURIComponent(target.id)}/lines/${encodeURIComponent(lineId)}`,
    session,
    {
      ...fields,
      expectedRevision: target.revision,
    } satisfies Schemas['CorrectDistributionLineRequest'],
  );
export const deleteDistributionLine = (
  session: AdminSession,
  target: DistributionTarget,
  lineId: string,
): Promise<ApiResult<DistributionDetail>> =>
  request(
    'DELETE',
    `/api/v1/distributions/${encodeURIComponent(target.id)}/lines/${encodeURIComponent(lineId)}?expectedRevision=${String(target.revision)}`,
    session,
  );
export const transitionDistribution = (
  session: AdminSession,
  target: DistributionTarget,
  operation: 'confirm' | 'cancel',
): Promise<ApiResult<DistributionDetail>> =>
  request('POST', `/api/v1/distributions/${encodeURIComponent(target.id)}/${operation}`, session, {
    expectedRevision: target.revision,
  } satisfies Schemas['DistributionRevisionRequest']);
