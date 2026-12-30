import type { RuleBook } from '../shared/rules/rule-book';
import type { Api, Rule, Values, Verb } from '../shared/rules/rules.types';
import type { Say } from '../shared/rules/say';
import { kindNames } from '../shared/rules/sentence';

/** What a key gets, a line for each thing, in the words of Rules. */
export interface ReachLines {
  reads: string[];
  writes: string[];
  /** Scripts, files and remote services. */
  calls: string[];
}

/** Tables of one API that are named one by one. */
const NAMED = 4;
const WRITES: readonly Verb[] = ['create', 'change', 'delete'];

function withValues(main: string, values: Values | null, say: Say): string {
  return values?.real.length
    ? say.text('rules.with.real', { main, real: kindNames(values.real, say) })
    : main;
}

/** Null: nobody here has that name, or it is not known yet. */
export function reachLines(
  book: RuleBook,
  caller: string,
  say: Say
): ReachLines | null {
  if (!book.seat(caller)) return null;
  const rules = book.apis.flatMap(api => {
    const rule = book.rule(caller, api);
    return rule?.verbs.length ? [{ api, rule }] : [];
  });
  const place = (what: string, api: Api) =>
    rules.length > 1 ? say.text('rules.in', { what, api: api.label }) : what;
  const tablesOf = (
    api: Api,
    rule: Rule,
    does: (verb: Verb) => boolean
  ): Array<{ api: Api; what: string; rule: Rule }> => {
    const { state, names } = book.tables(api);
    if (state === 'ready') {
      const found = names.flatMap(table => {
        const one = book.rule(caller, api, table);
        return one?.verbs.some(does) ? [{ api, what: table, rule: one }] : [];
      });
      if (found.length && found.length <= NAMED) return found;
    }
    const counts = rule.verbs.filter(does).map(verb => rule.span?.counts[verb]);
    const known = counts.filter((n): n is number => typeof n === 'number');
    const of = rule.span?.of ?? null;
    const n = counts.includes('all') ? null : Math.max(0, ...known);
    const what =
      n === null
        ? say.text('rules.what.every')
        : of !== null && n >= of
          ? say.text('rules.what.all', { n }, n)
          : of !== null
            ? say.text('rules.what.of', { n, of }, of)
            : say.text('rules.what.some', { n }, n);
    return [{ api, what, rule }];
  };
  const lines = (does: (verb: Verb) => boolean, values: boolean) =>
    rules
      .filter(({ api, rule }) => api.kind === 'tables' && rule.verbs.some(does))
      .flatMap(({ api, rule }) => tablesOf(api, rule, does))
      .map(({ api, what, rule }) =>
        withValues(place(what, api), values ? rule.values : null, say)
      );
  return {
    reads: lines(verb => verb === 'read', true),
    writes: lines(verb => WRITES.includes(verb), false),
    calls: rules
      .filter(({ api }) => api.kind === 'whole')
      .map(({ api }) => api.label),
  };
}
