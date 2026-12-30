import {
  ALL_VERBS,
  AccessRow,
  VERB,
  canCall,
  tableVerbs,
} from 'src/app/shared/access/access-rule';
import { looksPersonal } from 'src/app/shared/access/personal-data';
import { parseDfDate } from 'src/app/shared/utilities/access-usage';
import {
  Classified,
  RealValues,
  Sight,
  Who,
  callerOf,
} from 'src/app/shared/access/real-values';
import { sightOf } from 'src/app/shared/access/values-state';

export type { Sight };

/** A column that holds personal data. */
export interface PersonalColumn extends Classified {
  tier: string | null;
}

/** What the last scan said, per table; a scanned clear table is empty. */
export type PersonalScan = Map<string, PersonalColumn[]>;

/** The scan knows a table it has seen; for others the names have to do. */
export function personalColumns(
  scan: PersonalScan | null,
  table: string,
  columns: string[]
): PersonalColumn[] {
  return (
    scan?.get(table) ??
    columns
      .filter(looksPersonal)
      .map(name => ({ name, tier: null, byName: true }))
  );
}

export type ReaderKind = 'key' | 'agent' | 'person' | 'admin';

/** One way through an AI server: with a key, or signed in. */
export interface Way {
  by: 'key' | 'person' | 'admin';
  /** The key or the person; empty for any admin. */
  name: string;
  changes: boolean;
  someRows: boolean;
  sight: Sight;
}

export interface Reader {
  kind: ReaderKind;
  id: number;
  name: string;
  /** The roles, or keys, that let it in. */
  through: string[];
  /** AI servers: every way to the table, each with what it shows. */
  ways: Way[];
  link: unknown[] | null;
  /** People: the working keys they read it with, and their last sign-in. */
  keys?: string[];
  lastSignIn?: Date | null;
  changes: boolean;
  /** A row filter of the role leaves only some records. */
  someRows: boolean;
  sight: Sight;
  lastUsedAt: Date | null;
  /** That call was a test from these pages. */
  tested?: boolean;
  /** Null when the instance does not count calls. */
  calls: number | null;
  usageKnown: boolean;
}

export interface RoleAccess {
  id: number;
  name: string;
  active: boolean;
  rows: Array<AccessRow & { filtered: boolean }>;
}

export interface KeyRecord {
  id: number;
  name: string;
  apiKey: string;
  active: boolean;
  roleId: number | null;
  lastUsedAt: Date | null;
  /** The last call that was no test; undefined where no log tells them apart. */
  realAt?: Date | null;
  calls: number | null;
  usageKnown: boolean;
}

export interface PersonRecord {
  id: number;
  name: string;
  active: boolean;
  /** Per key; the server uses any of them where a key has none. */
  roleIds: number[];
  /** Undefined where nobody looked it up, null = never. */
  lastSignIn?: Date | null;
}

export interface AgentRecord {
  id: number;
  name: string;
  active: boolean;
  roleId: number | null;
  lastUsedAt: Date | null;
}

export interface McpRecord {
  id: number;
  name: string;
  label: string;
  /** Null when its settings could not be read. */
  exposes: string[] | null;
  asksRole: boolean;
  takesKeys: boolean;
  /** The methods its tools use, per API; missing means all of them. */
  verbs?: Record<string, number>;
}

/** Everything the answer is made of. Null marks what could not be read;
 *  what an instance does not have is an empty list. */
export interface ReaderSources {
  keys: KeyRecord[] | null;
  roles: RoleAccess[] | null;
  people: PersonRecord[] | null;
  admins: PersonRecord[] | null;
  agents: AgentRecord[] | null;
  servers: McpRecord[] | null;
  /** What everybody gets of the personal data; null when not known. */
  values: RealValues | null;
}

/** Null: could not be worked out, which is not the same as nobody. */
export interface TableReaders {
  keys: Reader[] | null;
  agents: Reader[] | null;
  people: Reader[] | null;
  admins: Reader[] | null;
  /** Switched off, and would read the table when switched on. */
  stopped: string[];
  /** Work only together with somebody's session. */
  roleless: string[];
  /** Active people without a role of their own, by name. */
  peopleWithoutRole: string[];
  /** Roles that may read it and that no key uses. */
  unusedRoles: Array<{ id: number; name: string }>;
}

const byRole = (admin: PersonRecord) => admin.roleIds.length > 0;

const byName = <T extends { name: string }>(a: T, b: T) =>
  a.name.localeCompare(b.name);

