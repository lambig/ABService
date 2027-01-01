import { request, requestNoContent } from './client';
import type { ApiResult } from './http';
import type { components } from './schema';
import type { AdminSession } from '$lib/session/credentials';
type Schemas = components['schemas'];
export type Tune = Schemas['TuneResponse'];
export type TunePage = Schemas['TuneListResponse'];
export type TuneFields = Schemas['CreateTuneRequest'];
const base = '/api/v1/tunes';
const path = (id: string) => `${base}/${encodeURIComponent(id)}`;
export type TuneUsage = Schemas['TuneUsageResponse'];
export const getTune = (session: AdminSession, id: string) =>
  request<Tune>('GET', path(id), session);
export const tuneUsages = async (
  session: AdminSession,
  id: string,
): Promise<ApiResult<{ tune: Tune; rows: readonly TuneUsage[] }>> => {
  const rows = await request<readonly TuneUsage[]>('GET', path(id) + '/usages', session);
  const tune = rows.kind === 'ok' ? await getTune(session, id) : rows;
  return rows.kind !== 'ok'
    ? rows
    : tune.kind !== 'ok'
      ? tune
      : { kind: 'ok', value: { tune: tune.value, rows: rows.value } };
};
export const listTunes = (session: AdminSession, title: string, page: number) =>
  request<TunePage>(
    'GET',
    `${base}?title=${encodeURIComponent(title.trim())}&page=${String(page)}&size=20`,
    session,
  );
export const saveTune = (session: AdminSession, tune: Tune | null, fields: TuneFields) =>
  tune === null
    ? request<Schemas['CreateTuneResponse']>('POST', base, session, fields)
    : request<Schemas['UpdateTuneResponse']>('PUT', path(tune.tuneId), session, {
        ...fields,
        expectedRevision: tune.revision,
      });
export const changePublication = (session: AdminSession, tune: Tune) =>
  request<Schemas['TunePublicationResponse']>(
    'POST',
    `${path(tune.tuneId)}/${tune.published ? 'unpublish' : 'publish'}?revision=${String(tune.revision)}`,
    session,
  );
export const deleteTune = (session: AdminSession, tune: Tune) =>
  requestNoContent('DELETE', `${path(tune.tuneId)}?revision=${String(tune.revision)}`, session);
export const textFields = [
  ['tuneType', 'タイプ'],
  ['defaultKey', 'キー'],
  ['defaultComposerCredit', '作曲'],
  ['defaultArrangerCredit', '編曲'],
  ['originalWorkTitle', '原曲名'],
  ['originalWorkCredit', '原曲のクレジット'],
] as const;
