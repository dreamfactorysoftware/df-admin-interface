import {
  Decided,
  NOTHING_DECIDED,
  isUnlimited,
  realColumns,
} from '../decisions/decisions.logic';
import { AgentRecord, AiAgent, aiAgents } from '../access/ai-agents';
import type { RealValues } from '../access/real-values';
import {
  joinLines,
  lineOf,
  newKeysMasked,
  readersAt,
} from '../access/values-state';
import { ROUTES } from '../types/routes';
import { filterUserServices } from '../utilities/user-services';
import {
  API_PORTS,
  ApiPort,
  ApiRow,
  FollowedCheck,
  PersonalData,
  PlatformPort,
  PortCell,
  SetupId,
  SetupItem,
  SetupLink,
  SetupState,
} from './setup.types';

/** What the server told us. null = the read failed or is not allowed. */
export interface SetupFacts {
  services: ServiceFact[] | null;
  /** service type -> group ("mysql" -> "Database") */
  groups: Record<string, string>;
  /** service type -> its name for people ("mysql" -> "MySQL") */
  labels?: Record<string, string> | null;
  roles: RoleFact[] | null;
  apps: AppFact[] | null;
  usage: UsageFact[] | null;
  /** APIs that a key called from outside this interface; null without a log
   *  of calls. */
  outside?: string[] | null;
  limits: LimitFact[] | null;
  masking: MaskingFact | null;
  baselines: BaselineFact[] | null;
  mcp: McpFact[] | null;
  /** The list of agents; null where there is none. */
  agents?: Array<Omit<AgentRecord, 'active'> & { isActive?: boolean }> | null;
  admins: number | null;
  catalog: number | null;
  /** Somebody is told what no admin should have to find out alone. */
  alerts: boolean | null;
  scripts: number | null;
  tasks: number | null;
  aauth: { enabled?: boolean } | null;
  /** Items the licence or build lacks. */
  locked: SetupId[];
}
export interface ServiceFact {
  id: number;
  name: string;
  label?: string;
  type: string;
  isActive?: boolean;
  createdById?: number | null;
}
export interface RoleFact {
  id: number;
  lastModifiedDate?: string | null;
  isActive?: boolean;
  roleServiceAccessByRoleId?: Array<{
    serviceId: number | null;
    verbMask: number;
    requestorMask?: number;
    component?: string | null;
    filters?: unknown[] | null;
  }>;
}
export interface AppFact {
  id: number;
  name: string;
  description?: string | null;
  isActive?: boolean;
  roleId?: number | null;
  createdById?: number | null;
  lastModifiedDate?: string | null;
}
export interface UsageFact {
  subjectId?: number;
  name: string;
  isActive?: boolean;
  lastDeniedAt?: string | null;
  topServices?: Array<{ service: string; requests: number }> | null;
}
export interface LimitFact {
  id?: number;
  rate?: number;
  period?: string | number;
  type: string;
  isActive?: boolean;
  serviceId?: number | null;
  roleId?: number | null;
}
export interface MaskingFact {
  /** Who gets what of it, as the server says. */
  values: RealValues;
  /** service name -> counts; a database that is covered but never scanned has
   *  scanned: false. Services masking cannot cover are absent. */
  services: Record<
    string,
    {
      scanned: boolean;
      masked: number;
      /** Columns that probably are personal and wait for a decision. */
      review?: number;
      /** There are more of those than `review` says. */
      reviewCut?: boolean;
    }
  >;
}
export interface BaselineFact {
  id?: string;
  name?: string;
  adopted?: boolean;
  /** The one this instance goes by; an older server does not keep it. */
  chosen?: boolean;
  /** Only of the one that is followed: what can be checked, open ones first. */
  checks?: FollowedCheck[];
}
export interface McpFact {
  id: number;
  name: string;
  label?: string;
  isActive?: boolean;
  /** The APIs on the server's list; null or empty without one. */
  exposed: string[] | null;
  /** The APIs whose keys it lets in as well. */
  letsIn?: string[];
}