/** A key, or a person signed in, that an AI server lets in. */
export interface Connection {
  by: 'key' | 'person';
  id: number;
  name: string;
  roleIds: number[];
}

/** Who may connect to an AI server, besides admins. */
export function connectionsOf(
  sources: Pick<ReaderSources, 'keys' | 'people' | 'roles'>,
  server: Pick<McpRecord, 'name' | 'asksRole' | 'takesKeys'>
): Connection[] {
  const roles = new Map(
    (sources.roles ?? []).filter(role => role.active).map(r => [r.id, r])
  );
  const keys = (server.takesKeys ? (sources.keys ?? []) : []).map(
    ({ id, name, active, roleId }) => ({
      by: 'key' as const,
      id,
      name,
      active,
      roleIds: roleId === null ? [] : [roleId],
    })
  );
  const people = (sources.people ?? []).map(person => ({
    by: 'person' as const,
    ...person,
  }));
  return [...keys, ...people]
    .filter(
      ({ active, roleIds }) =>
        active &&
        roleIds.some(id => {
          const role = roles.get(id);
          return (
            !!role &&
            (!server.asksRole || canCall(role.rows, server.name, 'GET', ''))
          );
        })
    )
    .map(({ by, id, name, roleIds }) => ({ by, id, name, roleIds }))
    .sort((a, b) => a.by.localeCompare(b.by) || byName(a, b));
}

