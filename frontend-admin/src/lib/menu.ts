import type { components } from '$lib/api/schema';

export type Menu = components['schemas']['MenuResponse'];
type Line = Menu['lines'][number];
type Intro = Line['intros'][number];
export type Choice = Readonly<{
  line: Line;
  include: boolean;
  isNew: boolean;
  useAlbum: boolean;
  intro: Intro | null;
}>;

/** 再取得で追加された明細を自動掲載しない。変更前の短文も持ち越さない。 */
export const choicesFor = (menu: Menu, before: readonly Choice[] | null): Choice[] => {
  const previous = before ?? [];
  const positions = new Map(previous.map((row, index) => [row.line.id, index]));
  const order = (line: Line): number => {
    const index = positions.get(line.id);
    return index !== undefined && previous[index]?.line.albumId === line.albumId
      ? index
      : previous.length;
  };
  return [...menu.lines]
    .sort((a, b) => order(a) - order(b))
    .map((line) => {
      const old = previous.at(order(line));
      const intros = line.intros.filter((item) => present(item.introShort));
      return {
        line: { ...line, intros },
        include: old?.include ?? before === null,
        isNew: old?.isNew ?? false,
        useAlbum: old?.useAlbum ?? true,
        intro:
          intros.find(
            (item) =>
              item.articleId === old?.intro?.articleId &&
              item.revision === old.intro.revision &&
              item.introShort === old.intro.introShort,
          ) ?? null,
      };
    });
};

export const move = (rows: readonly Choice[], index: number, offset: -1 | 1): Choice[] => {
  const target = index + offset;
  return [target < 0, target >= rows.length].some(Boolean)
    ? [...rows]
    : rows.map((row, i) =>
        i === target ? (rows[index] ?? row) : i === index ? (rows[target] ?? row) : row,
      );
};

/** 管理側の入力値は最小通貨単位。通貨ごとの桁数を使って紙面に載せる。 */
export const price = ({ amount, currencyCode, fractionDigits }: Line): string => {
  const code = currencyCode?.trim() ?? '';
  return amount !== null && fractionDigits !== null && /^[A-Z]{3}$/u.test(code)
    ? code === 'JPY'
      ? `¥${amount.toLocaleString('ja-JP')}`
      : new Intl.NumberFormat('ja-JP', {
          style: 'currency',
          currency: code,
          currencyDisplay: 'code',
          minimumFractionDigits: fractionDigits,
          maximumFractionDigits: fractionDigits,
        }).format(amount / 10 ** fractionDigits)
    : '頒価未定';
};

/** 価格0は未設定と区別する。 */
export const missing = (line: Line): string[] =>
  [
    present(line.title) ? '' : '作品名',
    present(line.coverImageUrl) ? '' : 'ジャケット',
    price(line) === '頒価未定' ? '頒価' : '',
    line.acquisitionMethod?.trim() ? '' : '入手方法',
  ].filter(Boolean);

export const reason = (menu: Menu, day: string, rows: readonly Choice[]): string =>
  menu.status !== 'CONFIRMED'
    ? '確定した頒布機会を選んでください。'
    : menu.eventName?.trim() &&
        menu.days.some((item) => item.id === day && present(item.spaceNumber))
      ? menu.distributor.trim()
        ? rows.length === 0
          ? '掲載する作品を選んでください。'
          : rows.some((row) => missing(row.line).length > 0)
            ? '不足項目を登録するか、該当する作品を掲載対象から外してください。'
            : ''
        : '頒布者にサークル名を登録してください。'
      : '開催回と参加確定日のスペースを確認してください。';

const present = (value: unknown): boolean => typeof value === 'string' && value.trim().length > 0;
const nullable = (value: unknown): boolean => (value === null ? true : typeof value === 'string');
const revision = (value: unknown): boolean =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;
const validLine = (item: Line | null): boolean =>
  item !== null &&
  present(item.id) &&
  present(item.albumId) &&
  typeof item.title === 'string' &&
  revision(item.albumRevision) &&
  nullable(item.coverImageUrl) &&
  nullable(item.coverSha256) &&
  nullable(item.acquisitionMethod) &&
  (item.amount === null
    ? item.currencyCode === null && item.fractionDigits === null
    : revision(item.amount) &&
      item.currencyCode !== null &&
      /^[A-Z]{3}$/u.test(item.currencyCode) &&
      item.fractionDigits !== null &&
      revision(item.fractionDigits) &&
      item.fractionDigits <= 4) &&
  typeof item.caption === 'string' &&
  Array.isArray(item.classifications) &&
  item.classifications.every(
    (entry: Classification | null) =>
      entry !== null &&
      (entry.kind === 'ARRANGEMENT'
        ? present(entry.source)
        : ['TRAD', 'ORIGINAL'].includes(entry.kind) && entry.source === null),
  ) &&
  Array.isArray(item.intros) &&
  item.intros.every(
    (intro: Intro | null) =>
      intro !== null &&
      present(intro.articleId) &&
      revision(intro.revision) &&
      typeof intro.title === 'string' &&
      typeof intro.introShort === 'string',
  ) &&
  new Set(item.intros.map((intro) => intro.articleId)).size === item.intros.length;

/** 不完全な応答をプレビュー用の状態へ移さない。 */
export const validMenu = (data: Menu | null, id: string): boolean =>
  data !== null &&
  data.id === id &&
  revision(data.revision) &&
  typeof data.name === 'string' &&
  typeof data.distributor === 'string' &&
  ['CONFIRMED', 'DRAFT', 'CANCELLED'].includes(data.status) &&
  nullable(data.eventName) &&
  nullable(data.eventId) &&
  Array.isArray(data.days) &&
  data.days.every(
    (day: Menu['days'][number] | null) =>
      day !== null &&
      present(day.id) &&
      nullable(day.occursOn) &&
      typeof day.spaceNumber === 'string',
  ) &&
  new Set(data.days.map((day) => day.id)).size === data.days.length &&
  Array.isArray(data.lines) &&
  data.lines.every(validLine) &&
  new Set(data.lines.map((line) => line.id)).size === data.lines.length;

type Classification = Line['classifications'][number];
export const tag = (entry: Classification): string =>
  entry.kind === 'TRAD'
    ? 'トラッド'
    : entry.kind === 'ORIGINAL'
      ? 'オリジナル'
      : (entry.source ?? '') + ' 編曲';

export const captionFor = (row: Choice): string =>
  row.useAlbum ? row.line.caption.trim() : (row.intro?.introShort ?? '');

const priority = (entry: Classification | undefined): number =>
  entry === undefined ? 3 : ['TRAD', 'ORIGINAL', 'ARRANGEMENT'].indexOf(entry.kind);

/** 同順位では現在の掲載順を保つ。複数あるときも二つ目以降は参照しない。 */
export const sortByClassification = (rows: readonly Choice[]): Choice[] =>
  [...rows].sort((a, b) => {
    const left = a.line.classifications[0];
    const right = b.line.classifications[0];
    const diff = priority(left) - priority(right);
    return diff === 0 ? (left?.source ?? '').localeCompare(right?.source ?? '', 'ja') : diff;
  });