/** The baseline that is followed: the one that was chosen, else applied. */
export const followedOf = (list: BaselineFact[] | null) =>
  list?.find(b => b.chosen) ?? list?.find(b => b.adopted);

/** Service groups that are APIs in their own right, and where they live. */
const API_GROUPS: Record<string, string> = {
  Database: 'database',
  'Big Data': 'database',
  Script: 'scripting',
  'Remote Service': 'network',
  File: 'file',
  Excel: 'file',
  'API Builder': 'api-builder',
};
/** POST | PUT | PATCH | DELETE */
const WRITE = 2 | 4 | 8 | 16;
const SSO_GROUPS = ['LDAP', 'SSO', 'OAuth'];
/** An app reports only its three busiest APIs. */
const TOP_SERVICES = 3;

const ROLES = '/api-connections/role-based-access';
const KEYS = '/api-connections/api-keys';

/** Where each item is done, and which sidebar entry carries its dot. */
export const SETUP_NAV: Record<SetupId, string> = {
  api: '/api-connections/api-types/database',
  call: '/api-connections/api-docs',
  role: ROLES,
  key: KEYS,
  limit: '/api-security/rate-limiting',
  mask: '/api-security/data-masking',
  baseline: '/api-security/compliance',
  mcp: '/ai/mcp',
  ai: '/ai/connections',
  catalog: '/ai/semantic-catalog',
  sso: '/api-security/authentication',
  admin: '/admin-settings/admins',
  alert: '/alerts',
  script: '/api-connections/event-scripts',
  task: '/system-settings/scheduler',
  aauth: '/api-security/aauth',
};

/** These are done by creating a record, so an open one links to its form. */
const CREATED: PlatformPort[] = ['sso', 'admin', 'ai', 'script', 'task'];

/** The recommended order: reach an API, protect it, hand it to agents, then
 *  the things around it. */
const ORDER: SetupId[] = [
  'api',
  'call',
  'role',
  'key',
  'limit',
  'mask',
  'baseline',
  'mcp',
  'ai',
  'catalog',
  'admin',
  'sso',
  'alert',
  'script',
  'task',
  'aauth',
];

export function apiRowKey(port: ApiPort, api: string): string {
  return `${port}:${api}`;
}

/** What every page says about the setup comes from this function. */
export function deriveSetup(
  facts: SetupFacts,
  dismissed: ReadonlySet<string>,
  decided: Decided = NOTHING_DECIDED
): SetupState {
  const rows = apiRows(facts, dismissed, decided);
  const items = ORDER.map(id => {
    if (id === 'api') return firstApi(facts, rows);
    return isApiPort(id)
      ? apiItem(id, facts, rows, dismissed)
      : platformItem(id, facts, dismissed);
  }).filter((item): item is SetupItem => !!item);
  const counted = items.filter(item => !item.locked && !item.dismissed);
  return {
    rows,
    items,
    done: counted.filter(item => item.state === 'ok').length,
    total: counted.length,
    next: items.find(item => item.state === 'open'),
  };
}

function isApiPort(id: SetupId): id is ApiPort {
  return (API_PORTS as readonly string[]).includes(id);
}

function firstApi(facts: SetupFacts, rows: ApiRow[]): SetupItem | null {
  if (!facts.services) return null;
  return {
    id: 'api',
    state: rows.length ? 'ok' : 'open',
    locked: false,
    dismissed: false,
    link: { path: `${SETUP_NAV.api}/create` },
  };
}

const NONE_LEFT: Partial<Record<ApiPort, (facts: SetupFacts) => boolean>> = {
  role: facts => !facts.roles?.length,
  // The apps every install comes with have no role.
  key: facts => !facts.apps?.some(app => app.roleId),
  limit: facts => !facts.limits?.length,
  mcp: facts => !facts.mcp?.length,
};

