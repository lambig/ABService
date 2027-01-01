import type { ApiResult } from '$lib/api/http';
import type { Master, TrackDraft, TuneDraft } from '$lib/api/track-form';
import { getTune, type Tune, type TunePage } from '$lib/api/tunes';
import type { AdminSession } from '$lib/session/credentials';

export type TuneSearch = (term: string, page: number) => Promise<ApiResult<TunePage> | undefined>;

export const selectionOf = (item: Tune, synonymId = ''): Master => ({
  tuneId: item.tuneId,
  masterTitle: item.title,
  synonymId,
  synonyms: item.synonyms,
  defaultComposerCredit: item.defaultComposerCredit ?? '',
  defaultArrangerCredit: item.defaultArrangerCredit ?? '',
});

const refreshed = (row: TuneDraft, items: ReadonlyMap<string, Tune>): TuneDraft => {
  const master = row.master;
  const item = master === undefined ? undefined : items.get(master.tuneId);
  return master === undefined
    ? row
    : {
        ...row,
        master:
          item === undefined
            ? {
                tuneId: master.tuneId,
                synonymId: master.synonymId,
                masterTitle: '',
                synonyms: {},
                defaultComposerCredit: '',
                defaultArrangerCredit: '',
              }
            : selectionOf(item, master.synonymId),
      };
};
export const unresolved = (master: Master): boolean =>
  [
    master.masterTitle === '',
    master.synonymId !== '' && master.synonyms[master.synonymId] === undefined,
  ].some(Boolean);

export const refreshTracks = (tracks: readonly TrackDraft[], items: ReadonlyMap<string, Tune>) =>
  tracks.map((track) => ({ ...track, tunes: track.tunes.map((row) => refreshed(row, items)) }));

/** 同じ曲の再登場は一度の照会で解決する。退避後に消えた選択も勝手に正式名へ戻さない。 */
export const reloadSelections = async (session: AdminSession, tracks: readonly TrackDraft[]) => {
  const ids = new Set(
    tracks.flatMap((track) =>
      track.tunes.flatMap((row) => (row.master ? [row.master.tuneId] : [])),
    ),
  );
  const results = await Promise.all(Array.from(ids, (id) => getTune(session, id)));
  const items = new Map(
    results.flatMap((result) =>
      result.kind === 'ok' ? [[result.value.tuneId, result.value] as const] : [],
    ),
  );
  return {
    expired: results.find((result) => result.kind === 'unauthorized'),
    tracks: refreshTracks(tracks, items),
  };
};
