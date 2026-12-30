import { TranslatableText } from 'src/app/shared/utilities/access-usage';

interface ReachKey {
  appId: number;
  name: string;
  roleId: number | null;
  works: boolean;
}

export interface ReachAccess {
  service: string | null;
  label: string | null;
  component: string | null;
  /** Null where the row is not about one table. */
  table: string | null;
  verbs: string[];
  filtered: boolean;
}

/** What the server says somebody can do, and with which key. */
export interface PersonReach {
  id: number;
  isActive: boolean;
  /** An administrator without a role. */
  fullAccess: boolean;
  lastSignIn: string | null;
  keys: ReachKey[];
  roles: Array<{ roleId: number; access: ReachAccess[] }>;
}

export interface ReachLine {
  id: number;
  roleId: number | null;
  /** It is let in, and there is something it may use. */
  works: boolean;
  says: TranslatableText[];
}

type Level = 'read' | 'change' | 'delete' | 'write';
const LEVELS: Level[] = ['read', 'change', 'delete', 'write'];
/** More tables than this are counted. */
const NAMED = 3;

function levelOf(verbs: Set<string>): Level | null {
  if (!verbs.size) return null;
  if (!verbs.has('GET')) return 'write';
  if (verbs.has('DELETE')) return 'delete';
  return verbs.size > 1 ? 'change' : 'read';
}

function ofApi(rows: ReachAccess[], key: string): TranslatableText[] {
  const api = rows[0].label || rows[0].service || '';
  const verbsOf = (some: ReachAccess[]) =>
    levelOf(new Set(some.flatMap(({ verbs }) => verbs)));
  const says = (
    level: Level,
    what: string,
    params: TranslatableText['params']
  ) => ({
    key: `reach.${level}.${what}`,
    params: { ...params, api, key },
  });
  const path = ({ component }: ReachAccess) => component ?? '';
  const lines: TranslatableText[] = [];
  const everything = verbsOf(rows.filter(row => path(row) === '*'));
  const tables = verbsOf(rows.filter(row => /^_table\/?\*?$/.test(path(row))));
  if (everything) lines.push(says(everything, 'api', {}));
  else if (tables) lines.push(says(tables, 'tables', {}));

  const named = new Map<string, ReachAccess[]>();
  for (const row of rows) {
    if (!row.table) continue;
    named.set(row.table, [...(named.get(row.table) ?? []), row]);
  }
  for (const level of LEVELS) {
    const names = [...named]
      .filter(([, some]) => verbsOf(some) === level)
      .map(([name]) => name);
    if (!names.length) continue;
    lines.push(
      names.length > NAMED
        ? says(level, 'some', { count: names.length })
        : says(level, 'named', { tables: names.join(', ') })
    );
  }
  if (!lines.length && verbsOf(rows)) {
    lines.push({ key: 'reach.parts', params: { api, key } });
  }
  if (rows.some(({ filtered }) => filtered)) {
    lines.push({ key: 'reach.filtered' });
  }
  return lines;
}

/** One line for each key: "Can read members with the key Claims dashboard." */
export function reachLines({ keys, roles }: PersonReach): ReachLine[] {
  return keys.map(({ appId, name, roleId, works }) => {
    const access = roles.find(role => role.roleId === roleId)?.access ?? [];
    const apis = new Map<string, ReachAccess[]>();
    for (const row of access) {
      const api = row.service ?? '';
      apis.set(api, [...(apis.get(api) ?? []), row]);
    }
    const says = works
      ? [...apis].flatMap(([api, rows]) =>
          api
            ? ofApi(rows, name)
            : [{ key: 'reach.everyApi', params: { key: name } }]
        )
      : [{ key: 'reach.off', params: { key: name } }];
    return {
      id: appId,
      roleId,
      works: works && says.length > 0,
      says: says.length
        ? says
        : [{ key: 'reach.empty', params: { key: name } }],
    };
  });
}
