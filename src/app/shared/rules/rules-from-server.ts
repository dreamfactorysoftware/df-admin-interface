import { parseDfDate } from '../utilities/access-usage';
import {
  callerOf,
  columnId,
  type ColumnRef,
  type RealValues,
} from '../access/real-values';
import {
  adminsGet,
  stateOf,
  toCheckIn,
  type CallerState,
} from '../access/values-state';
import {
  ApiValues,
  ValuesBook,
  emptyFor,
  givesReal,
  valuesOf,
  whoIs,
  type KnownColumn,
} from './rule-values';
import { wayOf, type Got } from '../access/what-arrives';
import { costsPerUse } from './charged';
import {
  Api,
  Caller,
  CallerKind,
  Kind,
  Reach,
  Rights,
  Runs,
  Role,
  Sheet,
  Span,
  VERBS,
  Verb,
  Yes,
} from './rules.types';
import { RUNS, runsIn } from './runs';

/** `GET system/rule_sheet`, after the interface has renamed its keys. */
export interface RuleSheetAnswer {
  version: string;
  apis: Array<{
    serviceId: number;
    service: string;
    label: string | null;
    type: string;
    kind: 'tables' | 'whole';
    isActive: boolean;
    tables: number | null;
    tablesKnown: boolean;
    charged?: boolean;
    roles: Record<string, ApiSum | { can: string }>;
  }>;
  tables?: Array<{
    service: string;
    table: string;
    can: Record<string, string>;
    filtered?: Array<string | number>;
  }>;
  other?: Array<{
    service: string;
    component: string;
    can: Record<string, string>;
  }>;
  roles: Array<{
    id: number;
    name: string;
    isActive: boolean;
    rights: string;
    callers: string[];
  }>;
  callers: Array<{
    id: string;
    name: string;
    roleId: number;
    isActive: boolean;
    works: boolean;
    through?: string[];
    owner?: { contactId: number; name: string; deputy: string | null } | null;
    madeAt?: string | null;
  }>;
  /** Only their number for a limited administrator. */
  admins:
    | Array<{ userId: number; name: string; you: boolean; restricted: boolean }>
    | number;
  withoutRole: number;
  hidden: { apis: number; roles: number; callers: number };
  meta?: { tooLarge?: boolean; count?: number };
}

interface ApiSum {
  r: number;
  c: number;
  u: number;
  d: number;
  filtered: number;
  other: number;
  /** What it may do on every table, while the tables are not known. */
  all?: string;
}

/** `GET system/data_sheet`, the same way. */
export interface DataSheetAnswer {
  version: string;
  apis: Array<{
    service: string;
    scannedAt: string | null;
    coveredByMasking: boolean;
    waiting: number;
    deciders: Array<{
      contactId: number;
      name: string;
      deputy: string | null;
    }>;
    asked: number;
  }>;
  tables: Array<{
    service: string;
    table: string;
    lookedAt: boolean;
    kinds: Array<{ kind: Kind; columns: string[]; by: Record<string, By> }>;
    open?: { columns: string[]; by: Record<string, By> } | null;
    /** Held back until somebody decides, by caller. */
    held?: Record<string, string[]>;
    /** The same, and somebody chose it: this waits for nobody. */
    nothing?: Record<string, string[]>;
    /** Of these two and of `open`, the keys that have another number in their
     *  place when they are held back. */
    numbers?: string[];
    /** Personal columns of which nothing arrives, by caller. */
    empty?: Record<string, string[]>;
    /** Where `by` says `part`: the columns that come covered, by caller. */
    part?: Record<string, string[]>;
  }>;
  roles: Record<string, { mask: string; yes: number; noReason: number }>;
  yes: Array<{
    id: number;
    who: string;
    service: string;
    kind: Kind;
    by: string;
    saidOn: string | null;
    until: string | null;
    stillSo: boolean;
    /** `real`, `covered` or a format. */
    answer?: string;
  }>;
  you?: { shown?: Record<string, boolean> };
}

type By = 'covered' | 'real' | 'part';

