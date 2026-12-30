import {
  ReaderSources,
  connectionsOf,
} from 'src/app/adf-data-explorer/table-readers';
import {
  AccessPatch,
  AccessSettings,
  MaskedColumn,
  MaskingOverview,
} from 'src/app/adf-data-masking/data-masking.types';
import { AccessRow, VERB, tableVerbs } from './access-rule';
import {
  Previous,
  ReadTable,
  RealValues,
  Values,
  ValuesCaller,
  ValuesChange,
} from './real-values';

/**
 * The same answer for a server that does not list its callers: read from its
 * mode and its access settings. The only place that knows these rules; it goes
 * once every supported server lists them.
 */
export interface OlderFacts {
  overview: MaskingOverview;
  access: AccessSettings;
  sources: Omit<ReaderSources, 'values'>;
  columns: MaskedColumn[];
}

type Rule = Pick<ValuesCaller, 'values' | 'exceptRestricted'>;
const MASKED: Rule = { values: 'masked', exceptRestricted: false };
const REAL: Rule = { values: 'real', exceptRestricted: false };

const strictest = ({ tier, class: is }: MaskedColumn) =>
  !tier || tier === 'restricted' || !is;

export function olderValues({
  overview,
  access,
  sources,
  columns,
}: OlderFacts): RealValues {
  const on = overview.mode === 'on';
  const single = !!overview.features?.includes('role_enforce');
  const roles = new Map((sources.roles ?? []).map(role => [role.id, role]));
  const tables = new Map<string, MaskedColumn[]>();
  for (const column of columns) {
    if (column.verdict === 'clear') continue;
    const id = `${column.service}\u0000${column.table}`;
    tables.set(id, [...(tables.get(id) ?? []), column]);
  }

  const ofRole = (roleId: number, ai = false): Rule => {
    const role = access.roles.find(r => r.roleId === roleId);
    if (role?.enforce) return MASKED;
    if (!on) return REAL;
    if ((ai && access.ai === 'masked') || !role?.enabled) return MASKED;
    return { values: 'real', exceptRestricted: role.scope !== 'all' };
  };
  const reads = (
    { values, exceptRestricted }: Rule,
    may: (service: string, table: string) => boolean
  ): ReadTable[] =>
    [...tables.values()]
      .filter(([{ service, table }]) => may(service, table))
      .map(list => ({
        service: list[0].service,
        table: list[0].table,
        columns: list.map(c => {
          const real = values === 'real' && !(exceptRestricted && strictest(c));
          return {
            name: c.column,
            class: c.class,
            gets: real ? ('real' as const) : ('masked' as const),
            format: real ? null : (c.format ?? 'redact'),
            example: real ? null : c.example,
            ...(c.verdict === 'review' && { waits: true }),
          };
        }),
      }));
  const readsOf = (rows: AccessRow[]) => (service: string, table: string) =>
    !!(tableVerbs(rows, service, table) & VERB.GET);

  const entry = (
    kind: ValuesCaller['kind'],
    id: string,
    name: string,
    roleId: number | null,
    ai: boolean,
    more: Partial<ValuesCaller> = {},
    offered?: string[]
  ): ValuesCaller => {
    const role = roleId === null ? undefined : roles.get(roleId);
    const active = more.active !== false && (roleId === null || !!role?.active);
    const rule = roleId === null ? REAL : ofRole(roleId, ai);
    const may = readsOf(role?.rows ?? []);
    const set = access.roles.find(r => r.roleId === roleId);
    return {
      kind,
      id,
      name,
      roleId,
      role: role?.name ?? null,
      via: null,
      own: !!(set?.enabled || set?.enforce),
      people: [],
      createdBy: null,
      peopleReal: null,
      lastReadAt: null,
      sharedWith: [],
      ...rule,
      reads: active
        ? reads(
            rule,
            (service, table) =>
              (!offered || offered.includes(service)) && may(service, table)
          )
        : [],
      ...more,
      active,
      fixed: kind !== 'key' || !single,
    };
  };

  const keys = (sources.keys ?? [])
    .filter(key => key.roleId !== null)
    .map(key =>
      entry('key', `${key.id}`, key.name, key.roleId, false, {
        active: key.active,
        lastReadAt: null,
      })
    );
  const agents = (sources.agents ?? [])
    .filter(agent => agent.roleId !== null)
    .map(agent =>
      entry('agent', `agent:${agent.id}`, agent.name, agent.roleId, true, {
        active: agent.active,
      })
    );
  const servers = (sources.servers ?? []).flatMap(server => {
    const label = server.label || server.name;
    const offered = server.exposes ?? [];
    const seen = new Set<number>();
    return connectionsOf(sources, server).flatMap(
      ({ by, id, name, roleIds }) =>
        by === 'key'
          ? roleIds.map(roleId =>
              entry(
                'agent',
                `mcp:${server.id}:key:${id}`,
                `${label}, key ${name}`,
                roleId,
                true,
                { via: 'mcp_key' },
                offered
              )
            )
          : roleIds
              .filter(roleId => !seen.has(roleId) && seen.add(roleId))
              .map(roleId =>
                entry(
                  'agent',
                  `mcp:${server.id}:role:${roleId}`,
                  `${label}, signed in as ${roles.get(roleId)?.name ?? roleId}`,
                  roleId,
                  true,
                  { via: 'mcp_person' },
                  offered
                )
              )
    );
  });
  const people = (sources.people ?? [])
    .filter(person => person.active)
    .flatMap(person =>
      [...new Set(person.roleIds)].map(roleId =>
        entry('person', `${person.id}:${roleId}`, person.name, roleId, false, {
          people: [person.name],
        })
      )
    );

  const admins = (sources.admins ?? []).filter(
    ({ active, roleIds }) => active && !roleIds.length
  );
  const granted = access.admins.grants
    .filter(g => !g.expiresAt || Date.parse(g.expiresAt) > Date.now())
    .map(({ name, expiresAt }) => ({ name, until: expiresAt }));
  const ofAdmins = (ai: boolean) => {
    const { mode } = access.admins;
    const real =
      !on || (!(ai && access.ai === 'masked') && mode !== 'none' && mode);
    const some = real === 'selected' && granted.length ? granted : null;
    const rule = real === true || real === 'all' ? REAL : MASKED;
    return {
      ...rule,
      peopleReal: some,
      own: on && mode !== 'none',
      people: admins.map(({ name }) => name),
      reads: reads(rule, () => true),
      active: true,
    };
  };

  const callers = [
    ...keys,
    ...agents,
    ...servers,
    entry(
      'agent_as_admin',
      'admins',
      'AI signed in as an administrator',
      null,
      true,
      ofAdmins(true)
    ),
    entry('admins', 'admins', 'Administrators', null, false, ofAdmins(false)),
    ...people,
  ];
  return {
    present: true,
    newKeys: on ? 'masked' : 'real',
    scripts: on ? 'masked' : 'real',
    callers: callers.map(c => ({
      ...c,
      sharedWith:
        c.roleId === null
          ? []
          : callers
              .filter(o => o !== c && o.roleId === c.roleId)
              .map(({ name }) => name),
    })),
    version: access.version ?? '',
    setRoles: access.roles
      .filter(role => role.enabled || role.enforce)
      .map(({ roleId }) => roleId),
    byCaller: false,
    toolsSay: !!overview.features?.includes('mcp_masked_fields'),
    canSet: single,
    canGrant: !!overview.you?.canGrant,
  };
}

