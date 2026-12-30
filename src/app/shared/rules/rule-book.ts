import { Group, Seat, groupsOf, isIn, seatsOf } from './rule-groups';
import type { ApiValues, ValuesBook } from './rule-values';
import type { AdminsGet, ToCheck } from '../access/values-state';
import type { CallsOf } from './rule-calls';
import type {
  Api,
  Calls,
  Kind,
  Limit,
  Proof,
  Rights,
  Rule,
  Sheet,
  Tables,
  Values,
} from './rules.types';

/** Everything that was read, whichever way. Null: missing here. */
export interface Facts {
  sheet: Sheet;
  rights: Rights;
  values: ValuesBook | null;
  /** Of these callers together. */
  calls?: CallsOf | null;
  limits?: ReadonlyMap<number, Limit> | null;
  tries?: Tries | null;
  /** By the name of the API. */
  tables?: ReadonlyMap<string, Tables>;
}

/** The last run of the daily tries. */
export interface Tries {
  at: string;
  /** Of one caller; null when it was not tried, or its rights changed since. */
  of(
    caller: string,
    rights: string | null,
    api: string,
    table: string | null
  ): Proof['result'] | null;
}

/** The answer to "can they read it?", with the columns by name. */
export interface CanRead {
  reads: boolean;
  rule: Rule;
  /** Arrive covered. */
  covered: string[];
  /** Nothing of them arrives, and nothing is left to decide. */
  nothing: string[];
  /** Held back until somebody decides. */
  waits: string[];
  /** Personal, and arrive as they are stored. */
  real: string[];
  /** Nobody has decided about them, and they arrive as they are stored. */
  open: string[];
}

const UNREAD: Tables = { state: 'unread', names: [] };

/**
 * The sheet to ask. The table, an opened sentence, a caller's page and a print
 * all get their rules from one of these, so they cannot disagree. A page that
 * shows a draft makes a second one with the facts changed.
 */
export class RuleBook {
  readonly seats: Seat[];
  readonly groups: Group[];
  private rules = new Map<string, Rule>();
  private known = new Map<string, Seat | null>();

  constructor(readonly facts: Facts) {
    // A role that no key has and that opens no API is nobody who calls: the
    // server makes such ones for administrators with fewer rights.
    this.seats = seatsOf(facts.sheet, facts.values).filter(
      ({ callers, role }) =>
        callers.length > 0 || this.apis.some(api => this.opens(role.id, api))
    );
    this.groups = groupsOf(this.seats, facts.values);
  }

  private opens(role: number, api: Api): boolean {
    const span = this.facts.rights.span(role, api);
    if (span) return !!span.other || Object.values(span.counts).some(Boolean);
    return this.facts.rights.reach(role, api, null).verbs.length > 0;
  }

  get apis(): Api[] {
    return this.facts.sheet.apis;
  }

  api(nameOrId: string | number): Api | null {
    return (
      this.apis.find(({ id, name }) => id === nameOrId || name === nameOrId) ??
      null
    );
  }

  tables({ name }: Api): Tables {
    return this.facts.tables?.get(name) ?? UNREAD;
  }

  /** By the id of a role or caller: key:12, role:4, role:4:ai. */
  seat(id: string): Seat | null {
    let found = this.known.get(id);
    if (found === undefined) {
      found =
        this.seats.find(
          seat =>
            seat.who === id || seat.callers.some(caller => caller.id === id)
        ) ?? null;
      this.known.set(id, found);
    }
    return found;
  }

  group(id: string): Group | null {
    return this.groups.find(group => isIn(group, id)) ?? null;
  }

  /** What somebody gets. Null: nobody here has that name. */
  rule(who: string, api: Api, table: string | null = null): Rule | null {
    const seat = this.seat(who);
    if (!seat) return null;
    const key = `${seat.who}\n${api.name}\n${table ?? '\u0000'}`;
    let rule = this.rules.get(key);
    if (!rule) {
      rule = this.make(seat, api, table);
      this.rules.set(key, rule);
    }
    return rule;
  }

  private make(seat: Seat, api: Api, table: string | null): Rule {
    const { rights, values, calls, limits, tries } = this.facts;
    const { role, who, callers } = seat;
    const off = !role.on || !api.on;
    const reach = rights.reach(role.id, api, table);
    const span = table === null ? rights.span(role.id, api) : null;
    const ids = callers.map(({ id }) => id);
    const reads = span ? span.counts.read !== 0 : reach.verbs.includes('read');
    return {
      role: role.id,
      who,
      callers: callers.map(({ id, name }) => ({ id, name })),
      api: api.id,
      table,
      verbs: off
        ? []
        : span
          ? VERB_LIST.filter(verb => span.counts[verb] !== 0)
          : reach.verbs,
      rows: reach.filtered ? 'filtered' : 'all',
      span,
      values: reads && !off ? this.values(values, who, api, table) : null,
      limit: limits?.get(role.id) ?? null,
      calls7: calls?.(ids, api.name, table) ?? null,
      proof: tries && !off ? this.proof(tries, seat, api, table) : null,
    };
  }

