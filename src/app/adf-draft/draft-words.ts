import { Say, Word, textOf } from 'src/app/shared/rules/say';
import { About, kindNames, sentenceOf } from 'src/app/shared/rules/sentence';
import type {
  Api,
  Kind,
  Rule,
  Values,
  Verb,
} from 'src/app/shared/rules/rules.types';
import { VERBS } from 'src/app/shared/rules/rules.types';
import { DraftCaller, apisIn, columnsFor, gets } from './draft-model';
import type { DraftStore } from './draft.store';

/** Kinds that fit into a headline; more of them stand in the line below. */
const KINDS = 2;

/** The draft as a rule, so that its sentence is the one that every page will
 *  say once it is live. */
export function ruleOf(
  store: DraftStore,
  caller: DraftCaller,
  api: Api,
  places: Array<string | null>
): Rule {
  const access = caller.access[api.name];
  const tables = places.filter((one): one is string => one !== null);
  const counts = Object.fromEntries(
    VERBS.map(verb => [
      verb,
      tables.filter(table => gets(access, table).includes(verb)).length,
    ])
  ) as Record<Verb, number>;
  const read = tables.filter(table => gets(access, table).includes('read'));
  const whole = api.kind === 'whole';
  return {
    role: caller.existing?.role ?? 0,
    who: '',
    callers: [],
    api: api.id,
    table: null,
    verbs: whole ? gets(access, null) : VERBS.filter(verb => counts[verb] > 0),
    rows: 'all',
    span: whole
      ? null
      : {
          of: store.tables(api.name).length || null,
          counts,
          filtered: tables.filter(
            table => access?.tables[table]?.filters.length
          ).length,
          other: 0,
          names: read,
        },
    values: valuesFor(store, caller, api, read),
    limit: null,
    calls7: null,
    proof: null,
  };
}

function valuesFor(
  store: DraftStore,
  caller: DraftCaller,
  api: Api,
  read: string[]
): Values {
  const real = new Set<Kind>();
  const covered = new Set<Kind>();
  for (const table of read) {
    for (const { column, way } of columnsFor(
      caller,
      api.name,
      table,
      store.knowing(),
      store.had(caller, api.name, table)
    )) {
      if (column.stands !== 'personal' || !column.kind) continue;
      if (way !== 'nothing') {
        (way === 'stored' ? real : covered).add(column.kind);
      }
    }
  }
  return {
    real: [...real],
    covered: [...covered].map(kind => ({ kind, style: null })),
    open: [],
    held: [],
    yes: [],
    reasons: false,
    shownToYou: true,
  };
}

/** Few enough to be named, also where they are all there are. */
const NAMED = 3;

/** What a sentence is told about tables: "claims and members" says more than
 *  "all 2 tables", and a table that may be changed always has its name. */
export function byName(
  rule: Rule,
  tables: readonly string[],
  verbsOf: (table: string) => readonly Verb[]
): { rule: Rule } & Pick<About, 'reads' | 'tables' | 'writes'> {
  const that = (verb: Verb) =>
    tables.filter(table => verbsOf(table).includes(verb));
  const reads = that('read');
  const writes = Object.fromEntries(
    VERBS.filter(verb => verb !== 'read').map(verb => [verb, that(verb)])
  );
  return reads.length && reads.length <= NAMED && rule.span
    ? { rule: { ...rule, span: { ...rule.span, of: null } }, reads, writes }
    : { rule, reads, tables, writes };
}

export interface Head {
  ref: number;
  words: Word[];
  /** Kinds that did not fit. */
  covered: string;
}

/** It gets every table of an API whose tables nobody has listed. */
export const everyUnlisted = (
  store: DraftStore,
  { access, before }: DraftCaller,
  api: string
): boolean =>
  !!access[api]?.every?.length &&
  !before[api]?.every?.length &&
  !store.tables(api).length;

/** It adds rows and deletes none, which "writes" leaves open. */
export function writesOnly(
  store: Pick<DraftStore, 'tables'>,
  { access, touched }: Pick<DraftCaller, 'access' | 'touched'>
): boolean {
  const may = touched.flatMap(api =>
    // Without a list of tables: what holds for every one, or for the whole.
    [null, '', ...store.tables(api)].flatMap(table => gets(access[api], table))
  );
  return may.includes('create') && !may.includes('delete');
}

