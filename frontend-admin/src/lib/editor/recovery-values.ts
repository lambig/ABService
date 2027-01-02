import { ALBUM_FIELD_PATHS, type AlbumDraft, type ExternalAudioDraft } from '$lib/api/album-form';
import { ARTICLE_FIELD_PATHS } from '$lib/api/article-form';
import { TUNE_FIELDS, type TrackDraft, type TuneDraft } from '$lib/api/track-form';
import { objectOf, stringsOf } from '$lib/editor/editor-recovery';

/** 作品のフォーム入力。アップロード中のFile・署名付きURL・セッションは保存しない。 */
export type AlbumRecoveryValues = Readonly<{
  tuneLinks?: true;
  draft: AlbumDraft;
  coverImageUrl: string | null;
  audios: readonly ExternalAudioDraft[];
  tracks: readonly TrackDraft[];
}>;
/** 記事のタグ・作品参照は別の確定済み操作なので復旧入力へ混ぜない。 */
export const articleRecoveryValues = (value: unknown) => stringsOf(ARTICLE_FIELD_PATHS, value);

const arrayOf = <T>(value: unknown, decode: (entry: unknown) => T | null): readonly T[] | null => {
  const entries = Array.isArray(value) ? (value as readonly unknown[]).map(decode) : null;
  return entries?.every((entry) => entry !== null) === true ? entries : null;
};
/** 出典演奏欄の追加前に保存した下書きも読み込む。 */
const tuneOf = (value: unknown): TuneDraft | null => {
  const record = objectOf(value);
  const fields = stringsOf(TUNE_FIELDS, { sourcePerformerCredit: '', ...record });
  const raw = objectOf(record?.master);
  const master = stringsOf(
    ['tuneId', 'synonymId', 'masterTitle', 'defaultComposerCredit', 'defaultArrangerCredit'],
    raw,
  );
  const names = objectOf(raw?.synonyms);
  const synonyms = names === null ? null : stringsOf(Object.keys(names), names);
  return record?.master === undefined
    ? fields
    : fields !== null && master !== null && synonyms !== null && master.tuneId !== ''
      ? { ...fields, master: { ...master, synonyms } }
      : null;
};
const nullableString = (value: unknown): value is string | null =>
  [value === null, typeof value === 'string'].some(Boolean);
const nullableKey = (value: unknown): value is number | null =>
  [value === null, typeof value === 'number' && Number.isSafeInteger(value) && value > 0].some(
    Boolean,
  );
const trackOf = (value: unknown): TrackDraft | null => {
  const record = objectOf(value);
  const fields = stringsOf(['title', 'artistDisplayName', 'artistSortKey', 'sectionTitle'], {
    sectionTitle: '',
    ...record,
  });
  const sectionKey = record?.sectionKey ?? null;
  const validSection =
    sectionKey === null ? fields?.sectionTitle === '' : typeof record?.sectionTitle === 'string';
  const tunes = arrayOf(record?.tunes, tuneOf);
  const trackId = record?.trackId;
  return fields !== null &&
    tunes !== null &&
    nullableString(trackId) &&
    nullableKey(sectionKey) &&
    validSection
    ? { ...fields, trackId, sectionKey, tunes }
    : null;
};
const audioOf = (value: unknown): ExternalAudioDraft | null => {
  const record = objectOf(value);
  const fields = stringsOf(['url'], value);
  const externalAudioId = record?.externalAudioId;
  return fields !== null && nullableString(externalAudioId) ? { ...fields, externalAudioId } : null;
};
/** スキーマ検証後に既知の欄だけを投影し、未知の保存値をフォームへ持ち込まない。 */
export const albumRecoveryValues = (value: unknown): AlbumRecoveryValues | null => {
  const record = objectOf(value);
  const draft = stringsOf(ALBUM_FIELD_PATHS, record?.draft);
  const rawLinks = objectOf(record?.draft)?.storeLinks;
  const storeLinks =
    rawLinks === undefined
      ? undefined
      : arrayOf(rawLinks, (link) => stringsOf(['label', 'url'], link));
  const coverImageUrl = record?.coverImageUrl;
  const audios = arrayOf(record?.audios, audioOf);
  const tracks = arrayOf(record?.tracks, trackOf);
  return draft !== null &&
    storeLinks !== null &&
    audios !== null &&
    tracks !== null &&
    nullableString(coverImageUrl)
    ? {
        draft: storeLinks === undefined ? draft : { ...draft, storeLinks },
        audios,
        tracks,
        coverImageUrl,
        ...(record?.tuneLinks === true ? { tuneLinks: true as const } : {}),
      }
    : null;
};
