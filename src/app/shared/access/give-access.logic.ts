import { ALL_VERBS } from './access-rule';

export type AccessLevel = 'none' | 'read' | 'change' | 'delete';

/** What a level lets a key do: GET 1, POST 2, PUT 4, PATCH 8, DELETE 16. */
export const LEVEL_MASK: Record<AccessLevel, number> = {
  none: 0,
  read: 1,
  change: 15,
  delete: ALL_VERBS,
};

/** The parts of a database API besides its tables. */
export const PARTS = ['schema', 'proc', 'func'] as const;
export type Part = (typeof PARTS)[number];

/** Whoever calls a procedure runs it, so there is no "only reading" one. */
export const PART_LEVELS: Record<Part, AccessLevel[]> = {
  schema: ['none', 'read', 'change', 'delete'],
  proc: ['none', 'change'],
  func: ['none', 'change'],
};

/** The words for what a level of a part means. */
export function partLevelKey(part: Part, level: AccessLevel): string {
  return `giveAccess.levels.${
    part !== 'schema' && level !== 'none' ? 'run' : level
  }`;
}

export interface AccessChoice {
  serviceId: number;
  /** False for an API without tables: it is given as a whole. */
  hasTables: boolean;
  level: AccessLevel;
  tables: string[];
  /** Those of `tables` that are only read, whatever the level is. */
  readOnly?: string[];
  /** Every table, also the ones that are added later. */
  everyTable: boolean;
  parts: Record<Part, AccessLevel>;
  agent: boolean;
  /** The MCP server an agent comes in through, when there is one. */
  mcpServerId?: number | null;
}

export interface GrantRow {
  service_id: number;
  component: string;
  verb_mask: number;
  requestor_mask: number;
  filters: never[];
  filter_op: 'AND';
}

/** The access rows of the new role. */
export function grantRows(choice: AccessChoice): GrantRow[] {
  const row = (
    component: string,
    verb_mask: number,
    service_id = choice.serviceId
  ): GrantRow => ({
    service_id,
    component,
    verb_mask,
    // Over the API and from scripts that run for the caller.
    requestor_mask: 3,
    filters: [],
    filter_op: 'AND',
  });
  const mask = LEVEL_MASK[choice.level];
  const readOnly = new Set(choice.readOnly);
  const maskOf = (table: string) =>
    readOnly.has(table) ? LEVEL_MASK.read : mask;
  const server = choice.mcpServerId
    ? [row('*', LEVEL_MASK.read, choice.mcpServerId)]
    : [];
  if (!choice.hasTables) return [row('*', mask), ...server];

  const everything =
    choice.everyTable &&
    !readOnly.size &&
    PARTS.every(
      p =>
        choice.parts[p] === choice.level ||
        // There is nothing to delete in a procedure.
        (p !== 'schema' &&
          choice.parts[p] === 'change' &&
          choice.level === 'delete')
    );
  if (everything) return [row('*', mask), ...server];

  const rows: GrantRow[] = [];
  if (choice.everyTable) {
    // Tables that come later get what all of them have in common.
    rows.push(row('_table/*', readOnly.size ? LEVEL_MASK.read : mask));
    if (readOnly.size) {
      for (const table of choice.tables.filter(t => !readOnly.has(t)))
        rows.push(row(`_table/${table}/*`, mask));
    }
  } else if (choice.tables.length) {
    // The list names only the tables that the role may use.
    rows.push(row('_table/', LEVEL_MASK.read));
    for (const table of choice.tables)
      rows.push(row(`_table/${table}/*`, maskOf(table)));
  }
  for (const part of PARTS) {
    if (choice.parts[part] !== 'none') {
      rows.push(row(`_${part}/*`, LEVEL_MASK[choice.parts[part]]));
    }
  }
  // An agent looks at the columns before it asks for rows.
  if (choice.agent && choice.parts.schema === 'none') {
    if (choice.everyTable) rows.push(row('_schema/*', LEVEL_MASK.read));
    else {
      for (const table of choice.tables) {
        rows.push(row(`_schema/${table}/*`, LEVEL_MASK.read));
      }
    }
  }
  // The data model and the business terms come from here. The server puts only
  // tables in it that the role may read.
  if (choice.agent && rows.length) rows.push(row('_spec', LEVEL_MASK.read));
  return [...rows, ...server];
}

/** Names are compared the way the database does: without regard to case. */
export function nameTaken(name: string, taken: ReadonlySet<string>): boolean {
  return taken.has(name.trim().toLowerCase());
}

/** The name itself, or the first free one after it: "Portal 2". */
export function freeName(name: string, taken: ReadonlySet<string>): string {
  const wanted = name.trim();
  if (!nameTaken(wanted, taken)) return wanted;
  const [, stem, count] = /^(.*?)(?: (\d+))?$/.exec(wanted) ?? [];
  for (let n = Number(count ?? 1) + 1; ; n++) {
    const next = `${stem} ${n}`;
    if (!nameTaken(next, taken)) return next;
  }
}

/** A GET that the new key can make, below /api/v2; null when it reads
 *  nothing. `table` is a good one to show, when the choice has any. */
export function exampleCall(
  choice: AccessChoice,
  service: string,
  table?: string
): string | null {
  const name = encodeURIComponent(service);
  if (!choice.hasTables) return name;
  if (table) return `${name}/_table/${encodeURIComponent(table)}?limit=5`;
  if (choice.everyTable) return `${name}/_table`;
  const part = PARTS.find(p => choice.parts[p] !== 'none');
  return part ? `${name}/_${part}` : null;
}

export function curlFor(url: string, header: string, key: string): string {
  return `curl "${url.replace(/\$/g, '%24')}" \\\n  -H "${header}: ${key}"`;
}