function everyRule(caller: DraftCaller, api: Api): Rule {
  const verbs = caller.access[api.name].every ?? [];
  return {
    role: 0,
    who: '',
    callers: [],
    api: api.id,
    table: null,
    verbs: VERBS.filter(verb => verbs.includes(verb)),
    rows: 'all',
    span: {
      of: null,
      counts: Object.fromEntries(
        VERBS.map(verb => [verb, verbs.includes(verb) ? 'all' : 0])
      ) as Record<Verb, number | 'all'>,
      filtered: 0,
      other: 0,
      names: null,
    },
    values: null,
    limit: null,
    calls7: null,
    proof: null,
  };
}

/** One sentence for each caller of a draft. */
export function headOf(
  store: DraftStore,
  caller: DraftCaller,
  say: Say
): Head | null {
  const who = caller.name.trim();
  if (!who) return null;
  const parts: Word[][] = [];
  const lost: Array<{ api: Api; names: string[] }> = [];
  const kinds = new Set<Kind>();
  const meant = apisIn(caller);
  const apis = (store.rules.book()?.apis ?? []).filter(({ name }) =>
    meant.includes(name)
  );
  const several = apis.length > 1;
  const called: string[] = [];
  for (const api of apis) {
    const { more, less } = store.callsIn(caller, api.name);
    called.push(...more);
    if (less.length) lost.push({ api, names: less });
    if (everyUnlisted(store, caller, api.name)) {
      parts.push(
        sentenceOf(
          everyRule(caller, api),
          { api, ...(!parts.length && { who }), inApi: several },
          say
        )
      );
      continue;
    }
    const changed = store.changed(caller, api.name);
    const now = changed.filter(
      table => gets(caller.access[api.name], table).length
    );
    const gone = changed.filter(table => !now.includes(table));
    if (gone.length) {
      lost.push({ api, names: gone.map(table => table ?? api.label) });
    }
    if (!now.length) continue;
    const made = ruleOf(store, caller, api, now);
    const named = [...store.tables(api.name), ...(made.span?.names ?? [])];
    const { rule, ...about } = byName(made, [...new Set(named)], table =>
      now.includes(table) ? gets(caller.access[api.name], table) : []
    );
    const values = rule.values as Values;
    const fits = !several && values.covered.length <= KINDS;
    if (!fits) values.covered.forEach(({ kind }) => kinds.add(kind));
    parts.push(
      sentenceOf(
        fits ? rule : { ...rule, values: { ...values, covered: [] } },
        {
          api,
          ...(!parts.length && { who }),
          ...about,
          inApi: several,
        },
        say
      )
    );
  }
  const whoWord: Word[] = [{ text: who, slot: 'who' }];
  if (called.length) {
    const what: Word[] = [
      {
        text:
          called.length > NAMED
            ? say.text(
                'draft.grid.procedures',
                { n: called.length },
                called.length
              )
            : say.list(called),
        slot: 'what',
      },
    ];
    parts.push(
      parts.length
        ? say('draft.title.andCalls', { what })
        : say('draft.title.calls', { who: whoWord, what })
    );
  }
  if (lost.length) {
    const names: Word[] = [
      { text: say.list(lost.flatMap(one => one.names)), slot: 'what' },
    ];
    parts.push(
      parts.length
        ? say('draft.title.andLoses', { what: names })
        : say('draft.title.loses', { who: whoWord, what: names })
    );
  }
  const words = parts.length
    ? parts.reduce((main, next) => say('rules.and', { main, next }))
    : say(
        caller.existing
          ? // Beside others that change it is an answer, alone a question.
            store.unchanged(caller) && store.callers().length < 2
            ? 'draft.title.change'
            : 'draft.title.same'
          : 'draft.title.nothing',
        { who: whoWord }
      );
  return {
    ref: caller.ref,
    words: words.map(joined),
    covered: kindNames([...kinds], say),
  };
}

/** A comma stays with the word before it, also where that is a button. */
const joined = (word: Word): Word =>
  /^[,.?]/.test(word.text) ? { ...word, text: `\u2060${word.text}` } : word;

export const plainText = (words: Word[]): string =>
  textOf(words).replace(/\u2060/g, '');
