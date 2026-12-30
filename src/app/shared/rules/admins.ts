import type { RuleBook } from './rule-book';
import type { Admin, Api } from './rules.types';
import type { Say } from './say';

/** Administrators whom no role limits. */
const free = ({ limited }: Admin): boolean => !limited;
/** Up to so many are named. */
const NAMED = 3;

/** What administrators, and an AI tool one of them signs in to, get of
 *  everything, an API or a table: one sentence without its stop. Empty where
 *  nobody knows of any. */
export function adminsText(
  book: RuleBook,
  say: Say,
  api?: Api,
  table?: string
): string {
  const { admins, adminCount } = book.facts.sheet;
  const names = admins.filter(free).map(({ name }) => name);
  const n = names.length || adminCount || 0;
  if (!n) return '';
  const who =
    names.length && n <= NAMED
      ? say.list(names)
      : say.text('rules.admins.count', { n }, n);
  const got = book.admins(api, table);
  // Without personal data, or where nothing masks, nothing is covered.
  if (!got) return say.text('rules.admins.both', { who }, n);
  const some = got.some && (got.who === 'both' || got.who === 'only');
  return say.text(
    `rules.admins.${got.who}${some ? 'Some' : ''}`,
    { who, names: say.list(got.names) },
    n
  );
}
