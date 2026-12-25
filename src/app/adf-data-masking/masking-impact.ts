import { AccessRow, VERB, tableVerbs } from '../shared/access/access-rule';
import { Caller } from '../shared/access/access.types';
import {
  AccessSettings,
  ActivityEvent,
  MaskedColumn,
  MaskingMode,
  ServiceTables,
} from './data-masking.types';

/** App calls (1) and agent calls (4): masking treats both. */
const APP_OR_AGENT = 5;
const KEY_ACTOR = /^API key: (.*?)( \(AI session\))?$/;
const AI_ACTOR = /^(.*) \(AI session\)$/;

export type CallerKind = 'key' | 'ai' | 'person';

/** Who an activity line is about; the server writes it as one text. */
export function parseActor(actor: string): {
  kind: CallerKind;
  name: string;
  viaAi: boolean;
} {
  const key = KEY_ACTOR.exec(actor);
  if (key) return { kind: 'key', name: key[1], viaAi: !!key[2] };
  const ai = AI_ACTOR.exec(actor);
  if (ai) return { kind: 'ai', name: ai[1], viaAi: true };
  return { kind: 'person', name: actor, viaAi: false };
}

/** What Preview saw of one caller. */
export interface SeenCaller {
  id: string;
  kind: CallerKind;
  name: string;
  viaAi: boolean;
  /** Tables it read, newest first, with the columns masking would change. */
  tables: Array<{ target: string; columns: number; at: string }>;
  columns: number;
  lastAt: string;
}

const countIn = (text: string) => +(/(\d+) column/.exec(text)?.[1] ?? 0);

/** The "would mask" lines, summed up per caller, last seen first. */
export function seenCallers(events: ActivityEvent[]): SeenCaller[] {
  const out = new Map<string, SeenCaller>();
  const newestFirst = events
    .filter(e => e.kind === 'preview')
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.id - a.id);
  for (const e of newestFirst) {
    const who = parseActor(e.actor);
    const id = `${who.kind}:${who.name}`;
    let caller = out.get(id);
    if (!caller) {
      caller = { id, ...who, tables: [], columns: 0, lastAt: e.at };
      out.set(id, caller);
    }
    caller.viaAi ||= who.viaAi;
    const target = e.target ?? '';
    if (target && !caller.tables.some(t => t.target === target)) {
      const columns = countIn(e.text);
      caller.tables.push({ target, columns, at: e.at });
      caller.columns += columns;
    }
  }
  return [...out.values()];
}

/** Lines about keys or tables that are gone say nothing about today. */
export function splitSeen(
  seen: SeenCaller[],
  keys: string[] | null,
  scanned: Set<string>
): { now: SeenCaller[]; gone: SeenCaller[] } {
  const now: SeenCaller[] = [];
  const gone: SeenCaller[] = [];
  for (const caller of seen) {
    const tables = caller.tables.filter(t => scanned.has(t.target));
    const there = caller.kind !== 'key' || !keys || keys.includes(caller.name);
    if (there && tables.length) {
      now.push({
        ...caller,
        tables,
        columns: tables.reduce((sum, t) => sum + t.columns, 0),
      });
    } else gone.push(caller);
  }
  return { now, gone };
}

/** Everybody Preview saw, sorted into who still matters and who does not. */
export function previewReaders(
  people: MaskingPeople | null,
  services: ServiceTables[]
): { now: SeenCaller[]; gone: SeenCaller[] } {
  return splitSeen(
    seenCallers(people?.log ?? []),
    people?.keys?.map(k => k.name) ?? null,
    new Set(services.flatMap(s => s.tables.map(t => `${s.service}.${t.name}`)))
  );
}

/** Columns that masking hides once it is on: found, or still to review. */
export interface PersonalColumn extends MaskedColumn {
  serviceLabel: string;
}

