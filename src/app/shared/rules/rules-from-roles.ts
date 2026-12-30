import type {
  AgentRecord,
  KeyRecord,
  McpRecord,
  PersonRecord,
  RoleAccess,
} from 'src/app/adf-data-explorer/table-readers';
import {
  AccessRow,
  VERB,
  rowsByService,
  tableVerbs,
  verbsFor,
} from '../access/access-rule';
import { RealValues, callerOf, columnId } from '../access/real-values';
import type { ColumnRef, ValuesCaller } from '../access/real-values';
import { adminsGet, stateOf, toCheckIn } from '../access/values-state';
import { costsPerUse } from './charged';
import { ValuesBook, emptyFor, valuesOf, whoIs } from './rule-values';
import {
  Admin,
  Api,
  Caller,
  Kind,
  Reach,
  Rights,
  Role,
  Sheet,
  Span,
  VERBS,
  Verb,
} from './rules.types';
import { runsIn } from './runs';

/** What a server without a sheet knows. Null: that list could not be read. */
export interface RoleFacts {
  roles: RoleAccess[];
  keys: KeyRecord[] | null;
  agents: AgentRecord[] | null;
  people: PersonRecord[] | null;
  admins: Admin[] | null;
  servers: McpRecord[] | null;
  apis: Api[];
}

type Row = AccessRow & { filtered: boolean };

const MASK: Record<Verb, number> = {
  read: VERB.GET,
  create: VERB.POST,
  change: VERB.PUT | VERB.PATCH,
  delete: VERB.DELETE,
};
const verbsIn = (mask: number): Verb[] =>
  VERBS.filter(verb => mask & MASK[verb]);

/** Rules of a role in one form, so that equal ones are the same text. */
function digest(rows: Row[]): string {
  return rows
    .filter(row => row.requestorMask & 1)
    .map(row =>
      [
        row.service ?? '*',
        (row.component ?? '').toLowerCase().replace(/^\/+|\/+$/g, ''),
        row.verbMask,
        row.filtered ? 1 : 0,
      ].join(' ')
    )
    .sort()
    .join('\n');
}

export function sheetFromRoles(facts: RoleFacts): Sheet {
  const on = new Map(facts.roles.map(role => [role.id, role.active]));
  const callers: Caller[] = [];
  const add = (
    caller: Pick<Caller, 'id' | 'kind' | 'recordId' | 'name' | 'on'> &
      Partial<Caller>,
    role: number | null
  ) => {
    if (role === null || !on.has(role)) return;
    callers.push({
      through: [],
      madeAt: null,
      ...caller,
      role,
      works: caller.on && !!on.get(role),
    });
  };
  for (const { id, name, active, roleId } of facts.keys ?? []) {
    add(
      { id: `key:${id}`, kind: 'key', recordId: id, name, on: active },
      roleId
    );
  }
  for (const { id, name, active, roleId } of facts.agents ?? []) {
    add(
      { id: `agent:${id}`, kind: 'agent', recordId: id, name, on: active },
      roleId
    );
  }
  for (const { id, name, active, roleIds } of facts.people ?? []) {
    for (const role of new Set(roleIds)) {
      add(
        {
          id: `person:${id}:${role}`,
          kind: 'person',
          recordId: id,
          name,
          on: active,
        },
        role
      );
    }
  }
  return {
    apis: facts.apis.map(api =>
      costsPerUse(api) ? { ...api, charged: true } : api
    ),
    roles: facts.roles.map(
      (role): Role => ({
        id: role.id,
        name: role.name,
        on: role.active,
        rights: digest(role.rows),
        callers: callers.filter(caller => caller.role === role.id),
      })
    ),
    admins: facts.admins ?? [],
    adminCount: facts.admins?.length ?? null,
    withoutRole: (facts.keys ?? []).filter(({ roleId }) => roleId === null)
      .length,
    hidden: { apis: 0, roles: 0, callers: 0 },
  };
}