function apiItem(
  id: ApiPort,
  facts: SetupFacts,
  rows: ApiRow[],
  dismissed: ReadonlySet<string>
): SetupItem | null {
  const known: Record<ApiPort, unknown> = {
    call: facts.usage || facts.outside,
    role: facts.roles,
    key: facts.apps && facts.roles,
    limit: facts.limits,
    mask: facts.masking,
    mcp: facts.mcp,
  };
  const locked = facts.locked.includes(id);
  if (!facts.services || (!known[id] && !locked)) return null;
  const cells = rows.map(row => row.ports[id]);
  const firstOpenRow = rows.find(row => row.ports[id].state === 'open');
  const done = cells.filter(cell => cell.state === 'ok').length;
  const open = cells.filter(cell => cell.state === 'open').length;
  const isDismissed = dismissed.has(id);
  return {
    id,
    state:
      locked || isDismissed ? 'idle' : open ? 'open' : done ? 'ok' : 'idle',
    locked,
    dismissed: isDismissed,
    done,
    of: done + open,
    api: firstOpenRow?.label,
    count: firstOpenRow?.ports[id].count,
    none: NONE_LEFT[id]?.(facts),
    link: firstOpenRow?.ports[id].link ?? { path: SETUP_NAV[id] },
  };
}

function platformItem(
  id: PlatformPort,
  facts: SetupFacts,
  dismissed: ReadonlySet<string>
): SetupItem | null {
  const inGroup = (groups: string[]) =>
    facts.services &&
    facts.services.some(s => groups.includes(facts.groups[s.type]));
  const done: Record<PlatformPort, boolean | null> = {
    baseline: facts.baselines && !!followedOf(facts.baselines),
    sso: inGroup(SSO_GROUPS),
    admin: facts.admins === null ? null : facts.admins > 1,
    ai: inGroup(['AI']),
    catalog: facts.catalog === null ? null : facts.catalog > 0,
    alert: facts.alerts ?? null,
    script: facts.scripts === null ? null : facts.scripts > 0,
    task: facts.tasks === null ? null : facts.tasks > 0,
    aauth: facts.aauth && !!facts.aauth.enabled,
  };
  const locked = facts.locked.includes(id);
  if (done[id] === null && !locked) return null;
  const isDismissed = dismissed.has(id);
  return {
    id,
    state: done[id] ? 'ok' : locked || isDismissed ? 'idle' : 'open',
    locked,
    dismissed: isDismissed && !done[id],
    link: {
      path:
        done[id] || !CREATED.includes(id)
          ? SETUP_NAV[id]
          : `${SETUP_NAV[id]}/create`,
    },
  };
}