export interface ImpactCaller {
  name: string;
  keyId: number;
  roleName: string | null;
  /** Gets the mask once masking is on. */
  masked: PersonalColumn[];
  /** Keeps the real value: its role was given access to it. */
  real: PersonalColumn[];
  /** Preview saw it read one of these tables. */
  lastSeen: string | null;
}

/** What the page knows about who reads. A part that could not be read is null. */
export interface MaskingPeople {
  keys: Caller[] | null;
  access: AccessSettings | null;
  /** Preview's "would mask" lines. */
  log: ActivityEvent[] | null;
}

export interface MaskingImpact {
  mode: MaskingMode;
  /** Columns the last scan read. */
  scanned: number;
  columns: PersonalColumn[];
  databases: number;
  /** Working keys that read at least one of the columns; null = unknown. */
  callers: ImpactCaller[] | null;
  /** The Preview log could be read. */
  logKnown: boolean;
}

export function personalColumns(
  columns: MaskedColumn[],
  services: ServiceTables[]
): PersonalColumn[] {
  const labels = new Map(services.map(s => [s.service, s.label]));
  return columns
    .filter(c => c.verdict !== 'clear')
    .map(c => ({ ...c, serviceLabel: labels.get(c.service) || c.service }));
}

function keepsReal(
  column: MaskedColumn,
  roleId: number | null,
  access: AccessSettings | null
): boolean {
  const role = access?.roles.find(r => r.roleId === roleId);
  return (
    !!role?.enabled && (role.scope === 'all' || column.tier !== 'restricted')
  );
}

const reads = (rows: AccessRow[], c: MaskedColumn) =>
  !!(tableVerbs(rows, c.service, c.table, APP_OR_AGENT) & VERB.GET);

/** Per key, what changes with masking on. Keys that were seen come first. */
export function impactCallers(
  columns: PersonalColumn[],
  callers: Caller[],
  access: AccessSettings | null,
  seen: SeenCaller[]
): ImpactCaller[] {
  const tables = new Set(columns.map(c => `${c.service}.${c.table}`));
  const lastSeen = new Map(
    seen
      .filter(s => s.kind === 'key')
      .map(s => [s.name, s.tables.find(t => tables.has(t.target))?.at])
  );
  const out: ImpactCaller[] = [];
  for (const caller of callers) {
    if (!caller.active || !caller.roleActive) continue;
    const reached = columns.filter(c => reads(caller.rows, c));
    if (!reached.length) continue;
    const real = reached.filter(c => keepsReal(c, caller.roleId, access));
    out.push({
      name: caller.name,
      keyId: caller.keyId,
      roleName: caller.roleName,
      real,
      masked: reached.filter(c => !real.includes(c)),
      lastSeen: lastSeen.get(caller.name) ?? null,
    });
  }
  return out.sort(
    (a, b) =>
      Date.parse(b.lastSeen ?? '1970') - Date.parse(a.lastSeen ?? '1970') ||
      a.name.localeCompare(b.name)
  );
}

/** "members.full_name, ssn_vault.ssn" and how many more. */
export function columnNames(columns: MaskedColumn[], max = 3): string {
  const names = columns.map(c => `${c.table}.${c.column}`);
  const more = names.length - max;
  return more > 0
    ? `${names.slice(0, max).join(', ')} +${more}`
    : names.join(', ');
}

export function maskingImpact(
  mode: MaskingMode,
  all: MaskedColumn[],
  services: ServiceTables[],
  people: MaskingPeople
): MaskingImpact {
  const columns = personalColumns(all, services);
  const { keys, access, log } = people;
  // One role that could not be read makes "nobody" a guess.
  const known = !!keys && keys.every(k => k.accessKnown !== false);
  return {
    mode,
    scanned: all.length,
    columns,
    databases: new Set(columns.map(c => c.service)).size,
    callers: known
      ? impactCallers(columns, keys, access, seenCallers(log ?? []))
      : null,
    logKnown: !!log,
  };
}