export function tableReaders(
  sources: ReaderSources,
  service: string,
  table: string,
  personal: PersonalColumn[]
): TableReaders {
  const sight = (who: Who): Sight =>
    sightOf(sources.values, who, service, table, personal);
  const reading = new Map<number, { role: RoleAccess; mask: number }>();
  const readingWhenOn = new Set<number>();
  for (const role of sources.roles ?? []) {
    const mask = tableVerbs(role.rows, service, table);
    if (!(mask & VERB.GET)) continue;
    readingWhenOn.add(role.id);
    if (role.active) reading.set(role.id, { role, mask });
  }
  const someRows = (role: RoleAccess) =>
    role.rows.some(
      row => row.filtered && tableVerbs([row], service, table) & VERB.GET
    );
  const viaRole = (roleId: number | null) =>
    roleId === null ? undefined : reading.get(roleId);

  const keys =
    sources.keys && sources.roles
      ? sources.keys
          .filter(key => key.active)
          .flatMap((key): Reader[] => {
            const via = viaRole(key.roleId);
            if (!via) return [];
            return [
              {
                kind: 'key',
                id: key.id,
                name: key.name,
                through: [via.role.name],
                ways: [],
                link: ['/api-connections/api-keys', key.id],
                changes: (via.mask & ~VERB.GET) !== 0,
                someRows: someRows(via.role),
                sight: sight({ key: key.id }),
                ...lastCall(sources.values, key),
                calls: key.calls,
                usageKnown: key.usageKnown,
              },
            ];
          })
          .sort(byName)
      : null;

  const people =
    sources.people && sources.roles
      ? sources.people
          .filter(person => person.active)
          .flatMap((person): Reader[] => {
            const via = [...new Set(person.roleIds)].flatMap(
              id => viaRole(id) ?? []
            );
            if (!via.length) return [];
            const sights = via.map(v =>
              sight({ person: person.id, role: v.role.id })
            );
            return [
              {
                kind: 'person',
                id: person.id,
                name: person.name,
                through: via.map(v => v.role.name),
                ways: [],
                link: ['/admin-settings/users', person.id],
                keys: (sources.keys ?? [])
                  .filter(
                    key => key.active && via.some(v => v.role.id === key.roleId)
                  )
                  .map(key => key.name),
                lastSignIn: person.lastSignIn,
                changes: via.some(v => v.mask & ~VERB.GET),
                someRows: via.every(v => someRows(v.role)),
                sight: widest(sights),
                lastUsedAt: null,
                calls: null,
                usageKnown: false,
              },
            ];
          })
          .sort(byName)
      : null;

  const registered = (sources.agents ?? [])
    .filter(agent => agent.active)
    .flatMap((agent): Reader[] => {
      const via = viaRole(agent.roleId);
      if (!via) return [];
      return [
        {
          kind: 'agent',
          id: agent.id,
          name: agent.name,
          through: [via.role.name],
          ways: [],
          link: ['/agents'],
          changes: (via.mask & ~VERB.GET) !== 0,
          someRows: someRows(via.role),
          sight: sight({ agent: `agent:${agent.id}` }),
          lastUsedAt: agent.lastUsedAt,
          calls: null,
          usageKnown: !!agent.lastUsedAt,
        },
      ];
    });

  // An MCP server passes on what the role of whoever connects may do.
  const reader = ({ by, id }: Connection) =>
    (by === 'key' ? keys : people)?.find(r => r.id === id);
  // An admin without a role of their own may do everything the server offers.
  const freeAdmins =
    sources.admins?.filter(a => a.active && !byRole(a)).map(a => a.id) ?? null;
  const servers = (sources.servers ?? [])
    .filter(server => server.exposes?.includes(service))
    .flatMap((server): Reader[] => {
      const offers = server.verbs?.[service] ?? ALL_VERBS;
      if (!(offers & VERB.GET)) return [];
      const changes = (offers & ~VERB.GET) !== 0;
      const ways = connectionsOf(sources, server).flatMap(
        (connected): Way[] => {
          const reads = reader(connected);
          const agents = connected.roleIds
            .filter(role => viaRole(role))
            .map(role =>
              connected.by === 'key'
                ? `mcp:${server.id}:key:${connected.id}`
                : `mcp:${server.id}:role:${role}`
            )
            // The server knows better whom it lets in.
            .filter(
              agent =>
                !sources.values?.byCaller || callerOf(sources.values, { agent })
            );
          if (!reads || !agents.length) return [];
          return [
            {
              by: connected.by,
              name: connected.name,
              changes: changes && reads.changes,
              someRows: reads.someRows,
              sight: widest(agents.map(agent => sight({ agent }))),
            },
          ];
        }
      );
      const through = ways.map(way => way.name);
      if (freeAdmins?.length !== 0) {
        ways.push({
          by: 'admin',
          name: '',
          changes,
          someRows: false,
          sight: sight({ admin: null, ai: true }),
        });
      }
      if (!ways.length) return [];
      return [
        {
          kind: 'agent',
          id: server.id,
          name: server.label || server.name,
          through,
          ways,
          link: ['/ai/mcp', server.id],
          changes: ways.some(way => way.changes),
          someRows: ways.every(way => way.someRows),
          sight: widest(ways.map(way => way.sight)),
          lastUsedAt: null,
          calls: null,
          usageKnown: false,
        },
      ];
    });

  // An admin with a role of their own is held to it.
  const admins =
    sources.admins && (sources.roles || !sources.admins.some(byRole))
      ? sources.admins
          .filter(admin => admin.active)
          .flatMap((admin): Reader[] => {
            const via = admin.roleIds.flatMap(id => viaRole(id) ?? []);
            if (byRole(admin) && !via.length) return [];
            return [
              {
                kind: 'admin',
                id: admin.id,
                name: admin.name,
                through: via.map(v => v.role.name),
                ways: [],
                link: null,
                changes: !via.length || via.some(v => v.mask & ~VERB.GET),
                someRows: via.length > 0 && via.every(v => someRows(v.role)),
                sight: via.length
                  ? widest(
                      via.map(v => sight({ person: admin.id, role: v.role.id }))
                    )
                  : sight({ admin: admin.name }),
                lastUsedAt: null,
                calls: null,
                usageKnown: false,
              },
            ];
          })
          .sort(byName)
      : null;

  return {
    keys,
    people,
    agents:
      sources.agents &&
      sources.roles &&
      sources.servers?.every(server => server.exposes !== null)
        ? [...servers, ...registered].sort(byName)
        : null,
    admins,
    stopped: (sources.keys ?? [])
      .filter(
        key =>
          key.roleId !== null &&
          readingWhenOn.has(key.roleId) &&
          (!key.active || !reading.has(key.roleId))
      )
      .map(key => key.name),
    roleless: (sources.keys ?? [])
      .filter(key => key.active && key.roleId === null)
      .map(key => key.name),
    peopleWithoutRole: (sources.people ?? [])
      .filter(person => person.active && !person.roleIds.length)
      .map(person => person.name)
      .sort((a, b) => a.localeCompare(b)),
    unusedRoles: sources.keys
      ? [...reading.values()]
          .map(({ role: { id, name } }) => ({ id, name }))
          .filter(role => !sources.keys?.some(key => key.roleId === role.id))
          .sort(byName)
      : [],
  };
}

/** The most that any of them shows. */
function widest(sights: Sight[]): Sight {
  const order: Sight[] = [
    'clear',
    'partly',
    'unknown',
    'check',
    'undecided',
    'masked',
    'none',
  ];
  return order.find(sight => sights.includes(sight)) ?? 'none';
}

