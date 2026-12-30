/**
 * What a client can do through this server: the tools the server offers and
 * the rows of the role together, by the same rule the server applies.
 *
 * No Angular, no HTTP: unit-tested in mcp-reach.spec.ts.
 */
import {
  ALL_VERBS,
  AccessRow,
  VERB,
  reaches,
  tableVerbs,
  verbsFor,
} from '../shared/access/access-rule';
import { RoleAccessRow } from './mcp-access';
import { verbsFor as toolsOf } from './mcp-catalog';
import {
  McpBackendService,
  McpConfig,
  dbVerbs,
  isCustomToolServed,
  isVerbServed,
  isWriteCapableCustomTool,
} from './mcp-effective';

/** Every verb on everything: how the server treats an administrator. */
export const ADMIN_ROWS: AccessRow[] = [
  { service: null, component: '*', verbMask: ALL_VERBS, requestorMask: 7 },
];

/** The method a tool that changes something needs. */
const CHANGE_VERBS: Record<string, number> = {
  create_records: VERB.POST,
  update_records: VERB.PATCH,
  delete_records: VERB.DELETE,
  create_file: VERB.POST,
  create_folder: VERB.POST,
  delete_file: VERB.DELETE,
};

export interface ApiReach {
  name: string;
  label: string;
  kind: 'db' | 'file';
  /** The role opens something of this API. */
  reached: boolean;
  /** Tables, or null while they are not known. */
  tables: string[] | null;
  reads: string[];
  changes: string[];
  /** Files: whether it reads or changes any. */
  readsFiles: boolean;
  changesFiles: boolean;
  runsProcedures: boolean;
  tools: string[];
}

export interface AgentReach {
  apis: ApiReach[];
  /** Tables it reads, over all APIs. */
  reads: number;
  tables: number;
  /** A table list is missing, so the numbers are not complete. */
  unknown: string[];
  /** Not listed either, but nobody has asked: that can cost money. */
  unasked: string[];
  canChange: boolean;
}

/** Role rows as the role page stores them, with the names the rule needs. */
export function toAccessRows(
  rows: RoleAccessRow[],
  names: ReadonlyMap<number, string>
): AccessRow[] {
  return rows.map(row => ({
    service: row.serviceId
      ? (names.get(row.serviceId) ?? `#${row.serviceId}`)
      : null,
    component: row.component,
    verbMask: row.verbMask,
    requestorMask: row.requestorMask ?? 3,
  }));
}

/** The methods the server passes on for this API at all. */
export function serverMask(cfg: McpConfig, api: McpBackendService): number {
  const served = (verb: string) => isVerbServed(cfg, api.name, verb);
  if (api.kind === 'file') {
    return (
      (served('list_files') || served('get_file') ? VERB.GET : 0) |
      (served('create_file') || served('create_folder')
        ? VERB.POST | VERB.PUT | VERB.PATCH
        : 0) |
      (served('delete_file') ? VERB.DELETE : 0)
    );
  }
  return (
    (toolsOf('db').some(t => !(t.verb in CHANGE_VERBS) && served(t.verb))
      ? VERB.GET
      : 0) |
    (served('create_records') ? VERB.POST : 0) |
    (served('update_records') ? VERB.PUT | VERB.PATCH : 0) |
    (served('delete_records') ? VERB.DELETE : 0)
  );
}

/** The rows of a role with what the server holds back taken out. */
export function rowsThroughServer(
  rows: AccessRow[],
  cfg: McpConfig,
  api: McpBackendService
): AccessRow[] {
  const mask = serverMask(cfg, api);
  return rows.map(row => ({ ...row, verbMask: row.verbMask & mask }));
}

function dbToolWorks(
  verb: string,
  rows: AccessRow[],
  api: string,
  tables: string[]
): boolean {
  // Without a table list, a name nobody uses stands for all of them.
  const names = tables.length ? tables : ['a'];
  const onTable = (mask: number) =>
    names.some(t => tableVerbs(rows, api, t) & mask);
  const reads = (path: string) => !!(verbsFor(rows, api, path) & VERB.GET);
  switch (verb) {
    case 'get_table_data':
    case 'aggregate_data':
      return onTable(VERB.GET);
    case 'create_records':
    case 'update_records':
    case 'delete_records':
      return onTable(CHANGE_VERBS[verb]);
    case 'get_tables':
      return reads('_schema');
    case 'get_table_schema':
    case 'get_table_fields':
    case 'get_table_relationships':
      return names.some(t => reads(`_schema/${t}`));
    case 'get_stored_procedures':
      return reads('_proc');
    case 'get_stored_functions':
      return reads('_func');
    case 'call_stored_procedure':
      return !!(verbsFor(rows, api, '_proc/a') & VERB.POST);
    case 'call_stored_function':
      return !!(verbsFor(rows, api, '_func/a') & VERB.POST);
    default:
      return reaches(rows, api);
  }
}

/** The tables that a tool answers for with these rights, and the others. */
export function tablesFor(
  tool: string,
  rows: AccessRow[],
  api: string,
  tables: string[]
): { tables: string[]; closed: string[] } {
  const [change] = Object.entries(CHANGE_VERBS)
    .filter(([verb]) => tool === verb || tool.endsWith(`_${verb}`))
    .map(([, mask]) => mask);
  const about = /get_table_(schema|fields|relationships)$/.test(tool);
  const open = tables.filter(table =>
    about
      ? verbsFor(rows, api, `_schema/${table}`) & VERB.GET
      : tableVerbs(rows, api, table) & (change ?? VERB.GET)
  );
  return { tables: open, closed: tables.filter(t => !open.includes(t)) };
}