const TABLE = /^\/?_table\/([^/(]+)/i;
const matches = (component: string | null, table: string) => {
  const name = TABLE.exec(component ?? '')?.[1].toLowerCase();
  return !name || name === '*' || name === table.toLowerCase();
};

/** The rule of the server, worked out here. `tables`: the lists read so far. */
export function rightsFromRoles(
  roles: RoleAccess[],
  tables: ReadonlyMap<string, readonly string[]>
): Rights {
  const rowsOf = new Map(
    roles.map(({ id, rows }) => [id, rowsByService(rows)])
  );
  const reach = (role: number, api: Api, table: string | null): Reach => {
    const rows = rowsOf.get(role)?.(api.name) ?? [];
    if (table === null) {
      if (api.kind === 'tables') return { verbs: [], filtered: false };
      // A path below it counts too: a script or files know no tables.
      const mask = rows
        .filter(row => row.requestorMask & 1)
        .reduce(
          (all, row) => all | verbsFor(rows, api.name, row.component ?? ''),
          0
        );
      return { verbs: verbsIn(mask), filtered: false };
    }
    const verbs = verbsIn(tableVerbs(rows, api.name, table));
    return {
      verbs,
      filtered:
        !!verbs.length &&
        rows.some(row => row.filtered && matches(row.component, table)),
    };
  };
  return {
    reach,
    span(role, api): Span | null {
      if (api.kind === 'whole') return null;
      const rows = rowsOf.get(role)?.(api.name) ?? [];
      const names = tables.get(api.name);
      const other = runsIn(
        rows
          .filter(row => row.requestorMask & 1 && row.verbMask)
          .map(row => row.component ?? '')
      );
      if (names) {
        const each = names.map(table => ({
          table,
          ...reach(role, api, table),
        }));
        const count = (verb: Verb) =>
          each.filter(({ verbs }) => verbs.includes(verb)).length;
        return {
          of: names.length,
          counts: {
            read: count('read'),
            create: count('create'),
            change: count('change'),
            delete: count('delete'),
          },
          filtered: each.filter(({ filtered }) => filtered).length,
          other,
          names: each
            .filter(({ verbs }) => verbs.includes('read'))
            .map(({ table }) => table),
        };
      }
      // Without the list: every table, or as many as the rules name.
      const all = tableVerbs(rows, api.name, '\u0000');
      const named = [
        ...new Set(
          rows.flatMap(row => {
            const name = TABLE.exec(row.component ?? '')?.[1];
            return name && !name.includes('*') ? name : [];
          })
        ),
      ];
      const count = (verb: Verb) =>
        all & MASK[verb]
          ? ('all' as const)
          : named.filter(table => reach(role, api, table).verbs.includes(verb))
              .length;
      return {
        of: null,
        counts: {
          read: count('read'),
          create: count('create'),
          change: count('change'),
          delete: count('delete'),
        },
        filtered: rows.filter(row => row.filtered).length,
        other,
        names:
          all & MASK.read
            ? null
            : named.filter(table =>
                reach(role, api, table).verbs.includes('read')
              ),
      };
    },
  };
}

/** `role:4` and `role:4:ai` as the list of callers knows them. */
/** What arrives, from the list of callers that masking keeps. Null where
 *  nothing masks: then there is nothing to say about values. */
export function valuesFromCallers(values: RealValues): ValuesBook | null {
  if (!values.present) return null;
  const found = new Map<string, ValuesCaller | null>();
  const caller = (who: string) => {
    let one = found.get(who);
    if (one === undefined) {
      one =
        callerOf(values, whoIs(who)) ??
        (who.endsWith(':ai')
          ? callerOf(values, whoIs(who.slice(0, -3)))
          : null);
      found.set(who, one);
    }
    return one;
  };
  const about = new Map<string, { kind: Kind; style: string | null }>();
  const kindsAt = new Map<string, Set<Kind>>();
  const waiting = new Map<string, Set<string>>();
  for (const { reads, waiting: open = [] } of values.callers) {
    for (const column of open) {
      const at = waiting.get(column.service) ?? new Set();
      waiting.set(column.service, at.add(columnId(column)));
    }
    for (const { service, table, columns } of reads) {
      for (const { name, class: kind, format, gets } of columns) {
        if (!kind) continue;
        const id = columnId({ service, table, column: name });
        const at = `${service}\n${table}`;
        kindsAt.set(at, (kindsAt.get(at) ?? new Set()).add(kind));
        if (!about.has(id) || gets === 'masked') {
          about.set(id, { kind, style: format });
        }
      }
    }
  }
  const digestOf = (who: string) => {
    const one = caller(who);
    if (!one) return '';
    const { real, check, masked } = stateOf({ ...one, active: true });
    return [real, check, masked]
      .map(columns => columns.map(columnId).sort().join())
      .join('|');
  };
  return {
    decides: !!values.decides,
    of(who, service, table) {
      const one = caller(who);
      if (!one) return null;
      const state = stateOf(
        { ...one, active: true },
        service,
        table ?? undefined
      );
      const empty = emptyFor(one);
      const isEmpty = (column: ColumnRef) => empty.has(columnId(column));
      return {
        ...valuesOf(
          { ...state, masked: state.masked.filter(ref => !isEmpty(ref)) },
          column => about.get(columnId(column)),
          [],
          state.masked.filter(isEmpty)
        ),
        shownToYou: true,
      };
    },
    digest: digestOf,
    aiDiffers: role => {
      const ai = callerOf(values, { role, ai: true });
      const other = callerOf(values, { role });
      return (
        !!ai &&
        !!other &&
        digestOf(`role:${role}:ai`) !== digestOf(`role:${role}`)
      );
    },
    yes: () => null,
    kinds: (service, table) => [...(kindsAt.get(`${service}\n${table}`) ?? [])],
    columns(service, table) {
      const start = columnId({ service, table, column: '' });
      const ids = [
        ...new Set([...about.keys(), ...(waiting.get(service) ?? [])]),
      ].filter(id => id.startsWith(start));
      return ids.map(id => {
        const column = id.slice(start.length);
        const waits = !!waiting.get(service)?.has(id);
        return {
          column,
          kind: waits ? null : (about.get(id)?.kind ?? null),
          gets(who) {
            const one = caller(who);
            if (!one) return null;
            const { real, check, masked } = stateOf(
              { ...one, active: true },
              service,
              table
            );
            const has = (columns: ColumnRef[]) =>
              columns.some(ref => ref.column === column);
            if (has(real) || has(check)) return { way: 'stored', waits: false };
            if (!has(masked)) return null;
            const none = emptyFor(one).has(
              columnId({ service, table, column })
            );
            return { way: none ? 'nothing' : 'covered', waits: false };
          },
        };
      });
    },
    api: service => ({
      deciders: [],
      waiting: waiting.get(service)?.size ?? 0,
      asked: 0,
      covered: true,
    }),
    toCheck: (service, table) => toCheckIn(values, [], service, table),
    admins: (service, table) => adminsGet(values, service, table),
  };
}