/** Keys that may ask for the whole list, for a call to copy. */
export function listingKeys(
  sources: ReaderSources,
  service: string,
  table: string
): KeyRecord[] {
  return (sources.keys ?? []).filter(key => {
    const role = sources.roles?.find(r => r.id === key.roleId);
    return (
      key.active &&
      !!key.apiKey &&
      !!role?.active &&
      canCall(role.rows, service, 'GET', `_table/${table}`)
    );
  });
}

/* ---- export ---- */

export interface ReadersFile {
  instance: string;
  service: string;
  table: string;
  checkedAt: Date;
  checkedBy: string;
}

/** The cell that says how somebody gets in. */
const THROUGH = 5;

/** A line per reader and way. A group that could not be read says so in the file. */
export function readersCsv(
  readers: TableReaders,
  personal: PersonalColumn[],
  file: ReadersFile,
  t: (key: string, params?: Record<string, unknown>) => string
): string {
  const words = (key: string, params?: Record<string, unknown>) =>
    t(`dataExplorer.readers.${key}`, params);
  const groups: Array<[ReaderKind, Reader[] | null]> = [
    ['key', readers.keys],
    ['agent', readers.agents],
    ['person', readers.people],
    ['admin', readers.admins],
  ];
  const place = [file.instance, file.service, file.table];
  const checked = [
    file.checkedAt.toISOString().replace(/\.\d+Z$/, 'Z'),
    file.checkedBy,
  ];
  const line = (
    kind: ReaderKind,
    reader: Reader | null,
    note = '',
    way: Reader | Way | null = reader
  ) => [
    ...place,
    words(`kind.${kind}`),
    reader?.name ?? note,
    way && 'by' in way
      ? words(`way.${way.by}`, { name: way.name })
      : (reader?.through.join('; ') ?? ''),
    way
      ? words(way.changes ? 'readsAndChanges' : 'reads') +
        (way.someRows ? ` (${words('someRows')})` : '')
      : '',
    personal
      .filter(c => !c.waits)
      .map(c => c.name)
      .join('; '),
    way ? words(`sight.${way.sight}`) : '',
    (reader?.tested ? null : reader?.lastUsedAt)
      ?.toISOString()
      .replace(/\.\d+Z$/, 'Z') ??
      (reader?.tested
        ? words('lastTest', { when: utc(reader.lastUsedAt) })
        : reader?.usageKnown
          ? words('never')
          : ''),
    reader?.calls?.toString() ?? '',
    ...checked,
  ];
  const head = [
    'instance',
    'api',
    'table',
    'kind',
    'name',
    'through',
    'access',
    'personalColumns',
    'personalData',
    'lastUsed',
    'calls',
    'checkedAt',
    'checkedBy',
  ].map(column => words(`csv.${column}`));
  const lines = groups.flatMap(([kind, list]) => {
    if (!list) return [line(kind, null, words('notKnown'))];
    const lines = list.flatMap(reader =>
      reader.ways.length
        ? reader.ways.map(way => line(kind, reader, '', way))
        : [line(kind, reader)]
    );
    if (kind === 'person') {
      for (const name of readers.peopleWithoutRole) {
        const cells = line(kind, null, name);
        cells[THROUGH] = words('noRole');
        lines.push(cells);
      }
    }
    return lines.length ? lines : [line(kind, null, words('nobody'))];
  });
  return [head, ...lines].map(l => l.map(csvCell).join(',')).join('\r\n');
}

/** Cells are always written as text. */
function csvCell(value: string): string {
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const utc = (date: Date | null) =>
  date?.toISOString().replace(/\.\d+Z$/, 'Z') ?? '';

/** The log of calls and the counter of a key may be apart by so much. */
const TOGETHER_MS = 5_000;

/** When a key was last used, as its own page says it. Without such a call the
 *  last test from these pages, named as one. */
function lastCall(
  values: RealValues | null,
  { id, lastUsedAt, realAt }: KeyRecord
): Pick<Reader, 'lastUsedAt' | 'tested'> {
  const test = parseDfDate(
    values?.callers.find(c => c.kind === 'key' && c.id === `${id}`)?.lastTestAt
  );
  if (realAt) return { lastUsedAt: realAt, tested: false };
  if (realAt === null) {
    const at = test ?? lastUsedAt;
    return { lastUsedAt: at, tested: !!at };
  }
  const tested =
    !!test &&
    !!lastUsedAt &&
    lastUsedAt.getTime() <= test.getTime() + TOGETHER_MS;
  return { lastUsedAt, tested };
}
