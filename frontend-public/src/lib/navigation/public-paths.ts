import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PublicArticle } from '../api/client';

type Section = 'albums' | 'articles';
type Paths = Readonly<Record<string, string>>;
type Candidate = Readonly<{ id: string; name: string | null }>;

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const reserved = /^(?:page|index|new|edit|admin|api|assets|con|prn|aux|nul|com[1-9]|lpt[1-9])$/u;
const normalize = (name: string) =>
  name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-|-$/gu, '');

const fail = (): never => {
  throw new Error('Invalid or conflicting public paths');
};

const usable = (value: string) =>
  /^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(value) &&
  value.length <= 96 &&
  uuid.exec(value) === null &&
  reserved.exec(value) === null;

/** 表示に使う開催情報だけを参照する。回次が不明でも、最初の掲載日程で開催回を区別する。 */
export const eventName = (
  article: Pick<PublicArticle, 'articleType' | 'events'>,
): string | null => {
  const event = article.events[0];
  const eligible = ['ALBUM', 'EVENT'].includes(article.articleType) && article.events.length === 1;
  const label = normalize(
    event?.name
      .replaceAll('春', ' spring ')
      .replaceAll('夏', ' summer ')
      .replaceAll('秋', ' autumn ')
      .replaceAll('冬', ' winter ') ?? '',
  );
  const first = event?.dates.toSorted()[0];
  const name = /[a-z]/u.test(label) ? label : ['event', label].filter(Boolean).join('-');
  return eligible && first ? name + '-' + first : null;
};

/** 過去の割当は取り下げ後も予約する。新規同士の優先順位は一覧の並びに依存させない。 */
export const allocatePaths = (items: readonly Candidate[], history: Paths): Paths => {
  const previous = Object.entries(history);
  const owners = new Map(previous.map(([id, slug]) => [slug, id]));
  const valid = previous.every(
    ([id, path]) => uuid.test(id) && typeof path === 'string' && usable(path),
  );
  const candidates = items.map(({ id, name }) => ({ id, base: normalize(name ?? '') }));
  const first = new Map(
    candidates
      .filter(({ id }) => history[id] === undefined)
      .toSorted((a, b) => b.id.localeCompare(a.id))
      .map(({ id, base }) => [base, id]),
  );
  const unique = new Set(items.map(({ id }) => id)).size === items.length;
  return valid && owners.size === previous.length && unique
    ? Object.fromEntries(
        candidates.map(({ id, base }) => {
          const key = uuid.test(id) ? id : fail();
          const slug =
            history[key] ??
            (usable(base) && owners.get(base) === undefined && first.get(base) === key
              ? base
              : key);
          return [key, slug];
        }),
      )
    : fail();
};

const directory = process.env['AB_ROUTE_DIRECTORY'];
const history = (section: Section): Paths => {
  const data: unknown =
    directory === undefined
      ? {}
      : JSON.parse(readFileSync(join(directory, section + '-previous.json'), 'utf8'));
  return typeof data === 'object' &&
    data !== null &&
    Object.getPrototypeOf(data) === Object.prototype
    ? (data as Paths)
    : fail();
};

export const publicPaths = (section: Section, items: readonly Candidate[]) =>
  allocatePaths(items, history(section));

/** 旧URLの応答に必要な対応だけを公開処理へ渡す。過去の予約は静的出力に含めない。 */
export const saveRedirects = (section: Section, paths: Paths): void => {
  const redirects = Object.entries(paths).filter(([id, path]) => id !== path);
  writeFileSync(
    join(directory ?? '.astro', section + '.json'),
    JSON.stringify(Object.fromEntries(redirects)),
  );
};
