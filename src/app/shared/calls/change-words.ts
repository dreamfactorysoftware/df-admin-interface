import { wayOf } from '../access/what-arrives';
import { ALL_VERBS, VERB } from '../access/access-rule';
import { parseDfDate } from '../utilities/access-usage';
import { RECORDS } from '../news/records';
import type { RecordType } from '../news/news.types';
import type { FieldChange, LoggedChange } from './calls.types';
import { inText } from './when';

/** What the kinds of records are called and where they open. */
export const KINDS: Record<
  string,
  { one: string; many: string; path?: string }
> = {
  ...RECORDS,
  charged_rows: { one: 'paid rows', many: 'paid rows' },
  contact: { one: 'person', many: 'people' },
  decision: { one: 'decision', many: 'decisions' },
  meaning: { one: 'meaning', many: 'meanings' },
};

/** The fields whose names say too little, or something else, to a person. */
const FIELDS: Record<string, string> = {
  is_active: 'Active',
  role_id: 'Role',
  api_key: 'Key',
  service_id: 'API',
  rate: 'Calls allowed',
  mutable: 'Can be changed',
  is_sys_admin: 'Admin',
  class: 'Kind of data',
  verdict: 'Covered',
  ai: 'AI',
  sign_in_role_choice: 'Administrators choose a role',
  event_pattern: 'When',
  rate_limit_seconds: 'Seconds between two',
  show_rows: 'Rows that cost money are shown',
  // The parts of a meaning, see df-semantic.
  'definition.meaning': 'Means',
  'definition.text': 'Text',
};

/** Fields worth a line when something is made or goes; the rest is noise. */
const MATTER = [
  'access',
  'role_id',
  'rate',
  'period',
  'email',
  'mode',
  'path',
  'definition.meaning',
  'definition.text',
];

interface Access {
  service?: string | null;
  serviceId?: number | null;
  component?: string | null;
  verbMask?: number;
  requestorMask?: number;
  filters?: unknown[] | null;
}

export const andList = (words: string[]): string =>
  words.length < 2
    ? (words[0] ?? '')
    : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;

/** "read", "read and write", "read, write and delete in": the words of the
 *  title of Give access, with a place after them. */
export function rights(mask: number): string {
  const change = VERB.PUT | VERB.PATCH;
  const writes = mask & VERB.POST && (mask & change) === change;
  return andList(
    [
      mask & VERB.GET && 'read',
      writes && 'write',
      !writes && mask & VERB.POST && 'add to',
      !writes && mask & change && 'change',
      mask & VERB.DELETE && 'delete in',
    ].filter((word): word is string => !!word)
  );
}

interface Place {
  api: string;
  /** A named table, or one of the other parts of an API. */
  kind: 'table' | 'structure' | 'other';
  /** Without the API: "members", "every table", "the list of table names". */
  what: string;
}

const PARTS: Record<string, { one: string; all: string; list: string }> = {
  table: { one: '', all: 'every table', list: 'the list of table names' },
  spec: {
    one: '',
    all: 'the API description',
    list: 'the API description',
  },
  schema: {
    one: '',
    all: 'the structure of every table',
    list: 'the list of table structures',
  },
  proc: {
    one: 'the procedure ',
    all: 'every procedure',
    list: 'the list of procedures',
  },
  func: {
    one: 'the function ',
    all: 'every function',
    list: 'the list of functions',
  },
};

function place({ service, serviceId, component }: Access): Place {
  const api = service || (serviceId ? `API #${serviceId}` : 'every API');
  const path = (component ?? '').replace(/^\/+/, '');
  const [, part, name] =
    /^_(table|spec|schema|proc|func)(?:\/(.*))?$/.exec(path) ?? [];
  if (!part) {
    const bare = path.replace(/\/?\*?$/, '');
    return {
      api,
      kind: 'other',
      // Without the star it is the list of what the API has, nothing else.
      what:
        bare ||
        (path.includes('*') ? 'everything' : 'the list of its resources'),
    };
  }
  const { one, all, list } = PARTS[part];
  if (!name) return { api, kind: 'other', what: list };
  if (/^\*(\/\*)*$/.test(name)) {
    return { api, kind: part === 'table' ? 'table' : 'other', what: all };
  }
  return {
    api,
    kind:
      part === 'table' ? 'table' : part === 'schema' ? 'structure' : 'other',
    what: one + name.replace(/\/?\*?$/, ''),
  };
}

