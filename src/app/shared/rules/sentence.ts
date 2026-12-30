import type { Say, Slot, Word } from './say';
import { textOf } from './say';
import type { RuleBook } from './rule-book';
import { runsText } from './runs';
import {
  Api,
  Kind,
  Limit,
  Rule,
  Span,
  VERBS,
  Values,
  Verb,
} from './rules.types';

/** What a sentence needs beside the rule. */
export interface About {
  api: Api;
  /** Who it is about, and how many they are. Without it the sentence begins
   *  with its verb. */
  who?: string;
  /** Callers; picks "reads" or "read". */
  many?: number;
  /** Tables it reads and all there are, where both are known by name. */
  reads?: readonly string[] | null;
  tables?: readonly string[] | null;
  /** The tables for each of the other verbs, where they are known by name. */
  writes?: Partial<Record<Verb, readonly string[]>>;
  /** Few tables by name, also where naming those left out is shorter: the page
   *  says beside it what is not among them. */
  byName?: boolean;
  /** Name the API too, where the page does not already. */
  inApi?: boolean;
}

/** Most names, kinds and exceptions that are listed. */
const LISTED = 3;

const word = (text: string, slot: Slot): Word[] => [{ text, slot }];

/** "names, mails and 5 more" */
export function listed(items: string[], say: Say, either = false): string {
  if (items.length <= LISTED) return say.list(items, either);
  const shown = items.slice(0, LISTED - 1);
  return say.list([
    ...shown,
    say.text('rules.more', { n: items.length - shown.length }),
  ]);
}

export function kindName(kind: Kind, say: Say): string {
  const key = `rules.kinds.${kind}`;
  return say.has(key) ? say.text(key) : kind.replace(/_/g, ' ');
}

export const kindNames = (kinds: Kind[], say: Say): string =>
  listed(
    kinds.map(kind => kindName(kind, say)),
    say
  );

/** The same in a cell, where commas do: "names, birth dates, 5 more" */
export function kindsInShort(kinds: Kind[], say: Say): string {
  const names = kinds.map(kind => kindName(kind, say));
  const shown = names.length > LISTED ? names.slice(0, LISTED - 1) : names;
  const more = names.length - shown.length;
  return [
    ...shown,
    ...(more ? [say.text('rules.more', { n: more })] : []),
  ].join(', ');
}

/** Of these verbs together: read_change */
const verbKey = (verbs: readonly Verb[]) =>
  `rules.does.${VERBS.filter(verb => verbs.includes(verb)).join('_')}`;

/** "6 of 22 tables", "all tables", "everything but vault", "part and shelf" */
function tablesText(
  verb: Verb,
  span: Span,
  { reads, tables, writes, byName }: About,
  say: Say
): string {
  const count = span.counts[verb];
  const of = span.of ?? tables?.length ?? null;
  if (count === 'all') return say.text('rules.what.every');
  if (of !== null && count >= of) {
    const every = tables ?? span.names;
    if (every?.length === count && count <= LISTED) return say.list([...every]);
    return say.text('rules.what.all', { n: count }, count);
  }
  const names = verb === 'read' ? (reads ?? span.names) : writes?.[verb];
  if (names?.length && names.length === count) {
    const named = say.list([...names]);
    if (byName && names.length <= LISTED) return named;
    const except = (tables ?? []).filter(table => !names.includes(table));
    if (except.length && except.length <= LISTED) {
      const but = say.text('rules.what.but', { names: say.list(except) });
      if (but.length < named.length) return but;
    }
    if (names.length <= LISTED) return named;
  }
  return of === null
    ? say.text('rules.what.some', { n: count }, count)
    : say.text('rules.what.of', { n: count, of }, of);
}

/** The verbs and what they are for; the same tables share one verb phrase. */
function clauses(rule: Rule, about: About, say: Say): Word[] {
  const { api } = about;
  const many = about.many ?? 1;
  if (api.kind === 'whole') {
    return rule.verbs.length
      ? say('rules.calls', { what: word(api.label, 'what') }, many)
      : say('rules.callsNot', { what: word(api.label, 'what') }, many);
  }
  const place = (what: string): Word[] =>
    about.inApi
      ? say('rules.in', { what: word(what, 'what'), api: api.label })
      : word(what, 'what');
  const { span, verbs, table } = rule;
  if (table !== null) {
    return verbs.length
      ? say(verbKey(verbs), { what: place(table) }, many)
      : say('rules.nothingOf', { what: place(table) }, many);
  }
  const runs: Word[][] = span?.other
    ? [[{ text: runsText(span.other, say, many > 1) }]]
    : [];
  if (!span || !verbs.length) {
    return runs.length
      ? runs[0]
      : say(
          about.inApi ? 'rules.nothingOf' : 'rules.nothing',
          { what: word(api.label, 'what') },
          many
        );
  }
  // As many tables are the same ones, unless their names say otherwise.
  const same = new Map<string, Verb[]>();
  for (const verb of verbs) {
    const names = verb === 'read' ? about.reads : about.writes?.[verb];
    const count = span.counts[verb];
    const which =
      about.writes && names?.length === count
        ? JSON.stringify([...(names ?? [])].sort())
        : `${count}`;
    same.set(which, [...(same.get(which) ?? []), verb]);
  }
  const does = [...same.values()].map(group =>
    say(
      verbKey(group),
      { what: place(tablesText(group[0], span, about, say)) },
      many
    )
  );
  // First, as what follows is about rows and values of the tables.
  return [...runs, ...does].reduce((main, next) =>
    say('rules.and', { main, next })
  );
}

