/**
 * What an agent gets, as the headline of its page: the rule of its role, with
 * what the server holds back taken out.
 *
 * No Angular, no HTTP: unit-tested in mcp-headline.spec.ts.
 */
import { VERB } from '../shared/access/access-rule';
import type { RuleBook } from '../shared/rules/rule-book';
import { aboutOf } from '../shared/rules/rule-text';
import type { Api, Rule, Verb } from '../shared/rules/rules.types';
import { Say, Word, textOf } from '../shared/rules/say';
import { firstReal, listed, sentenceOf } from '../shared/rules/sentence';
import { McpBackendService, McpConfig } from './mcp-effective';
import { serverMask } from './mcp-reach';

const NEEDS: Record<Verb, number> = {
  read: VERB.GET,
  create: VERB.POST,
  change: VERB.PATCH,
  delete: VERB.DELETE,
};

/** The rule for one API, as far as the server passes it on. Null: the role or
 *  the API is not in the rules. */
export function ruleThrough(
  book: RuleBook,
  role: number,
  api: Api,
  offered: McpBackendService,
  cfg: McpConfig
): Rule | null {
  const ai = `role:${role}:ai`;
  const rule = book.rule(ai, api) ?? book.rule(`role:${role}`, api);
  if (!rule) return null;
  const mask = serverMask(cfg, offered);
  const verbs = rule.verbs.filter(verb => NEEDS[verb] & mask);
  const sheet = book.facts.values;
  // AI can get other values than the keys of the same role.
  const found =
    rule.who !== ai && sheet?.aiDiffers(role)
      ? sheet.of(ai, api.name, null)
      : null;
  const values = found ? { ...found, yes: [], reasons: false } : rule.values;
  return {
    ...rule,
    verbs,
    values: verbs.includes('read') ? values : null,
    span: rule.span && {
      ...rule.span,
      other:
        mask & VERB.GET &&
        ['call_stored_procedure', 'call_stored_function'].some(
          verb => !cfg.disabledTools.has(`${offered.name}_${verb}`)
        )
          ? rule.span.other
          : 0,
    },
  };
}

export interface Headline {
  /** What it can do; short enough for a headline. */
  words: Word[];
  /** "Not borrower.": the few tables it does not read of the one API whose
   *  others the headline names. */
  leaves: string;
  /** "With real names, emails covered." Empty without personal data. */
  values: string;
  /** Kinds of personal data that arrive covered, over all APIs. */
  covers: boolean;
}

/** Null where the rules do not say it: then the page has to do without. */
export function headlineOf(
  book: RuleBook,
  role: number,
  offered: McpBackendService[],
  cfg: McpConfig,
  who: string,
  say: Say
): Headline | null {
  const places = offered.map(one => {
    const api = book.api(one.name);
    const rule = api && ruleThrough(book, role, api, one, cfg);
    return api && rule ? { api, rule } : null;
  });
  if (!places.length || places.includes(null)) return null;
  const all = places.filter((p): p is Place => !!p);
  const sentence = (leave: Partial<Rule>) =>
    compose(
      all.map(({ api, rule }) => ({ api, rule: { ...rule, ...leave } })),
      book,
      who,
      say
    );
  // Its limit stands behind the values, and is no part of them.
  const bare = textOf(sentence({ values: null, limit: null }));
  const values = textOf(sentence({ limit: null }))
    .replace(bare, '')
    .replace(/^,\s*/, '');
  return {
    words: sentence({ values: null }),
    leaves: leavesOf(all, book, say),
    values: values && `${values[0].toUpperCase()}${values.slice(1)}.`,
    covers: all.some(({ rule }) => !!rule.values?.covered.length),
  };
}

/** Most tables that are named one by one. */
const NAMED = 3;

function leavesOf(all: Place[], book: RuleBook, say: Say): string {
  const [only, ...others] = all.filter(({ rule }) => rule.verbs.length);
  if (!only || others.length) return '';
  const { reads, tables } = aboutOf(book, only.rule, only.api);
  if (!only.rule.verbs.includes('read') || !reads?.length || !tables) return '';
  const left = tables.filter(table => !reads.includes(table));
  return reads.length <= NAMED && left.length && left.length <= NAMED
    ? say.text('rules.leaves', { names: say.list(left, true) })
    : '';
}

interface Place {
  api: Api;
  rule: Rule;
}

function compose(all: Place[], book: RuleBook, who: string, say: Say): Word[] {
  const open = all.filter(({ rule }) => rule.verbs.length || rule.span?.other);
  if (open.length < 2) {
    const [{ api, rule }] = open.length ? open : all;
    return sentenceOf(
      firstReal(rule),
      {
        ...aboutOf(book, rule, api),
        who,
        many: 1,
        byName: true,
        inApi: api.kind === 'tables',
      },
      say
    );
  }
  // Those with the same verbs share one clause.
  const same = new Map<string, Place[]>();
  for (const place of open) {
    const { api, rule } = place;
    const key = api.kind === 'whole' ? 'calls' : rule.verbs.join();
    same.set(key, [...(same.get(key) ?? []), place]);
  }
  const groups = [...same.values()];
  const sum = (part: 'real' | 'open' | 'held') =>
    all.flatMap(({ rule }) => (rule.values?.[part] ?? []) as never[]);
  const known = all.flatMap(({ rule }) => rule.values ?? []);
  return groups.flatMap((group, at): Word[] => {
    const [{ api, rule }] = group;
    const label = listed(
      group.map(one => one.api.label),
      say
    );
    const last = at === groups.length - 1;
    const part = sentenceOf(
      {
        ...rule,
        table: api.kind === 'whole' ? null : label,
        span: null,
        rows: 'all',
        limit: last ? rule.limit : null,
        values:
          last && known.length
            ? {
                ...known[0],
                real: [...new Set(sum('real'))],
                covered: [
                  ...new Map(
                    known.flatMap(({ covered }) =>
                      covered.map(one => [one.kind, one] as const)
                    )
                  ).values(),
                ],
                open: sum('real').length ? [] : sum('open'),
                held: sum('held'),
              }
            : null,
      },
      { api: { ...api, label }, many: 1, ...(!at && { who }) },
      say
    );
    return at ? [{ text: ', ' }, ...part] : part;
  });
}