/** "claims and members in claims_data", "every table in lending" */
function placesIn(api: string, places: Place[]): string {
  const of = (kind: Place['kind']) =>
    places.filter(place => place.kind === kind).map(({ what }) => what);
  const structure = of('structure');
  return `${andList([
    ...of('table'),
    ...(structure.length ? [`the structure of ${andList(structure)}`] : []),
    ...of('other'),
  ])} in ${api}`;
}

const CALLERS: Array<[number, string]> = [
  [1, 'apps'],
  [2, 'scripts'],
  [4, 'agents'],
];
const callersOf = (mask: number) =>
  CALLERS.filter(([bit]) => mask & bit)
    .map(([, name]) => name)
    .join(' and ') || 'nobody';

interface Moved {
  place: Place;
  mask: number;
}

/** A sentence for all places of an API with the same rights; what comes with
 *  the tables follows in one of its own, which can begin in another way. */
function sentences(start: string, moved: Moved[], then = start): string[] {
  const groups = new Map<string, Moved[]>();
  for (const one of moved) {
    const id = [
      one.place.api,
      one.mask,
      one.place.kind === 'table' ? 'table' : 'part',
    ].join('|');
    groups.set(id, [...(groups.get(id) ?? []), one]);
  }
  return [...groups.values()]
    .sort(
      ([a], [b]) =>
        Number(a.place.kind !== 'table') - Number(b.place.kind !== 'table')
    )
    .map((group, i) =>
      `${i ? then : start} ${rights(group[0].mask)} ${placesIn(
        group[0].place.api,
        group.map(({ place }) => place)
      )}`.replace('delete in everything', 'delete everything')
    );
}

/** What a role can do now and could not before, or the other way round,
 *  however many rows of the role describe it. */
function accessWords(
  changes: FieldChange[],
  action: LoggedChange['action']
): string[] {
  const places = new Map<
    string,
    { place: Place; old: Access[]; new: Access[] }
  >();
  for (const change of changes) {
    for (const side of ['old', 'new'] as const) {
      const row = change[side] as Access | null | undefined;
      if (!row) continue;
      const at = place(row);
      const id = `${at.api}|${at.kind}|${at.what}`;
      const both = places.get(id) ?? { place: at, old: [], new: [] };
      both[side].push(row);
      places.set(id, both);
    }
  }
  const mask = (list: Access[], of: 'verbMask' | 'requestorMask') =>
    list.reduce((all, row) => all | (row[of] ?? 0), 0);
  const all = [...places.values()].map(({ place: at, ...rows }) => ({
    place: at,
    rows,
    was: mask(rows.old, 'verbMask') & ALL_VERBS,
    is: mask(rows.new, 'verbMask') & ALL_VERBS,
  }));
  if (action !== 'changed') {
    const had = all.map(({ place: at, was, is }) => ({
      place: at,
      mask: was | is,
    }));
    const only = had.every(({ mask: verbs }) => verbs === VERB.GET);
    const can = action === 'deleted' ? 'Could' : 'Can';
    return sentences(
      only ? `${can} only` : can,
      had.filter(({ mask: verbs }) => verbs),
      `${can} also`
    );
  }
  const moved = (from: 'was' | 'is', to: 'was' | 'is') =>
    all
      .map(one => ({ place: one.place, mask: one[to] & ~one[from] }))
      .filter(({ mask: verbs }) => verbs);
  const others = all.flatMap(({ place: at, rows, was, is }) => {
    if (!rows.old.length || !rows.new.length) return [];
    const lines: string[] = [];
    const where = placesIn(at.api, [at]);
    const [from, to] = [
      mask(rows.old, 'requestorMask'),
      mask(rows.new, 'requestorMask'),
    ];
    if (from !== to) {
      lines.push(`${where}: for ${callersOf(from)}, now for ${callersOf(to)}`);
    }
    const filters = (list: Access[]) =>
      JSON.stringify(list.map(row => row.filters ?? []));
    if (filters(rows.old) !== filters(rows.new)) {
      const had = rows.old.some(row => row.filters?.length);
      const has = rows.new.some(row => row.filters?.length);
      if (had || has) {
        lines.push(
          `${where}: ${!had ? 'now only some rows' : has ? 'other rows than before' : 'now every row'}`
        );
      }
    }
    return lines.length || was !== is ? lines : [`${where}: changed`];
  });
  return [
    ...sentences('Can now', moved('was', 'is')),
    ...sentences('Can no longer', moved('is', 'was')),
    ...others,
  ];
}

