import type { KeptDraft } from '../adf-draft/kept-drafts';
import type { DraftCaller } from '../adf-draft/draft-model';
import { gets, reachOf, tablesOf } from '../adf-draft/draft-model';
import type { DraftColumn } from '../shared/rules/df-rule-table.component';
import { RuleBook } from '../shared/rules/rule-book';
import type { Api, Span, Verb } from '../shared/rules/rules.types';
import { VERBS } from '../shared/rules/rules.types';
import type { Say } from '../shared/rules/say';

/** No role of the server has this number. */
const ROLE = -1;
export const DRAFT = `role:${ROLE}`;
const FEW = 3;

/** The role that goes on saying what this caller gets of an API the draft
 *  leaves alone. Null: the draft says it. */
const roleFor = (
  { existing, touched }: DraftCaller,
  { name }: Api
): number | null =>
  existing && !touched.includes(name) ? existing.role : null;

function spanOf(
  { access }: DraftCaller,
  api: Api,
  names: readonly string[]
): Span | null {
  if (api.kind === 'whole') return null;
  const own = access[api.name];
  const count = (verb: Verb): number | 'all' =>
    own?.every?.includes(verb) && !names.length
      ? 'all'
      : tablesOf(own, names, verb).length;
  const reads = tablesOf(own, names, 'read');
  return {
    of: api.tables,
    counts: Object.fromEntries(
      VERBS.map(verb => [verb, count(verb)])
    ) as Span['counts'],
    filtered: names.filter(table => reachOf(own, table).filtered).length,
    other:
      own?.rest.filter(
        line =>
          line.requestorMask & 1 &&
          /^\/?_(proc|func)\//i.test(line.component ?? '')
      ).length ?? 0,
    names: reads.length && reads.length <= FEW ? reads : null,
  };
}

/** Whoever a draft that was left is about, as a column beside those that are
 *  in force. Null where nobody gets anything with it yet. What would arrive
 *  covered is not known here, so nothing is said about it. */
export function draftColumn(
  { store: { callers } }: Pick<KeptDraft, 'store'>,
  book: RuleBook,
  say: Say
): DraftColumn | null {
  const caller = callers.find(({ access }) =>
    book.apis.some(api => {
      const own = access[api.name];
      return (
        !!own &&
        (api.kind === 'whole'
          ? gets(own, null).length > 0
          : !!own.every?.length ||
            Object.values(own.tables).some(({ verbs }) => verbs.length))
      );
    })
  );
  if (!caller) return null;
  const { facts } = book;
  const name = caller.name.trim() || say.text('rules.table.newCaller');
  return {
    who: DRAFT,
    name,
    more: callers.length - 1,
    book: new RuleBook({
      ...facts,
      sheet: {
        ...facts.sheet,
        roles: [
          ...facts.sheet.roles,
          {
            id: ROLE,
            name,
            on: true,
            rights: 'draft',
            callers: [
              {
                id: 'draft',
                name,
                kind: caller.kind,
                recordId: 0,
                role: ROLE,
                on: true,
                works: true,
                through: [],
                madeAt: null,
              },
            ],
          },
        ],
      },
      rights: {
        reach: (role, api, table) => {
          const from = role === ROLE ? roleFor(caller, api) : role;
          return from === null
            ? reachOf(caller.access[api.name], table)
            : facts.rights.reach(from, api, table);
        },
        span: (role, api) => {
          const from = role === ROLE ? roleFor(caller, api) : role;
          return from === null
            ? spanOf(caller, api, book.tables(api).names)
            : facts.rights.span(from, api);
        },
      },
    }),
  };
}
