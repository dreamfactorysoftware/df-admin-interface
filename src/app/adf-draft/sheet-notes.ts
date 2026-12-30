import { choiceOf } from 'src/app/shared/access/caller-columns';
import { Way, wayOf } from 'src/app/shared/access/what-arrives';
import type { Say } from 'src/app/shared/rules/say';
import {
  DraftCaller,
  apisIn,
  apisOf,
  callsAny,
  getsSomething,
  gets,
  tablesOf,
} from './draft-model';
import { headOf, plainText } from './draft-words';
import type { DraftStore } from './draft.store';
import { neededText } from './needed-columns';

/** What a sentence is about: what leaves the house, what does not, what no rule
 *  checks, and what changes for somebody who had it. Null: a note of whoever prepared the draft. */
export const ABOUT = ['leaves', 'stays', 'not_enforced', 'others'] as const;
export type About = (typeof ABOUT)[number];

export interface SheetNote {
  about: About | null;
  text: string;
}

/** The server keeps so many, of this length. */
const MOST_NOTES = 100;
const MOST_LETTERS = 400;
/** Tables of one draft that have a line of their own. */
const MOST_TABLES = 25;
const MOST_NAMES = 12;

const short = (text: string): string =>
  text.length > MOST_LETTERS ? `${text.slice(0, MOST_LETTERS - 1)}…` : text;

/** Names of tables and columns, never a value: these sentences are kept with
 *  the change and are passed on. */
function namesOf(names: readonly string[], say: Say): string {
  const more = names.length - MOST_NAMES;
  return more > 1
    ? say.list([
        ...names.slice(0, MOST_NAMES),
        say.text('rules.more', { n: more }),
      ])
    : say.list([...names]);
}

/** What a draft gives and does not give, in sentences to forward. `others`:
 *  what it changes for those who had something. */
export function sheetNotes(
  store: DraftStore,
  say: Say,
  others: readonly string[] = []
): SheetNote[] {
  const callers = store.callers();
  const out: Record<About, string[]> = {
    leaves: [],
    stays: [],
    not_enforced: [],
    others: [...others],
  };
  const note = (about: About, key: string, fill = {}, n?: number) =>
    out[about].push(say.text(`draft.sheet.${key}`, fill, n));
  let left = MOST_TABLES;
  let untold = 0;
  for (const caller of callers) {
    const who = caller.name.trim();
    const head = headOf(store, caller, say);
    if (head) out.leaves.push(`${plainText(head.words)}.`);
    for (const api of apisIn(caller)) {
      for (const table of tablesIn(store, caller, api)) {
        if (left-- > 0) tellTable(store, caller, api, table, say, note);
        else untold++;
      }
      tellRest(store, caller, api, say, note);
    }
    const same = asBefore(store, caller, say);
    if (same.length) note('leaves', 'asBefore', { names: namesOf(same, say) });
    if (
      !caller.existing &&
      getsSomething(caller) &&
      !apisOf(caller).some(api => writesIn(store, caller, api))
    ) {
      note('stays', 'readOnly', { who });
    }
    tellUnchecked(store, caller, note);
  }
  out.stays.push(...store.needed().map(need => neededText(need, say)));
  if (untold) note('leaves', 'moreTables', { n: untold }, untold);
  if (store.coverage() === 'none') note('not_enforced', 'notCovered');
  return ABOUT.flatMap(about =>
    [...new Set(out[about])].map(text => ({ about, text: short(text) }))
  );
}

/** With what somebody wrote down who prepared it. */
export function withPrepared(
  notes: readonly SheetNote[],
  prepared: readonly string[]
): SheetNote[] {
  const theirs = prepared
    .slice(0, MOST_NOTES / 2)
    .map(text => ({ about: null, text: short(text) }));
  return [...notes.slice(0, MOST_NOTES - theirs.length), ...theirs];
}

type Tell = (about: About, key: string, fill?: object, n?: number) => void;

