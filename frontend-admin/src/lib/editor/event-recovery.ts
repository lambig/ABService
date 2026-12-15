import type { EventDay, DayFields, PlaceDraft } from '$lib/api/events';
import { objectOf, stringsOf } from '$lib/editor/editor-recovery';
export type DayDraft = Readonly<{
  date: string;
  status: EventDay['status'];
  spaceNumber: string;
  declineReason: NonNullable<EventDay['declineReason']> | '';
  listingRequested: boolean;
}>;
export type EventDayEdit = Readonly<{ id: string | null; draft: DayDraft }>;
export type EventRecoveryValues = Readonly<{
  name: string;
  place?: PlaceDraft | null;
  dayEdit: EventDayEdit | null;
  saveResultUnverified: boolean;
}>;
export const EMPTY_DAY: DayDraft = {
  date: '',
  status: 'NONE',
  spaceNumber: '',
  declineReason: '',
  listingRequested: false,
};
export const dayDraftOf = (value: EventDay): DayDraft => ({
  date: value.date ?? '',
  status: value.status,
  spaceNumber: value.spaceNumber ?? '',
  declineReason: value.declineReason ?? '',
  listingRequested: value.listingRequested,
});
export const dayFieldsOf = (value: DayDraft): DayFields => ({
  date: value.date === '' ? null : value.date,
  status: value.status,
  spaceNumber: value.status === 'CONFIRMED' ? value.spaceNumber : null,
  declineReason:
    value.status === 'DECLINED' && value.declineReason !== '' ? value.declineReason : null,
  listingRequested: value.listingRequested,
});
const dayOf = (value: unknown): EventDayEdit | null => {
  const record = objectOf(value);
  const fields = stringsOf(['date', 'status', 'spaceNumber', 'declineReason'], record?.draft);
  const listingRequested = objectOf(record?.draft)?.listingRequested;
  const id = record?.id;
  return fields !== null &&
    [id === null, typeof id === 'string'].some(Boolean) &&
    typeof listingRequested === 'boolean' &&
    ['NONE', 'CONSIDERING', 'APPLYING', 'APPLIED', 'SELECTED', 'CONFIRMED', 'DECLINED'].includes(
      fields.status,
    ) &&
    ['', 'NOT_SELECTED', 'CANCELLED_BY_USER', 'EVENT_CANCELLED'].includes(fields.declineReason)
    ? {
        id: id as string | null,
        draft: {
          ...fields,
          status: fields.status as DayDraft['status'],
          declineReason: fields.declineReason as DayDraft['declineReason'],
          listingRequested,
        },
      }
    : null;
};
/** 入力だけを復元し、結果が未確認の保存は再送しない。 */
export const eventRecoveryValues = (value: unknown): EventRecoveryValues | null => {
  const record = objectOf(value);
  const dayEdit = dayOf(record?.dayEdit);
  const place = stringsOf(['country', 'region', 'locality', 'timeZone'], record?.place);
  return [
    record?.place === undefined,
    record?.place === null,
    place !== null && record?.dayEdit === null,
  ].some(Boolean) &&
    typeof record?.name === 'string' &&
    typeof record.saveResultUnverified === 'boolean' &&
    [record.dayEdit === null, dayEdit !== null].some(Boolean)
    ? {
        name: record.name,
        ...(place === null ? {} : { place }),
        dayEdit,
        saveResultUnverified: record.saveResultUnverified,
      }
    : null;
};
