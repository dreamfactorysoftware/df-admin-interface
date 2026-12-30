import { AccessRow, canCall, reaches } from '../access/access-rule';
import {
  RealValues,
  Values,
  ValuesCaller,
  sideOfGets,
} from '../access/real-values';

/** A table, and how differently the callers get it. */
export interface RankedTable {
  service: string;
  table: string;
  /** Two callers get it differently: one covered and the other as stored, or
   *  one reads it and the other is refused. */
  differs: boolean;
  /** The greatest is the first to show; 0: everybody gets the same. */
  difference: number;
}

/** A working key and what its role allows. */
export interface KeyAccess {
  id: number;
  rows: AccessRow[];
}

type Way = Values | 'refused';

interface Found {
  service: string;
  table: string;
  /** What keys, agents and people get of a column, and what anybody does. */
  theirs: Map<string, Set<Way>>;
  all: Map<string, Set<Way>>;
  /** Who reads personal data here. */
  readers: Set<ValuesCaller>;
}

const isAdmin = ({ kind }: ValuesCaller) =>
  kind === 'admins' || kind === 'agent_as_admin';
const idOf = (service: string, table: string) =>
  `${service}/${table}`.toLowerCase();
const TABLE = /^_table\/([^/*]+)(\/\*)?$/;

/** More kinds of answers come before more columns, and what callers get
 *  before what only an administrator gets otherwise. */
const WAY = 1000;

/**
 * Tables somebody reads, first where callers differ most: that is what a
 * comparison can show. `keys` adds tables without personal data, and who is
 * refused where nobody masks.
 */
export function rankTables(
  values: RealValues | null | undefined,
  service?: string,
  keys: KeyAccess[] = []
): RankedTable[] {
  const found = new Map<string, Found>();
  const at = (service: string, table: string): Found => {
    const id = idOf(service, table);
    const one = found.get(id) ?? {
      service,
      table,
      theirs: new Map<string, Set<Way>>(),
      all: new Map<string, Set<Way>>(),
      readers: new Set<ValuesCaller>(),
    };
    found.set(id, one);
    return one;
  };
  const add = (to: Map<string, Set<Way>>, name: string, way: Way) =>
    to.set(name, (to.get(name) ?? new Set<Way>()).add(way));

  const callers = (values?.callers ?? []).filter(({ active }) => active);
  for (const caller of callers) {
    for (const read of caller.reads) {
      if (service && read.service !== service) continue;
      const one = at(read.service, read.table);
      one.readers.add(caller);
      for (const { name, gets } of read.columns) {
        const way = sideOfGets(gets) ?? 'refused';
        add(one.all, name, way);
        if (!isAdmin(caller)) add(one.theirs, name, way);
      }
    }
  }
  for (const { rows } of keys) {
    for (const { service: name, component, verbMask } of rows) {
      const table = TABLE.exec(component ?? '')?.[1];
      if (!name || !table || !(verbMask & 1)) continue;
      if (!service || name === service) at(name, table);
    }
  }

  const ranked = [...found.values()].map(one => {
    const { service, table, theirs, all, readers } = one;
    const ofKeys = keys.map(({ id, rows }) => ({
      reads:
        canCall(rows, service, 'GET', `_table/${table}`) ||
        [...readers].some(c => c.kind === 'key' && c.id === `${id}`),
    }));
    const others = callers.filter(caller => !isAdmin(caller));
    const read =
      ofKeys.some(({ reads }) => reads) ||
      others.some(caller => readers.has(caller));
    // Where the keys are known they say it; those of `values` can be only the
    // ones that read something.
    const refused =
      read &&
      (keys.length
        ? ofKeys.some(({ reads }) => !reads)
        : others.some(caller => !readers.has(caller)));
    const ways = new Set([...theirs.values()].flatMap(way => [...way]));
    if (read && !ways.size) ways.add('real');
    if (refused) ways.add('refused');
    const columns = [...theirs.values()].filter(
      way => way.size + Number(refused && !way.has('refused')) > 1
    ).length;
    const toAdmins = [...all.values()].some(way => way.size > 1);
    const difference =
      ways.size > 1
        ? ways.size * WAY + Math.min(columns, WAY - 1)
        : Number(toAdmins);
    return { service, table, difference, read, personal: all.size };
  });
  return ranked
    .sort(
      (a, b) =>
        b.difference - a.difference ||
        Number(b.read) - Number(a.read) ||
        b.personal - a.personal
    )
    .map(({ service, table, difference }) => ({
      service,
      table,
      differs: difference > 0,
      difference,
    }));
}

/** A working key that reads other APIs and nothing of this one: it shows that
 *  a key is refused. */
export const outsiderOf = <T extends { rows: AccessRow[] }>(
  working: T[],
  service: string
): T | null =>
  working.find(({ rows }) => rows.length && !reaches(rows, service)) ?? null;