/** The tables it reads that the draft says something about. */
function tablesIn(
  store: DraftStore,
  caller: DraftCaller,
  api: string
): string[] {
  const changed = store.changed(caller, api);
  return tablesOf(caller.access[api], store.tables(api), 'read').filter(
    table =>
      !store.had(caller, api, table) ||
      changed.includes(table) ||
      Object.keys(caller.columns).some(id => id.startsWith(`${api}.${table}.`))
  );
}

/** What somebody who exists has already and the draft leaves alone. */
function asBefore(store: DraftStore, caller: DraftCaller, say: Say): string[] {
  if (!caller.existing) return [];
  const told = apisIn(caller);
  const apis = apisOf(caller);
  return apis.flatMap(api => {
    const access = caller.access[api];
    const label = store.api(api)?.label ?? api;
    if (!told.includes(api) && (access?.whole?.length || access?.every)) {
      return [label];
    }
    const now = tablesIn(store, caller, api);
    return tablesOf(access, store.tables(api), 'read')
      .filter(table => !now.includes(table))
      .map(what =>
        apis.length > 1 ? say.text('rules.in', { what, api: label }) : what
      );
  });
}

const writesIn = (
  store: DraftStore,
  { access }: DraftCaller,
  api: string
): boolean =>
  callsAny(access[api]) ||
  [null, ...store.tables(api)].some(table =>
    gets(access[api], table).some(verb => verb !== 'read')
  );

function tellTable(
  store: DraftStore,
  caller: DraftCaller,
  api: string,
  table: string,
  say: Say,
  note: Tell
): void {
  const name =
    apisIn(caller).length > 1
      ? say.text('rules.in', {
          what: table,
          api: store.api(api)?.label ?? api,
        })
      : table;
  const columns = store.columnsOf(caller, api, table);
  if (!columns || columns === 'failed' || !columns.length) {
    // Not known here is not the same as never looked at.
    const key = store.had(caller, api, table)
      ? 'sameColumns'
      : columns === 'failed'
        ? 'notRead'
        : 'notLooked';
    note('leaves', key, { table: name });
  } else {
    const come = (way: Way, waits = false) =>
      columns
        .filter(
          one =>
            wayOf(choiceOf(one)) === way &&
            (one.undecided && !one.chosen && one.gets === 'held') === waits
        )
        .map(one => one.name);
    const held = [...come('covered', true), ...come('nothing', true)];
    for (const [about, key, names] of [
      ['leaves', 'stored', come('stored')],
      ['leaves', 'covered', come('covered')],
      ['stays', 'nothing', come('nothing')],
      ['stays', 'held', held],
    ] as const) {
      if (names.length) {
        note(about, key, { table: name, columns: namesOf(names, say) });
      }
    }
  }
  const filters = caller.access[api].tables[table]?.filters ?? [];
  if (filters.length) {
    note('stays', 'rows', {
      table: name,
      columns: namesOf([...new Set(filters.map(one => one.name))], say),
    });
  }
}

/** The tables beside them, now and later. */
function tellRest(
  store: DraftStore,
  caller: DraftCaller,
  api: string,
  say: Say,
  note: Tell
): void {
  const access = caller.access[api];
  const label = store.api(api)?.label ?? api;
  if (!access || access.whole) return;
  const all = store.tables(api);
  const read = tablesOf(access, all, 'read');
  const not = all.filter(table => !read.includes(table));
  if (not.length) {
    note(
      'stays',
      'tables',
      { api: label, names: namesOf(not, say) },
      not.length
    );
  }
  if (access.every?.includes('read')) {
    note('not_enforced', 'laterTables', { api: label });
  }
  if (callsAny(access)) note('not_enforced', 'procedures', { api: label });
}

function tellUnchecked(
  store: DraftStore,
  caller: DraftCaller,
  note: Tell
): void {
  const who = caller.name.trim();
  note('not_enforced', 'after', { who });
  if (!caller.limit && store.limits()) note('not_enforced', 'noLimit', { who });
  if (store.laterOf(caller).said?.gets === 'real') {
    note('not_enforced', 'laterColumns', { who });
  }
  if (!caller.existing) note('not_enforced', 'noEnd', { who });
}
