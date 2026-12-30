import type { RuleBook } from './rule-book';
import type { Group } from './rule-groups';
import type { Say } from './say';
import { textOf } from './say';
import { About, listed, markOf, sentenceOf } from './sentence';
import type { Api, Caller, Rule } from './rules.types';

/** "Shop and Data agent"; a role without callers by its own name. */
export function namesOf(
  callers: ReadonlyArray<Pick<Caller, 'name'>>,
  role: string,
  say: Say
): string {
  return callers.length
    ? listed(
        callers.map(({ name }) => name),
        say
      )
    : role;
}

/** What a sentence has to know about the place of a rule. */
export function aboutOf(book: RuleBook, rule: Rule, api: Api): About {
  const { state, names } = book.tables(api);
  const known = state === 'ready' && rule.table === null ? names : null;
  return {
    api,
    many: rule.callers.length || 1,
    tables: known,
    reads:
      known?.filter(table =>
        book.rule(rule.who, api, table)?.verbs.includes('read')
      ) ?? null,
  };
}

/** The whole rule in one line, with who it is about and what its mark says:
 *  the name of a cell, a line on paper, a text to copy. */
export function ruleText(
  book: RuleBook,
  rule: Rule,
  api: Api,
  say: Say,
  group?: Group
): string {
  const seat = book.seat(rule.who);
  const callers = group?.callers ?? seat?.callers ?? [];
  const words = sentenceOf(
    rule,
    {
      ...aboutOf(book, rule, api),
      who: namesOf(callers, group?.name ?? seat?.role.name ?? '', say),
      many: callers.length || 1,
      inApi: rule.table !== null || api.kind === 'tables',
    },
    say
  );
  const mark = markOf(rule, say);
  return mark ? `${textOf(words)}, ${mark.word}` : textOf(words);
}
