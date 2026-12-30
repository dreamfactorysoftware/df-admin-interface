import { VERB } from 'src/app/shared/access/access-rule';
import type { ColumnGets } from 'src/app/shared/access/caller-columns';
import { Way, wayOf } from 'src/app/shared/access/what-arrives';
import type { Limit } from 'src/app/shared/rules/rules.types';
import {
  CallerIs,
  DraftCaller,
  RoleLine,
  RowFilter,
  accessFrom,
  columnPlace,
  emptyAccess,
  placeOf,
} from './draft-model';

/** Who prepared a draft that a person looks at. */
export interface Prepared {
  id: string;
  /** Who was signed in. */
  name: string;
  /** What the AI client calls itself. */
  client: string;
  ai: boolean;
  /** "Prepared by Claude: ", which goes into the note of the change. */
  title: string;
  notes: readonly string[];
}

/** Why a draft that was kept cannot be made live. `changed`: what it is about
 *  is another one by now. `more`: it holds something that this page has no
 *  place for, so nobody could look at it before it is live. */
export type Closed =
  | { why: 'ended' | 'changed' | 'more' }
  | {
      why: 'used';
      by: string;
      at: string;
      change: string;
      /** What was said of it was kept. */
      noted?: boolean;
    }
  | { why: 'replaced'; by: string };

interface Line {
  service: string | null;
  component: string | null;
  can: string;
  /** Left out: as they are. */
  filters?: RowFilter[] | null;
  filterOp?: string | null;
  requestorMask?: number | null;
}
interface KeptRole {
  ref: string;
  id?: number | null;
  name?: string | null;
  description?: string | null;
  basedOn?: string | null;
  access?: Line[];
  remove?: string[];
}
interface KeptBody {
  name?: string;
  roles?: KeptRole[];
  keys?: Array<{
    ref: string;
    id?: number | null;
    name?: string | null;
    role?: string | null;
    contactId?: number | null;
  }>;
  limits?: Array<{ role: string; calls: number; per: string }>;
  data?: Array<{
    role: string;
    service: string;
    table: string;
    column: string;
    gets: ColumnGets;
    why?: string | null;
    until?: string | null;
    ai?: boolean;
  }>;
  for?: string[];
}

/** `system/rule_draft/{id}`; a server of before says no `state`. */
export interface KeptAnswer {
  id: string;
  state?: 'open' | 'used' | 'replaced';
  draft?: KeptBody;
  callers?: Array<{
    role: string;
    key: string | null;
    kind: CallerIs;
    name: string;
  }>;
  notes?: string[];
  madeBy?: { name: string | null; client: string | null; ai: boolean };
  used?: { by: string | null; at: string; changeId: string };
  /** What the server kept of it once it was live. */
  live?: { changeId: string; notes?: unknown[] } | null;
  replacedBy?: string;
}

export function closedOf({
  state,
  used,
  live,
  replacedBy,
}: KeptAnswer): Closed | null {
  if (state === 'used') {
    return {
      why: 'used',
      by: used?.by ?? '',
      at: used?.at ?? '',
      change: used?.changeId ?? live?.changeId ?? '',
      ...(live?.notes?.length && { noted: true }),
    };
  }
  return state === 'replaced'
    ? { why: 'replaced', by: replacedBy ?? '' }
    : null;
}

const PREFIX = /^Prepared by [^:]{1,80}: /;

export const preparedOf = ({
  id,
  draft,
  notes = [],
  madeBy,
}: KeptAnswer): Prepared => ({
  id,
  name: madeBy?.name ?? '',
  client: madeBy?.client ?? '',
  ai: madeBy?.ai ?? false,
  title: PREFIX.exec(draft?.name ?? '')?.[0] ?? '',
  notes,
});

/** What is known of the role that a draft changes. */
export interface RoleNow {
  rights: string;
  name: string;
  /** Whose role it is, where the draft or its name says which one. */
  callers: ReadonlyArray<{ id: string; name: string; kind?: string }>;
  lines: readonly RoleLine[];
  access: DraftCaller['access'];
  limit: Limit | null;
}

const MASKS: Record<string, number> = {
  r: VERB.GET,
  c: VERB.POST,
  u: VERB.PUT | VERB.PATCH,
  d: VERB.DELETE,
};
/** Over the API, as the server takes it where nothing is said. */
const API_CALLER = 1;
const plain = (component: string | null) =>
  (component ?? '').replace(/^\/+|\/+$/g, '').toLowerCase();