function valuesWords(main: Word[], values: Values, say: Say): Word[] {
  const real = word(kindNames(values.real, say), 'real');
  const covered = word(
    kindNames(
      values.covered
        .map(({ kind }) => kind)
        .filter(kind => !values.real.includes(kind)),
      say
    ),
    'covered'
  );
  let out = main;
  const [hasReal, hasCovered] = [real, covered].map(textOf);
  if (hasReal && hasCovered) {
    out = say('rules.with.both', { main, real, covered });
  } else if (hasReal) {
    out = say('rules.with.real', { main, real });
  } else if (hasCovered) {
    out = say('rules.with.covered', { main, covered });
  }
  const { open, held, left = [] } = values;
  if (open.length) {
    out = say(
      'rules.with.open',
      { main: out, open: word(`${open.length}`, 'open') },
      open.length
    );
  }
  if (held.length) {
    out = say(
      'rules.with.held',
      { main: out, held: word(`${held.length}`, 'held') },
      held.length
    );
  }
  if (left.length) {
    out = say(
      'rules.with.left',
      { main: out, left: word(`${left.length}`, 'held') },
      left.length
    );
  }
  return out;
}

/** Most limits that are named one by one. */
const NAMED_LIMITS = 3;

/** Limits that hold together, the shortest period first. */
export const limitsOf = (limit: Limit | null | undefined): readonly Limit[] =>
  limit ? [limit, ...(limit.more ?? [])] : [];

/** "30", and "30 GET" where it is for those calls only. */
export const rateText = ({ rate, verb }: Limit): string =>
  [rate.toLocaleString('en-US'), verb].filter(Boolean).join(' ');

function withLimits(main: Word[], limit: Limit | null, say: Say): Word[] {
  const all = limitsOf(limit).filter(({ period }) =>
    say.has(`rules.limit.${period}.other`)
  );
  return all.length > NAMED_LIMITS
    ? say('rules.limit.count', { main, n: word(`${all.length}`, 'limit') })
    : all.reduce(
        (out, one) =>
          say(
            `rules.limit.${one.period}`,
            { main: out, n: word(rateText(one), 'limit') },
            one.rate
          ),
        main
      );
}

/**
 * The rule as a sentence: verbs, rows, values, time, limit. What is not known
 * is not in it; what nobody set is left out.
 */
export function sentenceOf(rule: Rule, about: About, say: Say): Word[] {
  let main = clauses(rule, about, say);
  if (about.who !== undefined) {
    main = say('rules.subject', { who: word(about.who, 'who'), main });
  }
  if (!rule.verbs.length) {
    return rule.span?.other ? withLimits(main, rule.limit, say) : main;
  }
  if (rule.table !== null && rule.rows === 'filtered') {
    main = say('rules.rows.some', { main });
  } else if (rule.span?.filtered) {
    const n = rule.span.filtered;
    // All it may use, or the only one: there are no others to tell from.
    const all = Object.values(rule.span.counts).every(
      count => count !== 'all' && count <= n
    );
    if (all) main = say('rules.rows.some', { main });
    else main = say('rules.rows.inSome', { main, n: word(`${n}`, 'rows') }, n);
  }
  if (rule.values) main = valuesWords(main, rule.values, say);
  return withLimits(main, rule.limit, say);
}

/** So many columns of a table arrive covered for the caller of a rule. */
export const coveredColumns = (book: RuleBook, rule: Rule, api: Api): number =>
  (rule.table !== null &&
    book.canRead(rule.who, api, rule.table)?.covered.length) ||
  0;

/** Of what it reads personal data without a reason. Empty where the server
 *  keeps no reasons. */
export function withoutReason({ values }: Pick<Rule, 'values'>): Kind[] {
  if (!values?.reasons) return [];
  const said = new Set(values.yes.map(({ kind }) => kind));
  return values.real.filter(kind => !said.has(kind));
}

export type Tone = 'on' | 'no' | 'un';
export interface Mark {
  tone: Tone;
  word: string;
  /** Without its number, where one line explains all marks of its kind. */
  short?: string;
}

export const timeText = (at: string): string => {
  const date = new Date(at);
  return isNaN(+date)
    ? at
    : date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
};

/** For a headline, one thing at a time: where values are real, the undecided
 *  columns wait. Their number stands on the button that decides about them. */
export const firstReal = (rule: Rule): Rule =>
  rule.values?.real.length
    ? { ...rule, values: { ...rule.values, open: [] } }
    : rule;

/** The same where the line of the API says how many columns are undecided. */
export const markBeside = (rule: Rule, say: Say): Mark | null =>
  markOf(
    rule.values ? { ...rule, values: { ...rule.values, open: [] } } : rule,
    say
  );

/** What a cell shows beside its words: broken before open before tried. */
export function markOf(rule: Rule, say: Say): Mark | null {
  const { proof, values } = rule;
  if (proof && proof.result !== 'as-said') {
    const key = proof.result === 'broken' ? 'broken' : 'notRefused';
    return { tone: 'no', word: say.text(`rules.mark.${key}`) };
  }
  if (withoutReason(rule).length) {
    return { tone: 'un', word: say.text('rules.mark.noReason') };
  }
  if (values?.open.length) {
    const n = values.open.length;
    return {
      tone: 'un',
      word: say.text('rules.mark.open', { n }, n),
      short: say.text('rules.mark.undecided'),
    };
  }
  return proof
    ? {
        tone: 'on',
        word: say.text('rules.mark.tried', { at: timeText(proof.at) }),
      }
    : null;
}