/** How one column of several comes; `part` where an older server does not say
 *  which of them are covered. */
const byOf = (
  at: Pick<DataSheetAnswer['tables'][number], 'part'>,
  who: string,
  column: string,
  gets: By
): By =>
  gets === 'part' && at.part
    ? at.part[who]?.includes(column)
      ? 'covered'
      : 'real'
    : gets;

/** What a column without a kind comes in where it is held back. */
const NO_KIND = new Set(['number', 'nothing', 'held']);

const LETTERS: Record<Verb, 'r' | 'c' | 'u' | 'd'> = {
  read: 'r',
  create: 'c',
  change: 'u',
  delete: 'd',
};
const verbsIn = (can = ''): Verb[] =>
  VERBS.filter(verb => can.includes(LETTERS[verb]));

const NOTHING: Reach = { verbs: [], filtered: false };

export function sheetFrom(answer: RuleSheetAnswer): Sheet {
  const callers = new Map(
    answer.callers.map((c): [string, Caller] => {
      const [kind, id] = c.id.split(':');
      return [
        c.id,
        {
          id: c.id,
          kind: kind as CallerKind,
          recordId: +id,
          name: c.name,
          role: c.roleId,
          on: c.isActive,
          works: c.works,
          through: c.through ?? [],
          owner: c.owner,
          madeAt: parseDfDate(c.madeAt),
        },
      ];
    })
  );
  const { admins } = answer;
  return {
    apis: answer.apis.map(
      (api): Api => ({
        id: api.serviceId,
        name: api.service,
        label: api.label || api.service,
        type: api.type,
        kind: api.kind,
        on: api.isActive,
        tables: api.kind === 'tables' && api.tablesKnown ? api.tables : null,
        ...((api.charged === false || costsPerUse(api)) && {
          charged: costsPerUse(api),
        }),
      })
    ),
    roles: answer.roles.map(
      (role): Role => ({
        id: role.id,
        name: role.name,
        on: role.isActive,
        rights: role.rights,
        callers: role.callers.flatMap(id => callers.get(id) ?? []),
      })
    ),
    admins: Array.isArray(admins)
      ? admins.map(({ userId, name, you, restricted }) => ({
          id: userId,
          name,
          you,
          limited: restricted,
        }))
      : [],
    adminCount: Array.isArray(admins) ? admins.length : (admins ?? null),
    withoutRole: answer.withoutRole,
    hidden: answer.hidden,
  };
}

/** Table names of the answers so far, by API. */
export function tablesFrom(answers: RuleSheetAnswer[]): Map<string, string[]> {
  const names = new Map<string, string[]>();
  for (const { tables = [] } of answers) {
    for (const { service, table } of tables) {
      const known = names.get(service);
      if (!known) names.set(service, [table]);
      else known.push(table);
    }
  }
  return names;
}

/** Rights as the server worked them out: the sheet, and the tables of single
 *  APIs that were read after it. */