function fileToolWorks(verb: string, rows: AccessRow[], api: string): boolean {
  const mask = CHANGE_VERBS[verb] ?? VERB.GET;
  const any = rows.reduce(
    (all, row) =>
      !row.service || row.service.toLowerCase() === api.toLowerCase()
        ? all | row.verbMask
        : all,
    0
  );
  return reaches(rows, api) && !!(any & mask);
}

/**
 * `tables` maps an API to its table names; an API that is missing there or is
 * null counts as not known.
 */
export function reachOf(
  cfg: McpConfig,
  exposed: McpBackendService[],
  rows: AccessRow[],
  tables: ReadonlyMap<string, string[] | null>,
  costly: readonly string[] = []
): AgentReach {
  const apis = exposed
    .filter(api => api.active)
    .map((api): ApiReach => {
      const names = api.kind === 'db' ? (tables.get(api.name) ?? null) : [];
      const reached = reaches(rows, api.name);
      const served = (verb: string) => isVerbServed(cfg, api.name, verb);
      const works = (verb: string) =>
        served(verb) &&
        (api.kind === 'db'
          ? dbToolWorks(verb, rows, api.name, names ?? [])
          : fileToolWorks(verb, rows, api.name));
      const tools = (api.kind === 'db' ? dbVerbs(cfg) : toolsOf('file'))
        .map(t => t.verb)
        .filter(verb => reached && works(verb));
      const readsRows =
        tools.includes('get_table_data') || tools.includes('aggregate_data');
      const changeMask = Object.entries(CHANGE_VERBS).reduce(
        (all, [verb, mask]) => (tools.includes(verb) ? all | mask : all),
        0
      );
      const isDb = api.kind === 'db';
      return {
        name: api.name,
        label: api.label || api.name,
        kind: isDb ? 'db' : 'file',
        reached,
        tables: names,
        reads:
          isDb && readsRows
            ? (names ?? []).filter(
                t => tableVerbs(rows, api.name, t) & VERB.GET
              )
            : [],
        changes: isDb
          ? (names ?? []).filter(
              t => tableVerbs(rows, api.name, t) & changeMask
            )
          : [],
        readsFiles: !isDb && tools.some(t => !(t in CHANGE_VERBS)),
        changesFiles: !isDb && !!changeMask,
        runsProcedures:
          tools.includes('call_stored_procedure') ||
          tools.includes('call_stored_function'),
        tools,
      };
    });

  const open = apis.filter(api => api.reached);
  const custom = (cfg.customTools ?? []).filter((t: any) =>
    isCustomToolServed(cfg, t)
  );
  return {
    apis,
    reads: open.reduce((n, api) => n + api.reads.length, 0),
    tables: apis.reduce((n, api) => n + (api.tables?.length ?? 0), 0),
    unknown: open
      .filter(api => !api.tables && !costly.includes(api.name))
      .map(api => api.label),
    unasked: open
      .filter(api => !api.tables && costly.includes(api.name))
      .map(api => api.label),
    canChange:
      custom.some(t => isWriteCapableCustomTool(t)) ||
      open.some(
        api =>
          api.changesFiles ||
          api.runsProcedures ||
          api.changes.length > 0 ||
          (api.tables === null && api.tools.some(t => t in CHANGE_VERBS))
      ),
  };
}

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/** "Claude can read 3 tables. It cannot change anything." */
export function reachSentence(client: string, reach: AgentReach): string {
  const open = reach.apis.filter(api => api.reached && api.tools.length);
  if (!reach.apis.length) {
    return `${client} can connect, but this server offers no API yet.`;
  }
  if (!open.length) {
    return `${client} can connect, but the role reaches none of these APIs.`;
  }
  const files = open.filter(api => api.readsFiles).map(api => api.label);
  const read = [
    ...(reach.reads ? [plural(reach.reads, 'table')] : []),
    ...(files.length ? [`the files in ${files.join(' and ')}`] : []),
  ].join(' and ');
  // An API whose tables could not be listed: no number is better than a wrong one.
  const first = reach.unknown.length
    ? `${client} can connect. The tables of ${reach.unknown.join(' and ')} could not be listed.`
    : reach.unasked.length
      ? `${client} can connect. The tables of ${reach.unasked.join(' and ')} are not listed yet: asking can cost money.`
      : read
        ? `${client} can read ${read}.`
        : `${client} can read no table.`;
  if (!reach.canChange) return `${first} It cannot change anything.`;
  const changed = open.reduce((n, api) => n + api.changes.length, 0);
  const more = [
    ...(changed ? [`change ${plural(changed, 'table')}`] : []),
    ...(open.some(api => api.changesFiles) ? ['change files'] : []),
    ...(open.some(api => api.runsProcedures) ? ['run procedures'] : []),
  ];
  return more.length
    ? `${first} It can also ${[more.slice(0, -1).join(', '), ...more.slice(-1)].filter(Boolean).join(' and ')}.`
    : `${first} It can also change data.`;
}

/** What an administrator who signs in gets, in the same words wherever it is
 *  said. They have their own rights, whatever role the server was made with. */
export function adminSentence(
  reach: AgentReach,
  {
    real = false,
    choice = false,
  }: {
    /** Personal data comes to them as it is stored. */
    real?: boolean;
    /** The server asks them for a role after they signed in. */
    choice?: boolean;
  } = {}
): string {
  return [
    reachSentence('An administrator who signs in', reach).replace(
      ' It can',
      ' They can'
    ),
    real && 'Personal data comes as it is stored.',
    choice && 'The server asks them first whether a role is enough.',
  ]
    .filter(Boolean)
    .join(' ');
}