/** The same for the MCP servers among them. */
function toolWords(
  changes: FieldChange[],
  action: LoggedChange['action']
): string[] {
  const servers = new Map<string, { was: boolean; is: boolean }>();
  for (const change of changes) {
    const [was, is] = [change.old, change.new] as Array<Access | null>;
    const name = (is ?? was)?.service ?? '';
    const both = servers.get(name) ?? { was: false, is: false };
    servers.set(name, {
      was: both.was || !!was?.verbMask,
      is: both.is || !!is?.verbMask,
    });
  }
  return [...servers].map(([name, { was, is }]) => {
    const can =
      action === 'created'
        ? 'Can'
        : action === 'deleted'
          ? 'Could'
          : was === is
            ? ''
            : is
              ? 'Can now'
              : 'Can no longer';
    return can ? `${can} use the tools of ${name}` : `${name}: access changed`;
  });
}

function label(field: string): string {
  const text = (FIELDS[field] ?? field.replace(/^(config|definition)\./, ''))
    .replace(/_id$/, '')
    .replace(/[._]+/g, ' ')
    .trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function value(
  raw: unknown,
  field: string,
  names: Names,
  /** The name of that time, for a number. */
  said?: string | null
): string {
  if (raw === true || (raw === 1 && /^is_|^allow/.test(field))) return 'on';
  if (raw === false || (raw === 0 && /^is_|^allow/.test(field))) return 'off';
  if (field === 'role_id') {
    return said || (names.role(Number(raw)) ?? `#${raw}`);
  }
  if (/_id$/.test(field) && typeof raw === 'number') return said || `#${raw}`;
  if (Array.isArray(raw) && raw.every(item => typeof item !== 'object')) {
    return raw.join(', ');
  }
  const text =
    raw && typeof raw === 'object'
      ? Object.entries(raw)
          .filter(([, item]) => !empty(item))
          .map(
            ([name, item]) =>
              `${name} ${typeof item === 'object' ? JSON.stringify(item) : item}`
          )
          .join(', ')
      : `${raw}`;
  return text.length > 80 && !names.whole ? `${text.slice(0, 79)}…` : text;
}

const isOn = (raw: unknown) => ['true', '1'].includes(`${raw}`);

const empty = (raw: unknown) =>
  raw === null ||
  raw === undefined ||
  raw === '' ||
  (Array.isArray(raw) && !raw.length);

export interface Names {
  role: (id: number) => string | null;
  /** An MCP server: a role uses its tools, whatever verbs it was given. */
  hasTools?: (api: string) => boolean;
  /** Long values are not cut. */
  whole?: boolean;
  /** Real values are given caller by caller; the mode is what new keys get. */
  byCaller?: boolean;
}
const NO_NAMES: Names = { role: () => null };

/** What a role of a person, or the masking of a role, comes with. */
interface Named {
  /** A key, a role or the admins, with what it gets. */
  caller?: string;
  column?: string;
  values?: string | null;
  app?: string;
  role?: string;
  enabled?: boolean;
  scope?: string;
}

const ADMINS: Record<string, string> = {
  all: 'real values',
  selected: 'real values for some',
  none: 'covered values',
};

const sees = (raw: Named | null, byCaller = false) =>
  !raw && byCaller
    ? 'like new keys'
    : !raw || raw.enabled === false
      ? 'covered values'
      : raw.scope === 'all'
        ? 'real values'
        : 'real values, restricted ones covered';

/** How a caller gets a column, in the words in which it was chosen. */
function valuesWord(raw?: string | null): string {
  if (raw === 'undecided') return 'not decided';
  const format = /^format:(.+)$/.exec(raw ?? '')?.[1];
  // Whether another number stands in its place is not in the entry.
  if (raw === 'held') return 'held back until decided';
  if (format === 'nothing') return 'nothing, an id covered';
  // Dots stand for text only, and the entry does not say what the column is.
  if (format === 'redact') return 'covered, a number as nothing';
  if (raw && wayOf({ gets: raw }) === 'nothing') return 'nothing';
  return format && !['token', 'number'].includes(format)
    ? `shown as ${format.replace(/_/g, ' and ')}`
    : `${raw === 'masked' || format ? 'covered' : raw} values`;
}

const DECISIONS: Record<string, string> = {
  not_sensitive: 'not personal',
  masked: 'personal',
};
const decisionWord = (raw: unknown) =>
  empty(raw)
    ? 'what the scan says'
    : (DECISIONS[`${raw}`] ?? `${raw}`.replace(/_/g, ' '));

/** The sentence for these two, or null for any other object. */
function namedWords(
  { field, old, new: now }: FieldChange,
  byCaller?: boolean
): string | null {
  const [was, is] = [old, now].map(raw =>
    raw && typeof raw === 'object' ? (raw as Named) : null
  );
  const named = is ?? was;
  if (field === 'new_keys' && named?.column) {
    return `${named.column} for new keys and scripts: ${valuesWord(was?.values)}, now ${valuesWord(is?.values)}`;
  }
  if (named?.caller) {
    const values = (raw: Named | null) =>
      raw?.values ? valuesWord(raw.values) : 'like new keys';
    if (field === 'caller_column') {
      const own = (raw: Named | null) =>
        raw?.values
          ? valuesWord(raw.values)
          : `like the rest of ${named.caller}`;
      return `${named.column} for ${named.caller}: ${own(was)}, now ${own(is)}`;
    }
    return `${named.caller}: ${values(was)}, now ${values(is)}`;
  }
  if (field === 'new_keys')
    return `New keys: ${valuesWord(`${old}`)}, now ${valuesWord(`${now}`)}`;
  if (named?.app) {
    return `Role for ${named.app}: ${was?.role ?? 'none'}, now ${is?.role ?? 'none'}`;
  }
  if (field === 'role_masked' && named?.role) {
    return is
      ? `${named.role}: always covered now`
      : `${named.role}: no longer always covered`;
  }
  if (field === 'role_ai_masked' && named?.role) {
    return is
      ? `AI with the role ${named.role}: covered values now`
      : `AI with the role ${named.role}: now like the role`;
  }
  if (field === 'role_always' && named?.role) {
    return `${named.role}: ${is ? 'has its own setting' : 'now like new keys'}`;
  }
  return named?.role && named.scope
    ? `${named.role}: ${sees(was, byCaller)}, now ${sees(is, byCaller)}`
    : null;
}

/** What the server covered by itself: a personal column that was added later,
 *  for callers who get all others covered. Empty for any other change. */
export function coveredLater(
  { origin, changes }: Pick<LoggedChange, 'origin' | 'changes'>,
  whole = false
): string[] {
  if (origin !== 'others_covered') return [];
  const columnsOf = new Map<string, string[]>();
  for (const { new: now } of changes) {
    const { caller, column } = (now ?? {}) as Named;
    if (caller && column) {
      columnsOf.set(caller, [...(columnsOf.get(caller) ?? []), column]);
    }
  }
  // Callers with the same role get the same.
  const callersOf = new Map<string, string[]>();
  for (const [caller, columns] of columnsOf) {
    const n = columns.length;
    const what =
      n > 3 && !whole
        ? `${columns.slice(0, 2).join(', ')} and ${n - 2} more`
        : andList(columns);
    const said = `${what} ${n === 1 ? 'is' : 'are'} covered for`;
    callersOf.set(said, [...(callersOf.get(said) ?? []), caller]);
  }
  return [...callersOf].map(
    ([said, callers]) =>
      `${said} ${andList(callers)}, because all other personal columns are`
  );
}

/** Old and new values, a line each, in the words of the pages. */
export function changeLines(
  logged: LoggedChange,
  names: Names = NO_NAMES,
  all = false
): string[] {
  const { type, action, changes, note, at } = logged;
  const byServer = all ? [] : coveredLater(logged, names.whole);
  if (byServer.length) return byServer;
  // The title says all of it.
  if (linkState(changes)) return [];
  if (type === 'charged_rows' && !all) return note ? [note] : [];
  const shown =
    action === 'changed' || all
      ? changes
      : changes.filter(({ field }) => MATTER.includes(field));
  const isServer = ({ old, new: now }: FieldChange) =>
    !!names.hasTools?.(((now ?? old) as Access | null)?.service ?? '');
  const granted = shown.filter(({ field }) => field === 'access');
  const access = granted.filter(change => !isServer(change));
  const isKey = type === 'key' && action === 'changed';
  const oldKey = isKey
    ? shown.find(({ field }) => field === 'old_key_until')
    : undefined;
  const until = oldKey && parseDfDate(oldKey.new as string | null);
  // Ended by hand, its end is the time of the change.
  const goesOn = until && until > at ? until : null;
  const replaced =
    isKey && shown.some(({ field, secret }) => secret && field === 'api_key');
  // What is not personal has no kind: the decision says it already.
  const noKind =
    type === 'masking' &&
    shown.some(
      ({ field, old, new: now }) =>
        field === 'decision' && [old, now].includes('not_sensitive')
    );
  const lines = shown
    .filter(
      ({ field, old, new: now }) =>
        !(noKind && field === 'class' && (empty(old) || empty(now)))
    )
    .filter(
      change => change.field !== 'access' && !(replaced && change === oldKey)
    )
    .map(change => {
      const { field, secret } = change;
      if (change === oldKey) {
        return goesOn
          ? `The old key works until ${inText(goesOn)}`
          : 'The old key ended';
      }
      if (secret) {
        return replaced && field === 'api_key'
          ? goesOn
            ? `Got a new key, the old one works until ${inText(goesOn)}`
            : 'Got a new key, the old one ended'
          : `${label(field)} ${action === 'changed' ? 'changed' : 'set'}`;
      }
      if (field === 'is_active' && action === 'changed') {
        const on = isOn(change.new);
        return type === 'key'
          ? on
            ? 'Started'
            : 'Stopped'
          : on
            ? 'Switched on'
            : 'Switched off';
      }
      if (type === 'key' && field === 'link') {
        const state = (change.new as { state?: string } | null)?.state ?? '';
        return `${LINK[state] ?? 'Changed'} a one-time link to it`;
      }
      const named = namedWords(change, names.byCaller);
      if (named) return named;
      if (type === 'masking' && field === 'mode' && names.byCaller) {
        const gets = (raw: unknown) =>
          raw === 'on' ? 'covered values' : 'real values';
        return `New keys: ${gets(change.old)}, now ${gets(change.new)}`;
      }
      if (type === 'masking' && field === 'decision') {
        const [was, is] = [change.old, change.new].map(decisionWord);
        return `For everybody: ${was}, now ${is}`;
      }
      if (type === 'masking' && field === 'admins') {
        const [was, is] = [change.old, change.new].map(
          raw => ADMINS[`${raw}`] ?? `${raw}`
        );
        return `Administrators: ${was}, now ${is}`;
      }
      if (field === 'column_format') {
        const path = `${change.id ?? ''}`.split('.').slice(1).join('.');
        return `${path || 'A column'}: ${
          change.new
            ? `now shown as ${`${change.new}`.replace(/_/g, ' and ')}`
            : 'now covered like others of its kind'
        }`;
      }
      if (field === 'admins_masked' || field === 'ai_admins_masked') {
        const who =
          field === 'admins_masked'
            ? 'Administrators'
            : 'AI signed in as an administrator';
        return isOn(change.new)
          ? `${who}: always covered now`
          : `${who}: no longer always covered`;
      }
      const say = (raw: unknown, name?: string | null) => {
        if (empty(raw)) return '';
        if (change.lines) return `${raw} ${raw === 1 ? 'line' : 'lines'}`;
        const text = value(raw, field, names, name);
        // The names of kinds, such as free_text_pii.
        return type === 'masking'
          ? text.replace(/_pii$/, '').replace(/_/g, ' ')
          : text;
      };
      const was = say(change.old, change.oldName);
      const is = say(change.new, change.newName);
      if (!was && !is) return `${label(field)} changed`;
      if (action !== 'changed') return `${label(field)}: ${is || was}`;
      return !was
        ? `${label(field)}: now ${is}`
        : !is
          ? `${label(field)}: ${was}, now empty`
          : was === is
            ? `${label(field)} changed`
            : `${label(field)}: ${was}, now ${is}`;
    });
  // What a role allows says more than the settings beside it.
  return [
    ...(note ? [note] : []),
    ...accessWords(access, action),
    ...toolWords(granted.filter(isServer), action),
    ...lines,
  ];
}

/** One thing that changed: how it was and how it is. Of something made or
 *  deleted only one of the two is known. */
export interface ChangeRow {
  what: string;
  before: string;
  after: string;
}

/** "read, for apps" and "read, for apps and scripts": what is allowed on both
 *  sides, with everything in which the two differ. */
function allowedWords(was: Access[], is: Access[]): [string, string] {
  const mask = (rows: Access[], of: 'verbMask' | 'requestorMask') =>
    rows.reduce((all, row) => all | (row[of] ?? 0), 0);
  const filters = (rows: Access[]) =>
    JSON.stringify(rows.map(row => row.filters ?? []));
  const both = was.length > 0 && is.length > 0;
  const callers =
    both && mask(was, 'requestorMask') !== mask(is, 'requestorMask');
  const some = (rows: Access[]) => rows.some(row => row.filters?.length);
  const say = (rows: Access[], now: boolean) =>
    [
      rights(mask(rows, 'verbMask')) || 'nothing',
      callers && `for ${callersOf(mask(rows, 'requestorMask'))}`,
      both &&
        filters(was) !== filters(is) &&
        (some(was) || some(is)) &&
        (!some(rows)
          ? 'every row'
          : now && some(was)
            ? 'other rows than before'
            : 'only some rows'),
    ]
      .filter(Boolean)
      .join(', ');
  return [say(was, false), say(is, true)];
}

/** The opened change, as a table. */
export function changeRows(change: LoggedChange, names: Names): ChangeRow[] {
  const { action, changes } = change;
  const own = { ...names, whole: true };
  const access = changes.filter(
    ({ field, old, new: now }) =>
      field === 'access' &&
      !names.hasTools?.(((now ?? old) as Access | null)?.service ?? '')
  );
  const places = new Map<string, { at: Place; was: Access[]; is: Access[] }>();
  for (const one of access) {
    for (const [side, raw] of [
      ['was', one.old],
      ['is', one.new],
    ] as const) {
      if (!raw) continue;
      const at = place(raw as Access);
      const id = `${at.api}|${at.kind}|${at.what}`;
      const row = places.get(id) ?? { at, was: [], is: [] };
      row[side].push(raw as Access);
      places.set(id, row);
    }
  }
  const given = [...places.values()].map(({ at, was, is }) => {
    const [before, after] = allowedWords(was, is);
    return {
      what: placesIn(at.api, [at]),
      before: action === 'created' ? '' : before,
      after: action === 'deleted' ? '' : after,
    };
  });
  const rest = changeLines(
    {
      ...change,
      note: null,
      changes: changes.filter(
        c => !access.includes(c) && c.field !== 'is_active'
      ),
    },
    own,
    true
  ).map((line): ChangeRow => {
    const moved = /^(.+?): (.*), now (.+)$/s.exec(line);
    if (moved) return { what: moved[1], before: moved[2], after: moved[3] };
    const [, what, said] = /^(.+?): (?:now )?(.+)$/s.exec(line) ?? [];
    if (!what) return { what: line, before: '', after: '' };
    return action === 'deleted'
      ? { what, before: said, after: '' }
      : { what, before: action === 'changed' ? 'empty' : '', after: said };
  });
  const [off, on] = ['key', 'mcp'].includes(change.type)
    ? ['stopped', 'running']
    : ['off', 'on'];
  const state = changes
    .filter(({ field }) => field === 'is_active')
    .map(({ old, new: now }) => ({
      what: 'State',
      before: action === 'created' ? '' : isOn(old) ? on : off,
      after: action === 'deleted' ? '' : isOn(now) ? on : off,
    }));
  return [...given, ...rest, ...state];
}

/** Who did it. Null when the server did not note it. `me` is the account of
 *  whoever reads it. */
export function changedBy(
  {
    actor: name,
    actorId,
    via,
    type,
    origin,
    client,
  }: Pick<LoggedChange, 'actor' | 'via' | 'type' | 'origin' | 'client'> &
    Partial<Pick<LoggedChange, 'actorId'>>,
  me?: number,
  /** Several people change things here, so "You" alone names nobody. */
  several = false
): string | null {
  const actor =
    me && actorId === me ? (several && name ? `${name} (you)` : 'You') : name;
  if (origin === 'others_covered' && !name) return 'The server';
  if (origin === 'ai_client') {
    const who = client || 'An AI client';
    return actor ? `${who}, for ${actor === 'You' ? 'you' : actor}` : who;
  }
  // A scan decides about columns without anybody asking it to.
  if (type === 'masking' && (!actor || actor === 'System') && !via) {
    return 'Scan';
  }
  if (via === 'scan') return actor ? `${actor}, by a scan` : 'Scan';
  // Opening a link needs no account.
  if (via === 'link') return actor || 'Somebody with the link';
  const how =
    via === 'console' ? 'the command line' : via ? `the key ${via}` : '';
  if (!actor) return how ? how[0].toUpperCase() + how.slice(1) : null;
  return how ? `${actor}, with ${how}` : actor;
}

const LINK: Record<string, string> = {
  open: 'Made',
  opened: 'Opened',
  ended: 'Ended',
};

/** What became of a one-time link to the key; empty for any other change. */
export function linkState(changes: FieldChange[]): string {
  const link = changes.length === 1 && changes[0].field === 'link';
  return (link && (changes[0].new as { state?: string } | null)?.state) || '';
}

/** "Changed role" */
export function changeTitle({ type, action, changes }: LoggedChange): string {
  if (
    type === 'key' &&
    action === 'changed' &&
    changes.some(({ field }) => field === 'api_key')
  ) {
    return 'Replaced key';
  }
  if (type === 'key' && linkState(changes)) {
    return `${LINK[linkState(changes)] ?? 'Changed'} one-time link to key`;
  }
  const rows = changes.find(({ field }) => field === 'show_rows');
  if (type === 'charged_rows' && rows) {
    return `${isOn(rows.new) ? 'Switched on' : 'Switched off'} paid rows of`;
  }
  const kind = KINDS[type]?.one ?? type.replace(/_/g, ' ');
  return `${action[0].toUpperCase()}${action.slice(1)} ${kind}`;
}

export function changeLink(change: LoggedChange): string | null {
  const { type, recordId, action } = change;
  if (action === 'deleted' || recordId === null) return null;
  if (type === 'lookup') return '/system-settings/config/global-lookup-keys';
  if (type === 'masking') return '/api-security/data-masking';
  if (type.startsWith('alert_')) return '/alerts';
  if (type === 'meaning') return '/ai/semantic-catalog';
  const path = KINDS[type as RecordType]?.path;
  return path ? `${path}/${encodeURIComponent(recordId)}` : null;
}