export function rightsFrom(answers: RuleSheetAnswer[]): Rights {
  const id = (service: string, table: string) => `${service}\n${table}`;
  const cells = new Map<
    string,
    { can: Record<string, string>; filtered: Set<string> }
  >();
  const sums = new Map<string, Record<string, ApiSum | { can: string }>>();
  /** Procedures and functions that lines name, by API. */
  const others = new Map<string, NonNullable<RuleSheetAnswer['other']>>();
  for (const { apis, tables = [], other } of answers) {
    for (const { service, roles } of apis) {
      sums.set(service, roles);
      if (other) others.set(service, []);
    }
    for (const one of other ?? []) {
      if (RUNS.test(one.component)) others.get(one.service)?.push(one);
    }
    for (const { service, table, can, filtered = [] } of tables) {
      cells.set(id(service, table), {
        can,
        filtered: new Set(filtered.map(String)),
      });
    }
  }
  /** The number counts lines, and one of them can be about all. */
  const runs = (role: number, service: string, lines: number): Runs => {
    if (!lines) return 0;
    const named = others.get(service);
    if (!named) return 'some';
    const found = runsIn(
      named.filter(({ can }) => can[role]).map(({ component }) => component)
    );
    return typeof found === 'number' ? lines : found;
  };
  return {
    reach(role, api, table) {
      if (table === null) {
        const sum = sums.get(api.name)?.[role];
        return sum && 'can' in sum
          ? { verbs: verbsIn(sum.can), filtered: false }
          : NOTHING;
      }
      const cell = cells.get(id(api.name, table));
      const can = cell?.can[role];
      return cell && can
        ? { verbs: verbsIn(can), filtered: cell.filtered.has(`${role}`) }
        : NOTHING;
    },
    span(role, api): Span | null {
      if (api.kind === 'whole') return null;
      const found = sums.get(api.name)?.[role];
      const sum = found && 'r' in found ? found : null;
      const count = (letter: 'r' | 'c' | 'u' | 'd') =>
        api.tables === null && sum?.all?.includes(letter)
          ? 'all'
          : (sum?.[letter] ?? 0);
      return {
        of: api.tables,
        counts: {
          read: count('r'),
          create: count('c'),
          change: count('u'),
          delete: count('d'),
        },
        filtered: sum?.filtered ?? 0,
        other: runs(role, api.name, sum?.other ?? 0),
        names: null,
      };
    },
  };
}

/** What arrives, from the sheet of masking. `callers`: the list masking keeps
 *  of everybody. It knows the administrators, and which undecided columns are
 *  probably personal; without it every one that arrives as stored counts. */
