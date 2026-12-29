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
    .replace(/[^a-z0-9\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]+/gu, '-')
    .replace(/^-|-$/gu, '');

const fail = (): never => {
  throw new Error('Invalid or conflicting public paths');
};

const usable = (value: string) =>
  value !== '' &&
  value === normalize(value) &&
  value.length <= 96 &&
  Buffer.byteLength(value) <= 240 &&
  uuid.exec(value) === null &&
  reserved.exec(value) === null;

/** 表示に使う開催情報だけを参照する。回次が不明でも、最初の掲載日程で開催回を区別する。 */
export const eventName = (
  article: Pick<PublicArticle, 'articleType' | 'events'>,
): string | null => {
  const event = article.events[0];
  const eligible = ['ALBUM', 'EVENT'].includes(article.articleType) && article.events.length === 1;
  const label = normalize(event?.name ?? '');
  const first = event?.dates.toSorted()[0];
  const shortName = (label.match(/^.{0,48}/u)?.[0] ?? '').replace(/-$/u, '');
  return eligible && first && shortName ? shortName + '-' + first : null;
};

/** 日程の掲載撤回後は旧名を予約だけに残し、現在掲載できる日程で引き直す。 */
const owner = (section: Section, id: string, base: string) =>
  section === 'articles' ? id + ':' + base.slice(-10) : id;
const validHistory = (section: Section, key: string, slug: string) => {
  const id = key.split(':')[0] ?? '';
  return (
    uuid.test(id) &&
    typeof slug === 'string' &&
    usable(slug) &&
    key === owner(section, id, slug) &&
    (section === 'albums' ? true : /-\d{4}-\d{2}-\d{2}$/u.test(slug))
  );
};

/** 過去の割当は取り下げ後も予約する。新規同士の優先順位は一覧の並びに依存させない。 */
export const allocatePaths = (
  items: readonly Candidate[],
  history: Paths,
  section: Section = 'albums',
): Paths => {
  const previous = Object.entries(history);
  const owners = new Map(previous.map(([id, slug]) => [slug, id]));
  const valid = previous.every(([key, slug]) => validHistory(section, key, slug));
  const candidates = items.map(({ id, name }) => {
    const base = normalize(name ?? '');
    return { id, base, assigned: history[owner(section, id, base)] };
  });
  const first = new Map(
    candidates
      .filter(({ assigned }) => assigned === undefined)
      .toSorted((a, b) => b.id.localeCompare(a.id))
      .map(({ id, base }) => [base, id]),
  );
  const unique = new Set(items.map(({ id }) => id)).size === items.length;
  return valid && owners.size === previous.length && unique
    ? Object.fromEntries(
        candidates.map(({ id, base, assigned }) => {
          const key = uuid.test(id) ? id : fail();
          const slug =
            assigned ??
            (usable(base) && owners.get(base) === undefined && first.get(base) === key
              ? base
              : key);
          return [key, slug];
        }),
      )
    : fail();
};

const directory = process.env['AB_ROUTE_DIRECTORY'];
export const readHistory = (
  section: Section,
  path: string | undefined,
  release: string | undefined,
): Paths => {
  const data: unknown =
    path === undefined
      ? release === undefined
        ? {}
        : fail()
      : JSON.parse(readFileSync(join(path, section + '-previous.json'), 'utf8'));
  return typeof data === 'object' &&
    data !== null &&
    Object.getPrototypeOf(data) === Object.prototype
    ? (data as Paths)
    : fail();
};

export const publicPaths = (section: Section, items: readonly Candidate[]) =>
  allocatePaths(items, readHistory(section, directory, process.env['RELEASE_SHA']), section);

/** 旧URLの応答に必要な対応だけを公開処理へ渡す。過去の予約は静的出力に含めない。 */
export const saveRedirects = (section: Section, paths: Paths): void => {
  const redirects = Object.entries(paths).filter(([id, path]) => id !== path);
  writeFileSync(
    join(directory ?? '.astro', section + '.json'),
    JSON.stringify(Object.fromEntries(redirects)),
  );
};