function apiRows(
  facts: SetupFacts,
  dismissed: ReadonlySet<string>,
  decided: Decided
): ApiRow[] {
  const apis = filterUserServices(facts.services).filter(
    s => s.isActive !== false && API_GROUPS[facts.groups[s.type]]
  );
  const activeRoles = (facts.roles ?? []).filter(r => r.isActive !== false);
  // How the server matches a grant: an empty path is the service root and
  // nothing below it, and a grant on all services counts only for `*` or the
  // root. The root of a database just lists its resources, so it does not
  // reach the data; a script or a remote service answers there.
  const grants = (role: RoleFact, api: ServiceFact) =>
    (role.roleServiceAccessByRoleId ?? [])
      .map(a => ({ ...a, path: (a.component ?? '').trim() }))
      .filter(
        a =>
          a.verbMask > 0 &&
          (a.serviceId
            ? a.serviceId === api.id
            : a.path === '' || a.path === '*')
      );
  const reaches = (role: RoleFact, api: ServiceFact) =>
    grants(role, api).some(
      a =>
        a.path !== '' || API_GROUPS[facts.groups[api.type]] !== ROUTES.DATABASE
    );
  // The whole service, unfiltered, with write access.
  const isWide = (role: RoleFact, api: ServiceFact) =>
    grants(role, api).some(
      a =>
        (a.verbMask & WRITE) > 0 &&
        !a.filters?.length &&
        ['*', '_table/*'].includes(a.path)
    );
  // This interface calls every API too, as "admin".
  const callers = (facts.usage ?? []).filter(app => app.name !== 'admin');
  const called = new Set(
    facts.outside ??
      callers.flatMap(app => app.topServices ?? []).map(s => s.service)
  );
  const usageCutOff =
    !facts.outside &&
    callers.some(app => (app.topServices?.length ?? 0) >= TOP_SERVICES);
  const limits = (facts.limits ?? []).filter(l => l.isActive !== false);
  const agentsOfAll = agentsOf(facts).filter(({ active }) => active);

  return apis.map(api => {
    const roles = activeRoles.filter(role => reaches(role, api));
    const roleIds = new Set(roles.map(role => role.id));
    const keys = (facts.apps ?? []).filter(
      app => app.isActive !== false && app.roleId && roleIds.has(app.roleId)
    );
    const applied = limits.filter(
      l =>
        l.type === 'instance' ||
        l.type === 'instance.each_user' ||
        (/^instance\.(each_user\.)?service/.test(l.type) &&
          l.serviceId === api.id) ||
        (l.type === 'instance.role' && !!l.roleId && roleIds.has(l.roleId))
    );
    // A limit on roles counts for the keys with these roles only.
    const byRole =
      applied.length > 0 && applied.every(l => l.type === 'instance.role');
    const limitedKeys = byRole
      ? keys.filter(key => applied.some(l => l.roleId === key.roleId)).length
      : undefined;
    // Whoever made one knows that they exist; the others were left on purpose.
    const limited = applied.length > 0 && (limitedKeys !== 0 || !keys.length);
    const unlimited =
      keys.length > 0 && keys.every(key => isUnlimited(decided, key));
    const mask = facts.masking?.services[api.name];
    const personal =
      mask && personalData(mask, facts.masking?.values, api.name, decided);
    const agents = agentsOfAll.filter(({ kind, exposed, roleId }) =>
      kind === 'server'
        ? !exposed || exposed.includes(api.name)
        : roleId !== null && roleIds.has(roleId)
    );
    const cell = (
      port: ApiPort,
      link: SetupLink,
      ok: boolean,
      idle?: PortCell['idle'],
      count?: number
    ): PortCell => {
      if (ok) return { state: 'ok', link, count };
      if (facts.locked.includes(port))
        return { state: 'idle', idle: 'na', link };
      if (idle) return { state: 'idle', idle, link };
      if (dismissed.has(port) || dismissed.has(apiRowKey(port, api.name)))
        return { state: 'idle', idle: 'dismissed', link };
      return { state: 'open', link, count };
    };
    const wide = roles.some(role => isWide(role, api));
    const ports: Record<ApiPort, PortCell> = {
      call: cell(
        'call',
        { path: `${SETUP_NAV.call}/${api.name}` },
        called.has(api.name),
        !(facts.usage || facts.outside) || usageCutOff ? 'unknown' : undefined
      ),
      role: cell(
        'role',
        roles.length === 1
          ? { path: `${ROLES}/${roles[0].id}` }
          : roles.length
            ? { path: ROLES, query: onlyThese(roles) }
            : { path: `${ROLES}/create`, query: { service: api.id } },
        roles.length > 0,
        facts.roles ? undefined : 'unknown',
        roles.length || undefined
      ),
      key: cell(
        'key',
        keys.length === 1
          ? { path: `${KEYS}/${keys[0].id}` }
          : keys.length
            ? { path: KEYS, query: onlyThese(keys) }
            : { path: `${KEYS}/create`, query: { role: roles[0]?.id } },
        keys.length > 0,
        !facts.apps ? 'unknown' : roles.length ? undefined : 'needsRole',
        keys.length || undefined
      ),
      limit: cell(
        'limit',
        limited
          ? { path: SETUP_NAV.limit }
          : { path: `${SETUP_NAV.limit}/create`, query: { service: api.id } },
        limited,
        !facts.limits ? 'unknown' : unlimited ? 'decided' : undefined
      ),
      mask: cell(
        'mask',
        { path: SETUP_NAV.mask, query: { service: api.name } },
        !!mask &&
          mask.scanned &&
          (!!personal?.masked || (!mask.masked && !personal?.readable)),
        !facts.masking
          ? 'unknown'
          : !mask
            ? 'na'
            : personal && isDecided(personal, decided)
              ? 'decided'
              : undefined,
        mask?.masked
      ),
      mcp: cell(
        'mcp',
        facts.mcp?.length === 1
          ? {
              path: `${SETUP_NAV.mcp}/${facts.mcp[0].id}`,
              query: { tab: 'tools' },
            }
          : facts.mcp?.length
            ? { path: SETUP_NAV.mcp }
            : { path: `${SETUP_NAV.mcp}/create`, query: { service: api.name } },
        agents.some(({ kind }) => kind === 'server'),
        facts.mcp ? undefined : 'unknown'
      ),
    };
    if (wide && ports.role.state === 'ok') ports.role.warn = true;
    return {
      id: api.id,
      name: api.name,
      label: api.label || api.name,
      type: api.type,
      typeLabel: facts.labels?.[api.type] ?? api.type,
      link: `/api-connections/api-types/${API_GROUPS[facts.groups[api.type]]}/${api.id}`,
      ports,
      open: API_PORTS.filter(port => ports[port].state === 'open').length,
      keys: keys.map(({ id, name }) => ({ id, name })),
      limits: applied,
      ...(limitedKeys !== undefined && { limitedKeys }),
      agents: agents.map(({ name, path }) => ({ name, path })),
      personal,
    };
  });
}

