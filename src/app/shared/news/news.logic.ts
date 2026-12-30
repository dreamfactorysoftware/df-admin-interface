import { parseDfDate } from '../utilities/access-usage';
import { changeLines, coveredLater, linkState } from '../calls/change-words';
import type { LoggedChange } from '../calls/calls.types';
import {
  Change,
  ChangeAction,
  NewsItem,
  Person,
  RecordType,
} from './news.types';
import { RECORDS } from './records';

const LOOKUPS = '/system-settings/config/global-lookup-keys';
const SETTINGS = '/system-settings/server-settings';
const SECOND = 1000;
/** Two sources that saw the same change differ by this much at most. */
const SAME_MOMENT = 5 * SECOND;

export interface AlertLogRow {
  id: number;
  channel_id?: number | null;
  event_name: string;
  payload_sent: string | null;
  status: string;
  created_at: string;
}

export interface ServiceReportRow {
  id: number;
  serviceName: string;
  userEmail: string | null;
  action: string;
  createdDate: string;
}

export interface StampedRecord {
  id?: number;
  name?: string;
  label?: string;
  path?: string;
  email?: string;
  isActive?: boolean;
  roleId?: number | null;
  createdById?: number | null;
  lastModifiedById?: number | null;
  createdDate?: string;
  lastModifiedDate?: string;
  lastLoginDate?: string | null;
}

export interface Names {
  /** By id and by e-mail address. */
  person: (ref: number | string) => Person | null;
  service: (name: string) => { label: string; link: string | null };
  /** As in the words for changes. */
  byCaller?: boolean;
}

function linkTo(type: RecordType, id: number | string | undefined) {
  if (type === 'lookup') return LOOKUPS;
  if (type === 'setting') return SETTINGS;
  if (type === 'alert_channel' || type === 'alert_rule') return '/alerts';
  const { path } = RECORDS[type];
  return path && id != null ? `${path}/${encodeURIComponent(id)}` : null;
}

function personOf(ref: string | null | undefined, names: Names): Person | null {
  if (!ref || ref === 'system') return null;
  if (ref.startsWith('api:')) {
    const key = ref.slice(4);
    return { ref, name: `Key ${key}` };
  }
  return names.person(ref) ?? { ref, name: ref };
}