function lineOf(line: Line, now: readonly RoleLine[]): RoleLine {
  const same = now.find(
    one =>
      one.service === line.service &&
      plain(one.component) === plain(line.component)
  );
  return {
    service: line.service,
    component: line.component,
    verbMask: [...line.can].reduce((mask, one) => mask | (MASKS[one] ?? 0), 0),
    requestorMask: line.requestorMask ?? same?.requestorMask ?? API_CALLER,
    filters: line.filters ?? same?.filters ?? [],
    filterOp: line.filterOp ?? same?.filterOp ?? 'AND',
  };
}

const wayFor = (gets: ColumnGets): Way =>
  gets === 'held' ? 'nothing' : wayOf({ gets });

/** The roles that a draft changes; what they are now has to be read first. */
export const rolesIn = ({ draft }: KeptAnswer): number[] =>
  (draft?.roles ?? []).flatMap(({ id }) => id ?? []);

/** The callers of a kept draft as this page keeps them. All of it, or the
 *  reason why it cannot be looked at here. */
export function callersIn(
  { draft, callers: told = [] }: KeptAnswer,
  nowOf: (role: number) => RoleNow | null,
  apiOf: (name: string) => 'tables' | 'whole' | null,
  tablesOf: (api: string) => readonly string[]
): Array<Partial<DraftCaller>> | Closed {
  const { roles = [], keys = [], limits = [], data = [] } = draft ?? {};
  const more: Closed = { why: 'more' };
  const changed: Closed = { why: 'changed' };
  const refs = new Set(roles.map(({ ref }) => ref));
  if (
    !roles.length ||
    keys.some(({ role, contactId }) => !role || !refs.has(role) || contactId) ||
    data.some(({ until }) => until)
  ) {
    return more;
  }
  const out: Array<Partial<DraftCaller>> = [];
  for (const role of roles) {
    const own = keys.filter(one => one.role === role.ref);
    const said = told.find(one => one.role === role.ref);
    const columns = data.filter(one => one.role === role.ref);
    const isNew = role.id === null || role.id === undefined;
    // One key for each new role, and none for a role that is there.
    if (own.length !== (isNew ? 1 : 0)) return more;
    const now = isNew ? null : nowOf(role.id as number);
    if (!isNew && (!now || (role.basedOn && role.basedOn !== now.rights))) {
      return changed;
    }
    const lines = role.access ?? [];
    if (lines.some(({ service }) => !service)) return more;
    const touched = [
      ...new Set([
        ...lines.map(({ service }) => service as string),
        ...(role.remove ?? []),
      ]),
    ];
    if (touched.some(name => !apiOf(name))) return changed;
    const read = lines.map(line => lineOf(line, now?.lines ?? []));
    const access = { ...now?.access };
    for (const api of touched) {
      const here = read.filter(({ service }) => service === api);
      const named = here.flatMap(
        ({ component }) =>
          /^\/?_table\/([^/*]+)/.exec(component ?? '')?.[1] ?? []
      );
      access[api] = here.length
        ? accessFrom(here, api, apiOf(api) ?? 'tables', [
            ...new Set([...tablesOf(api), ...named]),
          ])
        : emptyAccess();
    }
    const [limit, ...also] = limits
      .filter(one => one.role === role.ref)
      .map(({ calls, per }): Limit => ({ rate: calls, period: per as never }));
    const [key] = own;
    const caller =
      now?.callers.find(({ id }) => draft?.for?.includes(id)) ??
      now?.callers.find(({ name }) => name === said?.name) ??
      null;
    const name =
      caller?.name ?? key?.name ?? said?.name ?? now?.name ?? role.name ?? '';
    const kind: CallerIs =
      said?.kind ?? (caller?.kind === 'agent' ? 'agent' : 'key');
    // For AI sessions as well: only an agent has a place for that here.
    if (kind === 'key' && columns.some(({ ai }) => ai)) return more;
    out.push({
      name,
      kind,
      existing:
        now && !isNew
          ? {
              role: role.id as number,
              caller: caller?.id ?? null,
              rights: now.rights,
            }
          : null,
      moves: key?.id ?? null,
      roleName: isNew && role.name && role.name !== name ? role.name : null,
      about: role.description ?? null,
      access,
      before: now?.access ?? {},
      touched,
      limit: limit ?? now?.limit ?? null,
      hadLimit: now?.limit ?? null,
      also,
      columns: Object.fromEntries(
        columns.map(({ service, table, column, gets }) => [
          columnPlace(service, table, column),
          wayFor(gets),
        ])
      ),
      real: Object.fromEntries(
        columns.flatMap(({ service, table, why }) =>
          why ? [[placeOf(service, table), why]] : []
        )
      ),
    });
  }
  return out;
}