const wanted = (values: Values, on: boolean) =>
  values === 'masked'
    ? { enabled: false, enforce: true }
    : on
      ? { enabled: true, enforce: false }
      : { enabled: false, enforce: false };

/** The same change in the settings of such a server, and what undoes it. */
export function olderPatch(
  changes: ValuesChange[],
  { overview, access }: Pick<OlderFacts, 'overview' | 'access'>,
  callers: ValuesCaller[]
): { patch: AccessPatch; previous: Previous } {
  const on = overview.mode === 'on';
  const roles = new Map<number, Values>();
  for (const { kind, id, values } of changes) {
    const roleId = callers.find(c => c.kind === kind && c.id === id)?.roleId;
    if (kind === 'key' && roleId && values) roles.set(roleId, values);
  }
  const before = (roleId: number) => {
    const role = access.roles.find(r => r.roleId === roleId);
    return {
      roleId,
      enabled: !!role?.enabled,
      scope: role?.scope ?? ('except_restricted' as const),
      enforce: !!role?.enforce,
    };
  };
  return {
    patch: {
      roles: [...roles].map(([roleId, values]) => ({
        roleId,
        scope: values === 'real' ? 'all' : before(roleId).scope,
        ...wanted(values, on),
      })),
    },
    previous: { access: { roles: [...roles.keys()].map(before) } },
  };
}