/** "• is_active: `true` → `false`" as "Switched off". */
function plainLine(line: string): string {
  return line
    .replace(/^•\s*/, '')
    .replace(/`/g, '')
    .replace(/_changed_$/, 'changed')
    .replace(/^is_active: true → false$/, 'Switched off')
    .replace(/^is_active: false → true$/, 'Switched on')
    .replace(/^\w+:/, field => field.replace(/_/g, ' '))
    .trim();
}

const ACTIONS: Record<string, ChangeAction> = {
  created: 'created',
  modified: 'changed',
  deleted: 'deleted',
};

/** Changes the alert rules noted. A rule that matches twice writes twice. */
export function changesFromLog(rows: AlertLogRow[], names: Names): Change[] {
  const changes: Change[] = [];
  for (const row of rows) {
    const m = /^system\.(role|service|user)\.(\w+)$/.exec(row.event_name);
    const at = parseDfDate(row.created_at);
    if (!m || !ACTIONS[m[2]] || !at) continue;
    let p: Record<string, unknown>;
    try {
      p = JSON.parse(row.payload_sent ?? '{}') ?? {};
    } catch {
      continue;
    }
    const action = ACTIONS[m[2]];
    const by = /_by (\S.*?) · \d{4}-\d\d-\d\d/.exec(String(p['text'] ?? ''));
    const key = String(p['role_name'] ?? p['service'] ?? p['email'] ?? '');
    // Edits of keys and limits are also noted under the name of the service
    // they go through.
    if (!key || (m[1] === 'service' && key === 'system')) continue;
    const type = m[1] === 'service' ? 'api' : (m[1] as RecordType);
    const list = (name: string) =>
      Array.isArray(p[name]) ? (p[name] as string[]).map(plainLine) : [];
    const service = type === 'api' ? names.service(key) : null;
    changes.push({
      id: `log-${row.id}`,
      type,
      action,
      name:
        service?.label ??
        (type === 'user' ? names.person(key)?.name : null) ??
        key,
      key,
      at,
      by: personOf(by?.[1], names),
      link:
        action === 'deleted'
          ? null
          : service
            ? service.link
            : linkTo(type, p['role_id'] as number | undefined),
      // The access rows are those from before the edit, so they would mislead.
      details: list('changes'),
      count: 1,
    });
  }
  return changes;
}

export function changesFromReport(
  rows: ServiceReportRow[],
  names: Names
): Change[] {
  return rows.flatMap(row => {
    const at = parseDfDate(row.createdDate);
    const action = ACTIONS[row.action?.split(' ').pop() ?? ''];
    if (!at || !action || !row.serviceName || row.serviceName === 'system') {
      return [];
    }
    const { label, link } = names.service(row.serviceName);
    return [
      {
        id: `report-${row.id}`,
        type: 'api' as const,
        action,
        name: label,
        key: row.serviceName,
        at,
        by: personOf(row.userEmail, names),
        link: action === 'deleted' ? null : link,
        details: [],
        count: 1,
      },
    ];
  });
}

export interface MaskingEvent {
  id: number;
  at: string;
  actor: string;
  text: string;
  target?: string | null;
}

/** Changes of data masking; the server notes them in words and by name. */
export function changesFromMasking(
  rows: MaskingEvent[],
  personNamed: (name: string) => Person
): Change[] {
  return rows.flatMap(({ id, at: time, actor, text, target }) => {
    const at = parseDfDate(time);
    if (!at) return [];
    return [
      {
        id: `masking-${id}`,
        type: 'masking' as const,
        action: 'changed' as const,
        name: target || 'Data masking',
        key: `${id}`,
        at,
        by: actor && actor !== 'System' ? personNamed(actor) : null,
        link: '/api-security/data-masking',
        details: [],
        said: text,
        count: 1,
      },
    ];
  });
}

/** What the records themselves say: when they were made, and the last edit. */
export function changesFromRecords(
  type: RecordType,
  rows: StampedRecord[],
  names: Names
): Change[] {
  return rows.flatMap(row => {
    const key = String(row.email ?? row.name ?? row.path ?? '');
    const created = parseDfDate(row.createdDate);
    const edited = parseDfDate(row.lastModifiedDate);
    const login = parseDfDate(row.lastLoginDate);
    if (!key) return [];
    const service = type === 'api' ? names.service(key) : null;
    const change = (
      action: ChangeAction,
      at: Date,
      by: number | null | undefined
    ): Change => ({
      id: `${type}-${row.id ?? key}-${action}`,
      type,
      action,
      name: service?.label ?? row.name ?? key,
      key,
      at,
      by: by == null ? null : names.person(by),
      link: service ? service.link : linkTo(type, row.id ?? key),
      details:
        action === 'changed' && row.isActive === false
          ? [type === 'key' ? 'Stopped now' : 'Off now']
          : [],
      count: 1,
    });
    const near = (a: Date, b: Date | null) =>
      !!b && Math.abs(a.getTime() - b.getTime()) <= SAME_MOMENT;
    const out: Change[] = [];
    if (created) out.push(change('created', created, row.createdById));
    // Signing in also moves the date of the last edit.
    if (edited && !near(edited, created) && !near(edited, login)) {
      out.push(change('changed', edited, row.lastModifiedById));
    }
    return out;
  });
}

/**
 * One list, newest first. Earlier lists win where two describe the same
 * change; what the later one knows and the first does not is kept.
 */
export function mergeChanges(lists: Change[][]): Change[] {
  const seen = new Map<string, Change[]>();
  for (const change of lists.flat()) {
    // The alert rules call an admin a user, and a server is an API as well.
    const type =
      change.type === 'admin'
        ? 'user'
        : change.type === 'mcp'
          ? 'api'
          : change.type;
    const same = `${type}|${change.key}|${change.action}|${change.linkState ?? ''}`;
    const known = seen.get(same) ?? [];
    const twin = known.find(
      k => Math.abs(k.at.getTime() - change.at.getTime()) <= SAME_MOMENT
    );
    if (twin) {
      twin.by ??= change.by;
      twin.link ??= change.link;
      if (change.replaced) twin.replaced = true;
      if (change.type === 'admin') twin.type = 'admin';
      if (!twin.details.length) twin.details = change.details;
      continue;
    }
    known.push({ ...change });
    seen.set(same, known);
  }
  return withoutDeadLinks([...seen.values()].flat());
}

/** Newest first, none leading to a record that is gone. */
export function withoutDeadLinks(changes: Change[]): Change[] {
  const all = [...changes].sort((a, b) => b.at.getTime() - a.at.getTime());
  // A record that is gone cannot be opened from its earlier changes either.
  const gone = new Set<string>();
  for (const change of all) {
    const record = `${change.type}|${change.key}`;
    if (change.action === 'deleted') gone.add(record);
    if (gone.has(record)) change.link = null;
    // An earlier one of that name has its own end.
    if (change.action === 'created') gone.delete(record);
  }
  return all;
}

/**
 * A key made together with its role has no author of its own; it was made by
 * whoever made the role in the same request.
 */
export function creditKeys(
  changes: Change[],
  roleOfKey: Map<string, number>
): void {
  for (const key of changes) {
    if (key.type !== 'key' || key.action !== 'created' || key.by) continue;
    const role = roleOfKey.get(key.key);
    key.by =
      changes.find(
        c =>
          c.type === 'role' &&
          c.action === 'created' &&
          c.link === `${RECORDS.role.path}/${role}` &&
          Math.abs(c.at.getTime() - key.at.getTime()) <= SAME_MOMENT
      )?.by ?? null;
  }
}

/** Joins edits of one record by one person that follow each other. */
export function joinRepeats(changes: Change[]): Change[] {
  const out: Change[] = [];
  for (const change of changes) {
    const last = out[out.length - 1];
    if (
      last &&
      last.action === 'changed' &&
      change.action === 'changed' &&
      last.type === change.type &&
      last.key === change.key &&
      last.linkState === change.linkState &&
      last.by?.ref === change.by?.ref &&
      last.at.toDateString() === change.at.toDateString()
    ) {
      last.count += change.count;
      last.details = [...new Set([...last.details, ...change.details])];
    } else {
      out.push({ ...change });
    }
  }
  return out;
}

/**
 * One line for each person and kind of change: "Paula Reed changed 4 roles", or
 * the one role she changed and how. `me` is the reference of whoever reads it:
 * their own changes are one line, with as many as the list of changes shows.
 */
export function newsFromChanges(changes: Change[], me?: string): NewsItem[] {
  const isOwn = (c: Change) => !!me && c.by?.ref === me;
  const own = changes.filter(isOwn);
  const presses = (of: Change[]) =>
    new Set(of.map(({ press, id }) => press ?? id)).size;
  const n = presses(own);
  const outside = own.filter(({ elsewhere }) => elsewhere);
  const ways = [...new Set(outside.map(c => c.elsewhere))].join(' and ');
  const said = `${n} ${n === 1 ? 'change' : 'changes'}`;
  return [
    ...linesOf(changes.filter(c => !isOwn(c))),
    ...(own.length
      ? [
          {
            id: 'change-own',
            kind: 'changed' as const,
            tone: 'plain' as const,
            text:
              outside.length === own.length
                ? `${said} with your account ${ways}`
                : `${said} by you${ways && `, ${presses(outside)} ${ways}`}`,
            // An API, its role and its key often have one name.
            detail: listed(own.map(c => `${RECORDS[c.type].one} ${c.name}`)),
            at: newestOf(own),
            by: own[0].by?.name,
            own: true,
            link: '/activity',
            query: { view: 'changes', by: me },
          },
        ]
      : []),
  ];
}

const newestOf = (changes: Change[]) =>
  new Date(Math.max(...changes.map(c => c.at.getTime())));

function linesOf(changes: Change[]): NewsItem[] {
  // Per record only what matters most: gone, new, then edited.
  const weight = { deleted: 2, created: 1, changed: 0 };
  const records = new Map<string, Change>();
  for (const c of changes) {
    // Every app with the old key has to change, so that is a line of its own.
    const id = `${c.by?.ref}|${c.type}|${c.key}|${c.replaced ?? ''}|${c.linkState ?? ''}`;
    const known = records.get(id);
    if (!known || weight[c.action] > weight[known.action]) records.set(id, c);
  }
  const groups = new Map<string, Change[]>();
  for (const c of records.values()) {
    const id = `${c.by?.ref ?? ''}|${c.type}|${doneTo(c)}|${!!c.linkState}`;
    groups.set(id, [...(groups.get(id) ?? []), c]);
  }
  return [...groups].map(([id, group]) => {
    const [first] = group;
    const { one, many } = RECORDS[first.type];
    const alone = group.length === 1;
    const link = !first.linkState ? '' : `the link${alone ? '' : 's'} to `;
    const what =
      link + (alone ? `the ${one} ${first.name}` : `${group.length} ${many}`);
    const who = first.by?.name;
    const said = alone && first.said;
    const text = said
      ? `${who ? `${who}: ` : ''}${said}`
      : who
        ? `${who} ${doneTo(first)} ${what}`
        : `${what[0].toUpperCase()}${what.slice(1)} ${
            alone ? 'was' : 'were'
          } ${doneTo(first)}`;
    const single = alone && first.link;
    const detail = alone
      ? !said && !first.replaced && !link && first.details[0]
      : listed(group.map(c => c.name));
    return {
      id: `change-${id}`,
      kind: first.action === 'deleted' ? 'deleted' : 'changed',
      tone: 'plain',
      text,
      at: newestOf(group),
      by: first.by?.name,
      link: single || '/activity',
      ...(!single && {
        query: {
          view: 'changes',
          type: first.type,
          ...(first.by && { by: first.by.ref }),
        },
      }),
      ...(detail && { detail }),
    } satisfies NewsItem;
  });
}

const doneTo = ({ action, replaced, linkState }: Change): string =>
  linkState
    ? linkState === 'open'
      ? 'made'
      : linkState
    : replaced
      ? 'replaced'
      : action;

/** "A, B and 3 more" */
export function listed(names: string[], show = 3): string {
  const all = [...new Set(names)];
  const rest = all.length - show;
  if (rest > 1) return `${all.slice(0, show).join(', ')} and ${rest} more`;
  return all.length < 2
    ? (all[0] ?? '')
    : `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}`;
}

/** What needs somebody, then everything else, each newest first. The reader's
 *  own changes come last: they know of them. */
export function inOrder(items: NewsItem[]): NewsItem[] {
  return [...items].sort(
    (a, b) =>
      Number(!a.first) - Number(!b.first) ||
      Number(a.tone !== 'needs') - Number(b.tone !== 'needs') ||
      Number(!!a.own) - Number(!!b.own) ||
      (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0)
  );
}

// ─── The change log ─────────────────────────────────────────────────────

/** What the server wrote down itself, with old and new values. */
export function changesFromChangeLog(
  rows: LoggedChange[],
  names: Names
): Change[] {
  return rows.flatMap(row => {
    if (!(row.type in RECORDS)) return [];
    const type = row.type as RecordType;
    const service =
      type === 'api' || type === 'mcp' ? names.service(row.name) : null;
    return [
      {
        id: `change-${row.id}`,
        type,
        action: row.action,
        name: service?.label ?? row.name,
        key: row.name,
        at: row.at,
        by: authorOf(row, names),
        link:
          row.action === 'deleted'
            ? null
            : (service?.link ??
              (type === 'masking'
                ? '/api-security/data-masking'
                : linkTo(type, row.recordId ?? undefined))),
        details: changeLines(row, {
          role: roleOf(rows),
          byCaller: names.byCaller,
          hasTools: api =>
            !!names.service(api).link?.startsWith('/ai/mcp') ||
            rows.some(other => other.type === 'mcp' && other.name === api),
        }),
        ...scanned(row),
        ...(row.actionId && { press: row.actionId }),
        ...(ELSEWHERE[row.origin ?? ''] && {
          elsewhere: ELSEWHERE[row.origin ?? ''],
        }),
        ...(type === 'key' &&
          row.action === 'changed' &&
          row.changes.some(({ field }) => field === 'api_key') && {
            replaced: true,
          }),
        ...(type === 'key' &&
          linkState(row.changes) && { linkState: linkState(row.changes) }),
        count: 1,
      },
    ];
  });
}

const ELSEWHERE: Record<string, string> = {
  api: 'over the API',
  ai_client: 'with an AI client',
  command_line: 'from the command line',
};

/** Without what was taken back since. That somebody else took it back is
 *  news, though. */
export function stillThere(rows: LoggedChange[]): LoggedChange[] {
  const known = new Map(rows.map(row => [row.id, row]));
  return rows.filter(({ undone, undoes, actorId }) => {
    const first = undoes ? known.get(undoes) : undefined;
    return !undone && !(first && first.actorId === actorId);
  });
}

/** Nobody pressed the switch, so the sentence must not say so. */
function scanned({ via, origin, changes }: LoggedChange): { said?: string } {
  const [covered] = coveredLater({ origin, changes });
  if (covered) return { said: covered };
  const mode = changes.find(({ field }) => field === 'mode')?.new;
  return via === 'scan' && mode
    ? { said: `a scan set masking to ${mode}` }
    : {};
}

/** A role has its name in its own changes, also when it is gone. */
const roleOf = (rows: LoggedChange[]) => (id: number) =>
  rows.find(r => r.type === 'role' && Number(r.recordId) === id)?.name ?? null;

export function authorOf(row: LoggedChange, names: Names): Person | null {
  const known = row.actorId === null ? null : names.person(row.actorId);
  // The name of that time, where this admin may not look people up.
  if (known && (!known.ref.startsWith('#') || !row.actor)) return known;
  if (row.actor) return { ref: row.actor, name: row.actor };
  // Nobody did: the sentence says why.
  if (row.origin === 'others_covered') return null;
  if (row.via === 'scan') return { ref: 'scan', name: 'Scan' };
  if (row.via === 'link') return null;
  if (row.via === 'console') return { ref: 'console', name: 'Command line' };
  if (row.via) return { ref: row.via, name: `Key ${row.via}` };
  return row.type === 'masking' ? { ref: 'scan', name: 'Scan' } : null;
}
