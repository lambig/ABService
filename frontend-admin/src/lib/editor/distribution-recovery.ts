import type { DistributionContext } from '$lib/api/distributions';
import type { LineDraft } from '$lib/api/distribution-form';
import { objectOf, stringsOf } from '$lib/editor/editor-recovery';

/** 選んだ作品の識別と表示名、未保存の条件。API応答全体やセッションは含めない。 */
export type DistributionLineEdit = Readonly<{
  id: string | null;
  albumId: string;
  title: string;
  draft: LineDraft;
}>;
export type DistributionRecoveryValues = Readonly<{
  context: DistributionContext;
  lineEdit: DistributionLineEdit | null;
  /** 新規登録の結果が未確認なら、入力の復元だけで再送を許可しない。 */
  createResultUnverified: boolean;
}>;
const nullableString = (value: unknown): value is string | null =>
  [value === null, typeof value === 'string'].some(Boolean);
const contextOf = (value: unknown): DistributionContext | null => {
  const record = objectOf(value);
  const fields = stringsOf(['name', 'channel', 'distributor', 'region'], value);
  const startsOn = record?.startsOn;
  const endsOn = record?.endsOn;
  return fields !== null && nullableString(startsOn) && nullableString(endsOn)
    ? { ...fields, startsOn, endsOn }
    : null;
};
const lineOf = (value: unknown): DistributionLineEdit | null => {
  const record = objectOf(value);
  const fields = stringsOf(['albumId', 'title'], value);
  const draft = stringsOf(['amount', 'currencyCode', 'acquisitionMethod'], record?.draft);
  const id = record?.id;
  return fields !== null && draft !== null && nullableString(id) ? { ...fields, id, draft } : null;
};
/** 既知の欄だけを読み戻し、未完成の金額や日付を勝手に補正しない。 */
export const distributionRecoveryValues = (value: unknown): DistributionRecoveryValues | null => {
  const record = objectOf(value);
  const context = contextOf(record?.context);
  const lineEdit = lineOf(record?.lineEdit);
  const marker = record?.createResultUnverified;
  /* 旧形式には送信済みかを判別する情報がないため、新規登録の再送を許可しない。 */
  const createResultUnverified = marker === undefined ? true : marker;
  return context !== null &&
    [record?.lineEdit === null, lineEdit !== null].some(Boolean) &&
    typeof createResultUnverified === 'boolean'
    ? { context, lineEdit, createResultUnverified }
    : null;
};