export function valuesFrom(
  answer: DataSheetAnswer,
  callers: RealValues | null = null
): ValuesBook {
  const tables = new Map(
    answer.tables.map(t => [`${t.service}\n${t.table}`, t])
  );
  const byService = new Map<string, DataSheetAnswer['tables']>();
  for (const table of answer.tables) {
    const known = byService.get(table.service);
    if (known) known.push(table);
    else byService.set(table.service, [table]);
  }
  const apis = new Map(answer.apis.map(api => [api.service, api]));
  /** AI sessions have an entry only where they differ. */
  const entry = (who: string) =>
    who in answer.roles ? who : who.replace(/:ai$/, '');
  const checks = new Map<string, ReadonlySet<string> | null>();
  /** What masking lists as open for somebody; null where it says nothing. */
  const checkOf = (who: string) => {
    let ids = checks.get(who);
    if (ids === undefined) {
      const one = callers && callerOf(callers, whoIs(who));
      ids = one?.waiting
        ? new Set(stateOf({ ...one, active: true }).check.map(columnId))
        : null;
      checks.set(who, ids);
    }
    return ids;
  };
  const forms = new Map<string, ReadonlyMap<string, Got['form']>>();
  /** How the columns that somebody gets covered come, by their ids. */
  const formsOf = (who: string) => {
    let known = forms.get(who);
    if (!known) {
      const one = callers && callerOf(callers, whoIs(who));
      known = new Map(
        (one?.reads ?? []).flatMap(({ service, table, columns }) =>
          columns
            .filter(({ gets }) => gets !== 'real')
            .map(({ name, format, example }): [string, Got['form']] => [
              columnId({ service, table, column: name }),
              { format, example },
            ])
        )
      );
      forms.set(who, known);
    }
    return known;
  };
  /** Keys that have another number in their place, whoever reads them. */
  const numbers = new Map<string, ReadonlySet<string>>();
  const numbersIn = ({
    service,
    table,
    numbers: said,
  }: DataSheetAnswer['tables'][number]) => {
    const place = `${service}\n${table}`;
    let found = numbers.get(place);
    if (!found) {
      const read = (callers?.callers ?? [])
        .flatMap(({ reads }) => reads)
        .filter(one => one.service === service && one.table === table)
        .flatMap(({ columns }) => columns)
        .filter(
          one => NO_KIND.has(one.format ?? '') && wayOf(one) === 'covered'
        );
      found = new Set(said ?? read.map(({ name }) => name));
      numbers.set(place, found);
    }
    return found;
  };
  /** Of a table; an older server says it with the callers only. */
  const isEmpty = (
    { service, table, empty }: DataSheetAnswer['tables'][number],
    who: string
  ): ((column: string) => boolean) => {
    if (empty) return column => !!empty[who]?.includes(column);
    const ids = emptyFor(callers && callerOf(callers, whoIs(who)));
    return column => ids.has(columnId({ service, table, column }));
  };
  const backs = new Map<string, ReadonlyMap<string, Got>>();
  /** Columns without a kind that somebody does not get as they are stored. */
  const backOf = (
    at: DataSheetAnswer['tables'][number],
    who: string
  ): ReadonlyMap<string, Got> => {
    const place = `${at.service}\n${at.table}\n${who}`;
    const known = backs.get(place);
    if (known) return known;
    const held = at.held?.[who] ?? [];
    const chosen = at.nothing?.[who] ?? [];
    const others = numbersIn(at);
    const open = new Set(at.open?.columns);
    const got = (column: string, waits: boolean): [string, Got] => [
      column,
      {
        way: others.has(column) ? 'covered' : 'nothing',
        waits,
        ...(!waits && { chosen: true }),
      },
    ];
    const back = new Map([
      // Where one caller can have an answer of its own, a column that is
      // decided and still held back was left out for that caller.
      ...held.map(column => got(column, !callers?.decides || open.has(column))),
      ...chosen.map(column => got(column, false)),
    ]);
    backs.set(place, back);
    return back;
  };
  const openAt = (service: string, table?: string) =>
    (byService.get(service) ?? []).flatMap(at =>
      at.open && (!table || at.table === table)
        ? at.open.columns.map(column => ({
            ref: { service, table: at.table, column },
            by: at.open?.by ?? {},
          }))
        : []
    );

  return {
    decides: !!callers?.decides,
    of(asked, service, table) {
      const who = entry(asked);
      const here =
        table === null
          ? (byService.get(service) ?? [])
          : [tables.get(`${service}\n${table}`)].flatMap(t => t ?? []);
      if (table !== null && !here.length) return null;
      const kinds = new Map<string, Kind>();
      const real: ColumnRef[] = [];
      const masked: ColumnRef[] = [];
      const check: ColumnRef[] = [];
      const held: ColumnRef[] = [];
      const left: ColumnRef[] = [];
      for (const at of here) {
        const empty = isEmpty(at, who);
        const { table: name, kinds: found, open } = at;
        const back = backOf(at, who);
        const refs = (columns: string[]) =>
          columns.map(column => ({ service, table: name, column }));
        for (const { kind, columns, by } of found) {
          const all = by[who];
          if (!all) continue;
          for (const ref of refs(columns)) {
            // Said below, as somebody chose something for this caller.
            if (back.has(ref.column)) continue;
            const gets = byOf(at, who, ref.column, all);
            kinds.set(`${name}\n${ref.column}`, kind);
            if (gets !== 'covered') real.push(ref);
            if (gets !== 'real') {
              (empty(ref.column) ? left : masked).push(ref);
            }
          }
        }
        const some = open?.by[who];
        if (open && some) {
          left.push(
            ...refs(open.columns).filter(
              ({ column }) =>
                !back.has(column) &&
                byOf(at, who, column, some) === 'covered' &&
                empty(column)
            )
          );
        }
        if (open && some && some !== 'covered') {
          const ids = checkOf(who);
          check.push(
            ...refs(open.columns).filter(
              ref =>
                !back.has(ref.column) &&
                byOf(at, who, ref.column, some) !== 'covered' &&
                (!ids || ids.has(columnId(ref)))
            )
          );
        }
        for (const [column, { way, waits }] of back) {
          const ref = { service, table: name, column };
          if (waits) held.push(ref);
          else if (way === 'nothing') left.push(ref);
        }
      }
      const state: CallerState = {
        state: real.length
          ? 'real'
          : check.length
            ? 'check'
            : masked.length || held.length || left.length
              ? 'masked'
              : 'none',
        real,
        check,
        masked,
      };
      return {
        ...valuesOf(
          state,
          ({ table: t, column }) => {
            const kind = kinds.get(`${t}\n${column}`);
            return kind ? { kind } : undefined;
          },
          held,
          left
        ),
        shownToYou: answer.you?.shown?.[who] !== false,
      };
    },
    digest: who => answer.roles[entry(who)]?.mask ?? '',
    aiDiffers: role => `role:${role}:ai` in answer.roles,
    yes: (who, service): Yes[] =>
      answer.yes
        .filter(
          yes =>
            yes.stillSo &&
            givesReal(yes) &&
            yes.service === service &&
            yes.who === entry(who)
        )
        .map(({ id, kind, by, saidOn, until }) => ({
          id,
          kind,
          by,
          on: parseDfDate(saidOn),
          until: parseDfDate(until),
        })),
    kinds: (service, table) =>
      tables.get(`${service}\n${table}`)?.kinds.map(({ kind }) => kind) ?? [],
    columns(service, table): KnownColumn[] {
      const at = tables.get(`${service}\n${table}`);
      if (!at) return [];
      const known = (
        column: string,
        kind: Kind | null,
        by: Record<string, By>,
        settled = false
      ): KnownColumn => ({
        column,
        kind,
        ...(settled && { settled }),
        ...(numbersIn(at).has(column) && { number: true as const }),
        gets(asked) {
          const who = entry(asked);
          const back = backOf(at, who).get(column);
          if (back) return back;
          const all = by[who];
          if (!all) return null;
          const gets = byOf(at, who, column, all);
          if (gets !== 'covered') return { way: 'stored', waits: false };
          const none = isEmpty(at, who)(column);
          const form = formsOf(who).get(columnId({ service, table, column }));
          return {
            way: none ? 'nothing' : 'covered',
            waits: false,
            ...(form && { form }),
          };
        },
      });
      // Neither personal nor open, and still held back from somebody.
      const listed = new Set([
        ...at.kinds.flatMap(({ columns }) => columns),
        ...(at.open?.columns ?? []),
      ]);
      const plain = new Map<string, Record<string, By>>();
      for (const map of [at.held, at.nothing]) {
        for (const [who, columns] of Object.entries(map ?? {})) {
          for (const column of columns.filter(one => !listed.has(one))) {
            plain.set(column, { ...plain.get(column), [who]: 'covered' });
          }
        }
      }
      return [
        ...at.kinds.flatMap(({ kind, columns, by }) =>
          columns.map(column => known(column, kind, by))
        ),
        ...(at.open?.columns ?? []).map(column =>
          known(column, null, at.open?.by ?? {})
        ),
        ...[...plain].map(([column, by]) => known(column, null, by, true)),
      ];
    },
    waits: service =>
      (byService.get(service) ?? []).flatMap(at =>
        Object.keys(at.held ?? {}).flatMap(who =>
          [...backOf(at, who)]
            .filter(([, { waits }]) => waits)
            .map(([column]) => ({
              who,
              column: { service, table: at.table, column },
            }))
        )
      ),
    toCheck(service, table) {
      const open = openAt(service, table);
      const all = open.map(({ ref }) => ref);
      if (callers?.callers.some(({ waiting }) => waiting)) {
        return toCheckIn(callers, all, service, table);
      }
      const reaches = ({ by }: { by: Record<string, By> }) =>
        Object.values(by).some(gets => gets !== 'covered');
      return {
        now: open.filter(reaches).map(({ ref }) => ref),
        later: open.filter(one => !reaches(one)).map(({ ref }) => ref),
      };
    },
    admins: (service, table) =>
      callers ? adminsGet(callers, service, table) : undefined,
    api(service): ApiValues | null {
      const api = apis.get(service);
      return (
        (api && {
          deciders: api.deciders.map(({ name, deputy }) => ({ name, deputy })),
          waiting: api.waiting,
          asked: api.asked,
          covered: api.coveredByMasking,
          // A search that could not reach the database leaves no tables.
          looked: api.scannedAt !== null && byService.has(service),
        }) ??
        null
      );
    },
  };
}
