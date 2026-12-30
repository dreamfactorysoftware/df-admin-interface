import {
  McpRecord,
  ReaderSources,
  RoleAccess,
  connectionsOf,
} from 'src/app/adf-data-explorer/table-readers';
import {
  AccessRow,
  VERB,
  canCall,
  tableVerbs,
} from 'src/app/shared/access/access-rule';
import { SemanticEntry } from './semantic-catalog';

/** What those with the same rights are sent of the approved entries. */
export interface CatalogReach {
  keys: string[];
  people: string[];
  /** The roles these connections go by. */
  roleIds: number[];
  count: number;
  /** Entries that hang on a relation, whose tables are not known here. */
  unsure: number;
  /** The role may not read what the catalog is sent with. */
  noSpec: boolean;
  /** Not even with that right: it reads none of the tables they are about. */
  blind: boolean;
}

/** The tables an entry names. */
function tablesOf({ kind, definition: d }: SemanticEntry): string[] {
  const named: unknown[] =
    kind === 'term'
      ? [d?.maps_to?.table]
      : kind === 'note'
        ? (d?.applies_to ?? []).map((to: { table?: string }) => to.table)
        : [d?.table];
  return named.filter((t): t is string => typeof t === 'string' && !!t);
}

const reads = (rows: AccessRow[], service: string, table: string) =>
  (tableVerbs(rows, service, table) & VERB.GET) !== 0;

/** Any table, and none of those a rule names is left out. */
function readsEvery(rows: AccessRow[], service: string): boolean {
  const named = rows
    .map(row => /^\/?_table\/([^/*]+)/.exec(row.component ?? '')?.[1])
    .filter((table): table is string => !!table);
  return ['\u0000', ...named].every(table => reads(rows, service, table));
}

function reachOfRole(
  entries: SemanticEntry[],
  service: string,
  { rows }: RoleAccess
): Pick<CatalogReach, 'count' | 'unsure' | 'noSpec' | 'blind'> {
  const every = readsEvery(rows, service);
  const sent = entries.filter(entry => {
    const tables = tablesOf(entry);
    return tables.length
      ? tables.every(table => reads(rows, service, table))
      : every || !!entry.definition?.service_wide;
  });
  const blind = !sent.length;
  if (!canCall(rows, service, 'GET', '_spec')) {
    return { count: 0, unsure: 0, noSpec: true, blind };
  }
  const unsure = every ? [] : sent.filter(e => !!e.definition?.related);
  return { count: sent.length, unsure: unsure.length, noSpec: false, blind };
}

/**
 * What a server sends of the approved entries, by who connects; those who get
 * the same stand together. Null when keys, people or roles could not be read.
 * Admins get all of them and are not listed.
 */
export function catalogReach(
  sources: ReaderSources,
  server: McpRecord,
  service: string,
  entries: SemanticEntry[]
): CatalogReach[] | null {
  if (!sources.roles || !sources.people) return null;
  if (server.takesKeys && !sources.keys) return null;
  const roles = new Map(
    sources.roles.filter(role => role.active).map(role => [role.id, role])
  );
  const groups = new Map<string, CatalogReach>();
  for (const { by, name, roleIds } of connectionsOf(sources, server)) {
    const [best] = roleIds
      .map(id => roles.get(id))
      .filter((role): role is RoleAccess => !!role)
      .map(role => ({ role, ...reachOfRole(entries, service, role) }))
      .sort((a, b) => b.count - a.count);
    if (!best) continue;
    const id = `${best.noSpec} ${best.blind} ${best.count} ${best.unsure}`;
    const group = groups.get(id) ?? {
      count: best.count,
      unsure: best.unsure,
      noSpec: best.noSpec,
      blind: best.blind,
      keys: [],
      people: [],
      roleIds: [],
    };
    if (!group.roleIds.includes(best.role.id)) group.roleIds.push(best.role.id);
    group[by === 'key' ? 'keys' : 'people'].push(name);
    groups.set(id, group);
  }
  return [...groups.values()].sort((a, b) => b.count - a.count);
}