/** Opens a list on exactly these records. */
export const onlyThese = (records: Array<{ id: number }>) => ({
  only: records.map(({ id }) => id).join(),
});

function agentsOf(facts: SetupFacts): AiAgent[] {
  const { mcp, apps, roles, services, agents } = facts;
  const servers = mcp ?? [];
  const byName = new Map(services?.map(({ id, name }) => [name, id]));
  const letsIn = (server: McpFact, roleId?: number | null) => {
    const open = [
      server.id,
      ...(server.letsIn ?? []).map(name => byName.get(name)),
    ];
    return !!roles
      ?.find(({ id }) => id === roleId)
      ?.roleServiceAccessByRoleId?.some(
        ({ serviceId, verbMask }) =>
          verbMask > 0 && (!serviceId || open.includes(serviceId))
      );
  };
  return aiAgents(
    servers.map(({ isActive, ...server }) => ({
      ...server,
      active: isActive !== false,
    })),
    (apps ?? []).map(({ id, name, description, roleId, isActive }) => ({
      id,
      name,
      description,
      roleId: roleId ?? null,
      active: isActive !== false,
      servers: servers.filter(s => letsIn(s, roleId)).map(s => s.id),
    })),
    (agents ?? []).map(({ isActive, ...record }) => ({
      ...record,
      active: isActive !== false,
    }))
  );
}

function personalData(
  mask: MaskingFact['services'][string],
  values: RealValues | undefined,
  service: string,
  decided: Decided
): PersonalData {
  const { open, onPurpose } = values
    ? realColumns(values, decided, service)
    : { open: [], onPurpose: [] };
  const { all, columns } = values
    ? readersAt(values, service)
    : { all: [], columns: 0 };
  const line = values ? lineOf(values, service) : joinLines([]);
  const newMasked = !!values && newKeysMasked(values, service);
  return {
    scanned: mask.scanned,
    columns: mask.masked,
    review: mask.review ?? 0,
    ...(mask.reviewCut && { reviewCut: true }),
    readable: columns,
    undecided: open.length,
    onPurpose,
    readers: all.length,
    masked:
      line.state === 'masked' ||
      (line.state === 'none' && (all.length > 0 || newMasked)),
    line,
  };
}

/** Somebody gets some of it as it is stored, and somebody wanted that. */
const isDecided = (
  { scanned, readable, undecided, readers, masked }: PersonalData,
  { newKeys }: Decided
): boolean =>
  scanned && !undecided && !masked && (readable > 0 || (!readers && !!newKeys));
