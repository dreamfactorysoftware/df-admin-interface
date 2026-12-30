/* eslint-disable @typescript-eslint/no-explicit-any */
import type {
  CallerKind,
  Values,
  ValuesCaller,
  ValuesRequest,
} from '../shared/access/real-values';
import { LogFilter } from './compliance.types';

/** A table a reader gets real values from, with the calls on record. */
export interface FindingTable {
  service: string;
  table: string;
  columns: string[];
  filter: LogFilter | null;
  notKnownFilter: LogFilter | null;
}

/** Somebody who gets real values and whom a check is about. */
export interface FindingReader {
  kind: CallerKind;
  id: string;
  name: string;
  people: string[];
  /** Everybody whose values change together with these. */
  sharedWith: string[];
  /** Null: the log does not tell the calls of this one apart. */
  reads: number | null;
  notKnown: number;
  tables: FindingTable[];
  /** So many of its columns have no reason on record; null: not told. */
  withoutReason?: number | null;
}

export interface FindingReaders {
  readers: FindingReader[];
  newKeys: Values;
  /** What the check says once all of them and new keys are masked. */
  stillOpen: string | null;
  /** From when on the log has the columns of a call. */
  since: Date | null;
  days: number;
  version: string;
}

/** The checks whose readers the server lists. */
const LISTED = [
  'masking.mode',
  'access.ai',
  'access.roles_restricted',
  'access.admins_all',
  'access.grant_expiry',
];
export const hasReaders = (id: string) => LISTED.includes(id);

/** The answer comes as text: the names in its filters stay as they are. */
export function findingReadersOf(text: string): FindingReaders {
  const raw = JSON.parse(text);
  const { still_open: open, calls_since: starts } = raw;
  return {
    readers: (raw.readers ?? []).map((r: any) => ({
      kind: r.kind,
      id: `${r.id}`,
      name: r.name,
      people: r.people ?? [],
      sharedWith: r.shared_with ?? [],
      reads: r.reads,
      notKnown: r.not_known ?? 0,
      withoutReason: r.without_reason ?? null,
      tables: (r.tables ?? []).map((t: any) => ({
        service: t.service,
        table: t.table,
        columns: t.columns.map((c: { name: string }) => c.name),
        filter: t.filter,
        notKnownFilter: t.not_known_filter,
      })),
    })),
    newKeys: raw.new_keys,
    stillOpen: open ? (open.detail ?? open.open_title ?? '') : null,
    since: starts?.fields ? new Date(starts.fields) : null,
    days: raw.calls_days,
    version: raw.version,
  };
}

const rowOf = ({ kind, id }: FindingReader) => `${kind}:${id}`;

/** What is chosen for each reader. They start with what they get today; only
 *  what changes no app is chosen already: new keys, and AI signed in as an
 *  administrator. */
export class ReadersChoice {
  private readonly real = new Set<string>();
  newKeys: Values = 'masked';

  constructor(
    readonly found: FindingReaders,
    /** The check is about administrators only: new keys are not its matter. */
    readonly adminsOnly = false
  ) {
    for (const reader of found.readers) {
      if (reader.kind !== 'agent_as_admin') this.set(reader, 'real');
    }
  }

  /** Whoever gets something else than today, by name. */
  get affected(): string[] {
    const names = this.found.readers
      .filter(r => r.kind !== 'agent_as_admin' && this.valueOf(r) === 'masked')
      .flatMap(r => [r.name, ...this.also(r)]);
    return [...new Set(names)];
  }

  get asksNewKeys(): boolean {
    return !this.adminsOnly && this.found.newKeys === 'real';
  }

  /** The key of an agent, or the admins for their AI: whoever reads through
   *  somebody else gets no more than that one. */
  through(reader: FindingReader): FindingReader | null {
    if (!reader.kind.startsWith('agent')) return null;
    return (
      this.found.readers.find(
        r => !r.kind.startsWith('agent') && r.sharedWith.includes(reader.name)
      ) ?? null
    );
  }

  /** Masked because the one it reads through is. */
  follows(reader: FindingReader): boolean {
    const by = this.through(reader);
    return !!by && this.valueOf(by) === 'masked';
  }

  valueOf(reader: FindingReader): Values {
    return !this.follows(reader) && this.real.has(rowOf(reader))
      ? 'real'
      : 'masked';
  }

  set(reader: FindingReader, value: Values): void {
    if (value === 'real') this.real.add(rowOf(reader));
    else this.real.delete(rowOf(reader));
  }

  /** Others outside the list who change together with this one. */
  also(reader: FindingReader): string[] {
    const listed = this.found.readers.map(({ name }) => name);
    return reader.sharedWith.filter(name => !listed.includes(name));
  }

  /** Those who still get real values afterwards, by name. */
  get left(): string[] {
    return this.stays.map(({ name }) => name);
  }
  get stays(): FindingReader[] {
    return this.found.readers.filter(r => this.valueOf(r) === 'real');
  }

  /** Those among others with real values whom this check is not about, and who
   *  do not change together with somebody that is covered here. */
  besides(others: ValuesCaller[]): string[] {
    const { readers } = this.found;
    const listed = new Set(readers.map(rowOf));
    const covered = new Set(
      readers
        .filter(r => this.valueOf(r) === 'masked')
        .flatMap(({ sharedWith }) => sharedWith)
    );
    return others
      .filter(
        ({ kind, id, name }) =>
          !listed.has(`${kind}:${id}`) && !covered.has(name)
      )
      .map(({ name }) => name);
  }

  get keysLeft(): boolean {
    return this.asksNewKeys && this.newKeys === 'real';
  }

  /** One request for all of it; null while nothing would change. */
  get request(): ValuesRequest | null {
    const changes = this.found.readers
      .filter(r => this.valueOf(r) === 'masked')
      .map(({ kind, id }) => ({ kind, id, values: 'masked' as const }));
    const keys = this.asksNewKeys && this.newKeys === 'masked';
    if (!changes.length && !keys) return null;
    return {
      changes,
      ...(keys && { newKeys: 'masked' as const }),
      version: this.found.version,
    };
  }
}
