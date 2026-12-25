import {
  AccessRow,
  VERB,
  canCall,
  tableVerbs,
} from 'src/app/shared/access/access-rule';
import { looksPersonal } from 'src/app/shared/access/personal-data';
import { AccessSettings } from '../adf-data-masking/data-masking.types';

/** A column that holds personal data. */
export interface PersonalColumn {
  name: string;
  /** Null when nothing but the name says so. */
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
    columns.filter(looksPersonal).map(name => ({ name, tier: null }))
  );
}

/** How the personal data of a table reaches someone. `none`: it has none. */
export type Sight = 'none' | 'clear' | 'partly' | 'masked' | 'unknown';

export interface Masking {
  on: boolean;
  /** Null when it could not be read. */
  access: AccessSettings | null;
}

const UNMASKED: Masking = { on: false, access: null };

function sightOfRole(
  personal: PersonalColumn[],
  { on, access }: Masking,
  roleId: number | null,
  agent = false
): Sight {
  if (!personal.length) return 'none';
  if (!on) return 'clear';
  if (!access) return 'unknown';
  if (agent && access.ai === 'masked') return 'masked';
  const role = access.roles.find(r => r.roleId === roleId);
  if (!role?.enabled) return 'masked';
  const kept =
    role.scope === 'all'
      ? 0
      : personal.filter(c => c.tier === 'restricted').length;
  return !kept ? 'clear' : kept === personal.length ? 'masked' : 'partly';
}

function sightOfAdmin(
  personal: PersonalColumn[],
  { on, access }: Masking,
  adminId: number,
  now: number
): Sight {
  if (!personal.length) return 'none';
  if (!on) return 'clear';
  if (!access) return 'unknown';
  const { mode, grants } = access.admins;
  if (mode === 'none') return 'masked';
  if (mode === 'all') return 'clear';
  const grant = grants.find(g => g.adminId === adminId);
  const valid =
    !!grant && (!grant.expiresAt || Date.parse(grant.expiresAt) > now);
  return valid ? 'clear' : 'masked';
}

/** A server that only admins may connect to. */
function sightOfAdminAgent(
  personal: PersonalColumn[],
  masking: Masking
): Sight {
  if (!personal.length) return 'none';
  if (!masking.on) return 'clear';
  if (!masking.access) return 'unknown';
  const { ai, admins } = masking.access;
  return ai === 'masked' || admins.mode === 'none' ? 'masked' : 'clear';
}

export type ReaderKind = 'key' | 'agent' | 'person' | 'admin';

export interface Reader {
  kind: ReaderKind;
  id: number;
  name: string;
  /** The roles, or keys, that let it in. */
  through: string[];
  link: unknown[] | null;
  changes: boolean;
  /** A row filter of the role leaves only some records. */
  someRows: boolean;
  sight: Sight;
  lastUsedAt: Date | null;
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
  calls: number | null;
  usageKnown: boolean;
}

export interface PersonRecord {
  id: number;
  name: string;
  active: boolean;
  /** Per key; the server uses any of them where a key has none. */
  roleIds: number[];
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
  masking: Masking | null;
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
  /** Active people without a role of their own. */
  peopleWithoutRole: number;
  /** Roles that may read it and that no key uses. */
  unusedRoles: Array<{ id: number; name: string }>;
}

const byRole = (admin: PersonRecord) => admin.roleIds.length > 0;

const byName = <T extends { name: string }>(a: T, b: T) =>
  a.name.localeCompare(b.name);

export function tableReaders(
  sources: ReaderSources,
  service: string,
  table: string,
  personal: PersonalColumn[],
  now = Date.now()
): TableReaders {
  const masking =
    sources.masking ??
    (personal.length ? { on: true, access: null } : UNMASKED);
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
                link: ['/api-connections/api-keys', key.id],
                changes: (via.mask & ~VERB.GET) !== 0,
                someRows: someRows(via.role),
                sight: sightOfRole(personal, masking, via.role.id),
                lastUsedAt: key.lastUsedAt,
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
              sightOfRole(personal, masking, v.role.id)
            );
            return [
              {
                kind: 'person',
                id: person.id,
                name: person.name,
                through: via.map(v => v.role.name),
                link: ['/admin-settings/users', person.id],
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
          link: ['/agents'],
          changes: (via.mask & ~VERB.GET) !== 0,
          someRows: someRows(via.role),
          sight: sightOfRole(personal, masking, via.role.id, true),
          lastUsedAt: agent.lastUsedAt,
          calls: null,
          usageKnown: !!agent.lastUsedAt,
        },
      ];
    });

  // An MCP server passes on what the role of whoever connects may do.
  const roleIdsOf = new Map<Reader, number[]>([
    ...(keys ?? []).map((key): [Reader, number[]] => [
      key,
      [sources.keys?.find(k => k.id === key.id)?.roleId ?? 0],
    ]),
    ...(people ?? []).map((person): [Reader, number[]] => [
      person,
      sources.people?.find(p => p.id === person.id)?.roleIds ?? [],
    ]),
  ]);
  const servers = (sources.servers ?? [])
    .filter(server => server.exposes?.includes(service))
    .map((server): Reader => {
      const connected = [...roleIdsOf].filter(
        ([reader, ids]) =>
          (server.takesKeys || reader.kind !== 'key') &&
          (!server.asksRole ||
            ids.some(id =>
              canCall(viaRole(id)?.role.rows ?? [], server.name, 'GET', '')
            ))
      );
      return {
        kind: 'agent',
        id: server.id,
        name: server.label || server.name,
        through: connected.map(([reader]) => reader.name),
        link: ['/ai/mcp', server.id],
        changes: connected.some(([reader]) => reader.changes),
        someRows:
          connected.length > 0 &&
          connected.every(([reader]) => reader.someRows),
        sight: connected.length
          ? widest(
              connected.flatMap(([, ids]) =>
                ids.map(id => sightOfRole(personal, masking, id, true))
              )
            )
          : sightOfAdminAgent(personal, masking),
        lastUsedAt: null,
        calls: null,
        usageKnown: false,
      };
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
                link: null,
                changes: !via.length || via.some(v => v.mask & ~VERB.GET),
                someRows: via.length > 0 && via.every(v => someRows(v.role)),
                sight: via.length
                  ? widest(
                      via.map(v => sightOfRole(personal, masking, v.role.id))
                    )
                  : sightOfAdmin(personal, masking, admin.id, now),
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
    peopleWithoutRole: (sources.people ?? []).filter(
      person => person.active && !person.roleIds.length
    ).length,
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
  const order: Sight[] = ['clear', 'partly', 'unknown', 'masked', 'none'];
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

/** A line per reader. A group that could not be read says so in the file. */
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
  const line = (kind: ReaderKind, reader: Reader | null, note = '') => [
    ...place,
    words(`kind.${kind}`),
    reader?.name ?? note,
    reader?.through.join('; ') ?? '',
    reader
      ? words(reader.changes ? 'readsAndChanges' : 'reads') +
        (reader.someRows ? ` (${words('someRows')})` : '')
      : '',
    personal.map(c => c.name).join('; '),
    reader ? words(`sight.${reader.sight}`) : '',
    reader?.lastUsedAt?.toISOString().replace(/\.\d+Z$/, 'Z') ??
      (reader?.usageKnown ? words('never') : ''),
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
    const lines = list.map(reader => line(kind, reader));
    const count = readers.peopleWithoutRole;
    if (kind === 'person' && count) {
      lines.push(line(kind, null, words('peopleWithoutRole', { count })));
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