  private values(
    book: ValuesBook | null,
    who: string,
    api: Api,
    table: string | null
  ): Values | null {
    const found = book?.of(who, api.name, table);
    if (!book || !found) return null;
    const yes = book.yes(who, api.name);
    return { ...found, yes: yes ?? [], reasons: !!yes };
  }

  /** The worst answer of its callers; none when nobody was tried here. */
  private proof(
    tries: Tries,
    { callers, role }: Seat,
    api: Api,
    table: string | null
  ): Proof | null {
    const results = callers.flatMap(
      ({ id }) => tries.of(id, role.rights, api.name, table) ?? []
    );
    if (!results.length) return null;
    const result =
      (['not-refused', 'broken'] as const).find(r => results.includes(r)) ??
      'as-said';
    return { at: tries.at, result };
  }

  /** Personal data that no key, agent or person reads: worth a line that says
   *  so. */
  closed(api: Api, table: string): boolean {
    return (
      !!this.kinds(api, table).length &&
      !this.seats.some(
        ({ who, callers }) =>
          callers.some(({ works }) => works) &&
          this.rule(who, api, table)?.verbs.includes('read')
      )
    );
  }

  /** Nobody got in when all working callers were tried on it. */
  closedProof(api: Api, table: string): Proof | null {
    const { tries } = this.facts;
    if (!tries) return null;
    const working = this.seats.flatMap(({ role, callers }) =>
      callers.filter(({ works }) => works).map(({ id }) => ({ id, role }))
    );
    const results = working.map(({ id, role }) =>
      tries.of(id, role.rights, api.name, table)
    );
    if (results.includes('not-refused')) {
      return { at: tries.at, result: 'not-refused' };
    }
    return results.length && results.every(result => result === 'as-said')
      ? { at: tries.at, result: 'as-said' }
      : null;
  }

  /** What a call without a key got; null: nobody tried. */
  withoutKey(api: Api): Proof | null {
    const { tries } = this.facts;
    const result = tries?.of('nokey', null, api.name, null);
    return tries && result ? { at: tries.at, result } : null;
  }

  /** Of everybody in a column together, in seven days: all their calls, or
   *  those to an API or a table. Null: not counted. */
  calls(
    callers: ReadonlyArray<{ id: string }>,
    api?: Api,
    table?: string
  ): Calls | null {
    const ids = callers.map(({ id }) => id);
    return this.facts.calls?.(ids, api?.name, table) ?? null;
  }

  kinds({ name }: Api, table: string): Kind[] {
    return this.facts.values?.kinds(name, table) ?? [];
  }

  /** Columns nobody has decided about, of an API or a table. `now` is the
   *  number to show: these reach somebody. */
  toCheck({ name }: Api, table?: string): ToCheck {
    return this.facts.values?.toCheck(name, table) ?? { now: [], later: [] };
  }

  /** Null: no personal data there; undefined: not known. */
  admins(api?: Api, table?: string): AdminsGet | null | undefined {
    return this.facts.values?.admins(api?.name, table);
  }

  /** Whether somebody can read a table, and how its columns arrive. Null:
   *  nobody here has that name. */
  canRead(who: string, api: Api, table: string): CanRead | null {
    const rule = this.rule(who, api, table);
    if (!rule) return null;
    const reads = rule.verbs.includes('read');
    const got: CanRead = {
      reads,
      rule,
      covered: [],
      nothing: [],
      waits: [],
      real: [],
      open: [],
    };
    if (!reads) return got;
    const columns = this.facts.values?.columns?.(api.name, table) ?? [];
    for (const { column, kind, settled, gets } of columns) {
      const one = gets(rule.who);
      if (!one) continue;
      if (one.waits) got.waits.push(column);
      else if (one.way !== 'stored') got[one.way].push(column);
      else if (!settled) (kind ? got.real : got.open).push(column);
    }
    return got;
  }

  about({ name }: Api): ApiValues | null {
    return this.facts.values?.api(name) ?? null;
  }
}

const VERB_LIST = ['read', 'create', 'change', 'delete'] as const;
