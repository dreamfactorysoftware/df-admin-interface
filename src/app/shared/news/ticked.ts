import { NewsItem } from './news.types';

/** Notices somebody has dealt with: each with the time of what it told, or its
 *  words where it has none. */
export type Ticked = ReadonlyArray<readonly [id: string, upTo: string]>;

/** More than this nobody has on Home; the oldest go first. */
const MOST = 100;

const upTo = ({ at, text }: NewsItem) => at?.toISOString() ?? text;

/** Whether it still tells what was dealt with, and nothing newer. */
export function isTicked(ticked: Ticked, item: NewsItem): boolean {
  const known = ticked.find(([id]) => id === item.id)?.[1];
  if (known === undefined) return false;
  const now = upTo(item);
  return item.at ? now <= known : now === known;
}

export const withTick = (ticked: Ticked, item: NewsItem): Ticked =>
  [
    ...ticked.filter(([id]) => id !== item.id),
    [item.id, upTo(item)] as const,
  ].slice(-MOST);

/** What was stored, as far as it can be read. */
export const tickedIn = (value: unknown): Ticked =>
  Array.isArray(value)
    ? value.filter(
        (one): one is [string, string] =>
          Array.isArray(one) && one.length === 2 && one.every(isText)
      )
    : [];

const isText = (x: unknown) => typeof x === 'string';
