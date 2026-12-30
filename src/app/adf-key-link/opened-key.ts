import { AccessRow, VERB, Verb } from '../shared/access/access-rule';
import { describeService } from '../shared/access/access-words';
import { tablesIn } from '../shared/components/df-scope-map/api-lookup.service';
import {
  ApiWords,
  RoleAccess,
} from '../shared/components/df-scope-map/df-access-words.component';

/** What the server says once, to whoever opens the link first. */
export interface OpenedKey {
  name: string;
  api_key: string;
  active: boolean;
  can: Array<{
    /** Null stands for every API. */
    service: string | null;
    label: string | null;
    type: string | null;
    components: string[];
    verbs: string[];
  }>;
  made_by: string | null;
  expires_at: string;
  /** What the maker of the link chose to show besides. At most three tables. */
  tables?: OpenedTable[];
  more_tables?: number;
  limits?: Array<{ calls: number; per: string }>;
  openapi?: Record<string, unknown> | null;
}

export interface OpenedTable {
  service: string;
  /** Null for an API without tables. */
  table: string | null;
  /** Of the letters r, c, u, d. */
  can: string;
  address: string;
  /** Read with this key a moment ago; null: see `rows_why`. */
  rows: Array<Record<string, unknown>> | null;
  rows_why: string | null;
  /** Where reading rows would cost money. */
  columns?: string[] | null;
  /** Not as stored; `nothing`: those of them that somebody chose to give
   *  nothing of. */
  covered?: string[];
  nothing?: string[];
  /** Nobody has decided about them; `held`: those of them that are held back
   *  until then. */
  waiting?: string[];
  held?: string[];
}

export type NamedTable = OpenedTable & { table: string };
export const namedTables = ({ tables }: OpenedKey): NamedTable[] =>
  (tables ?? []).filter((one): one is NamedTable => !!one.table);

/** Stands for the tables that the link does not name. */
const OTHERS = '\u0000';
/** They name every table they speak of, so nothing has to be counted. */
const NAMED = /\.(?!mixed)\w+(One|Two)$/;
const WHOLE = /\.(everything|reads|readsAndChanges|\w+All|tools|none)$/;

/** What the key can do, in the shape the text for a developer is written
 *  from. How many tables there are besides is not known here. */
export function accessOf({ can }: Pick<OpenedKey, 'can'>): RoleAccess {
  const rows = can.flatMap(({ service, components, verbs }): AccessRow[] =>
    components.map(component => ({
      service,
      component,
      verbMask: verbs.reduce(
        (mask, verb) => mask | (VERB[verb.toUpperCase() as Verb] ?? 0),
        0
      ),
      requestorMask: 1,
    }))
  );
  const names = [...new Set(can.map(({ service }) => service))];
  const apis = names.map((name): ApiWords => {
    const { label = '', type = '' } =
      can.find(({ service }) => service === name) ?? {};
    const tables = tablesIn(
      rows
        .filter(({ service }) => service === name)
        .map(({ component }) => component ?? '')
    );
    const words = describeService(
      type ?? '',
      rows,
      name ?? OTHERS,
      tables.length ? [...tables, OTHERS] : []
    );
    const holds = NAMED.test(words.key) || WHOLE.test(words.key);
    return {
      name,
      label: label || name || '',
      tables,
      words: holds ? words : { key: 'access.words.parts' },
    };
  });
  return {
    rows,
    apis: apis.sort((a, b) => +(a.name === null) - +(b.name === null)),
  };
}
