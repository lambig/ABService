import type {
  DistributionContext,
  DistributionLineFields,
  DistributionPrice,
} from './distributions';

export const EMPTY_DISTRIBUTION_CONTEXT: DistributionContext = {
  name: '',
  channel: '',
  distributor: '',
  region: '',
  startsOn: null,
  endsOn: null,
};
export const contextOf = (value: DistributionContext): DistributionContext => ({
  name: value.name,
  channel: value.channel,
  distributor: value.distributor,
  region: value.region,
  startsOn: value.startsOn,
  endsOn: value.endsOn,
});
export type LineDraft = Readonly<{
  amount: string;
  currencyCode: string;
  acquisitionMethod: string;
}>;
export const lineDraftOf = (line: DistributionLineFields): LineDraft => ({
  amount: line.price === null ? '' : String(line.price.amount),
  currencyCode: line.price?.currencyCode ?? 'JPY',
  acquisitionMethod: line.acquisitionMethod ?? '',
});
/** 空欄は未定。0 と混同せず、整数の最小単位だけを受け付ける。 */
export const priceOf = (draft: LineDraft): DistributionPrice | null =>
  draft.amount.trim() === ''
    ? null
    : { amount: Number(draft.amount), currencyCode: draft.currencyCode };
export const lineFieldsOf = (draft: LineDraft): DistributionLineFields => ({
  price: priceOf(draft),
  acquisitionMethod: draft.acquisitionMethod.trim() === '' ? null : draft.acquisitionMethod,
});
export const priceInputError = (draft: LineDraft): string | null =>
  draft.amount.trim() === ''
    ? null
    : /^\d+$/u.test(draft.amount) && Number.isSafeInteger(Number(draft.amount))
      ? null
      : '頒価は0以上の整数で入力してください。空欄は未定です。';
export const priceLabel = (price: DistributionPrice | null): string =>
  price === null
    ? '頒価未定'
    : price.amount === 0
      ? `無料（${price.currencyCode}）`
      : `${String(price.amount)} ${price.currencyCode}${price.currencyCode === 'JPY' ? '（円）' : '（最小単位）'}`;
