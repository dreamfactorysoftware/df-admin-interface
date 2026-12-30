import type { MaskFormat } from 'src/app/adf-data-masking/data-masking.catalog';
import type {
  CallerKind,
  ColumnRef,
  ScriptUse,
  Values,
  ValuesRequest,
} from '../access/real-values';

/** What a value is for a program that reads the JSON of an answer. */
export type JsonType =
  | 'number'
  | 'boolean'
  | 'date'
  | 'datetime'
  | 'year_month'
  | 'year'
  | 'text'
  | 'null';

/** One side of a change of a column. */
export interface Side {
  values: Values;
  /** Null for the value as it is stored. */
  format: MaskFormat | null;
  jsonType: JsonType | null;
  /** What a masked value looks like; never a stored one. */
  json: unknown;
}

/** Kinds of calls and calls; null where the record does not tell them apart. */
export interface Counted {
  code: string;
  kinds: number | null;
  calls: number | null;
}
export interface Refused extends Counted {
  service?: string;
  table?: string;
  verb?: string;
}
interface Count {
  kinds: number;
  calls: number;
}

export interface RehearsedColumn extends ColumnRef {
  /** Held back now, until somebody decides. */
  waits?: true;
  class: string | null;
  now: Side;
  then: Side;
  read: Count | null;
  /** What no longer works with it, by code, and what works again. */
  stops: Counted[];
  starts: Counted[];
  notKnown: Count | null;
  /** Whole values are still found in a filter. */
  findsExact: boolean;
  /** Columns with the same stand-in for the same record. */
  sameIn: string[];
}

/** One kind of call that is on record. */
export interface RecordedKind {
  status: 'same' | 'changes' | 'not_known';
  codes: string[];
  lastAt: string | null;
  service: string;
  part: string | null;
  table: string | null;
  verb: string;
  byId: boolean;
  shape: string | null;
  calls: number;
}

type Split = { same: number; changes: number; notKnown: number };

export interface RehearsedCaller {
  kind: CallerKind;
  id: string;
  name: string;
  roleId: number | null;
  verdict: 'changes' | 'not_known' | 'same' | 'unused';
  kinds: (Split & { total: number }) | null;
  calls: number | null;
  callsBy: Split | null;
  callsFrom: string | null;
  why: Refused[];
  notKnown: Counted[];
  columns: RehearsedColumn[];
  writes: Array<{
    service: string;
    table: string;
    updates: boolean;
    inserts: boolean;
    /** False: its records are not found by their id any more. */
    byId?: boolean;
  }>;
  /** Counts what the limit counts: also calls that were not answered. */
  limit: { calls: number; over: number; from?: string | null } | null;
  recorded: RecordedKind[];
}

/** Somebody near the change for whom nothing changes. */
export interface Unchanged {
  kind: CallerKind;
  id: string;
  name: string;
  because: 'same_role' | 'same_columns';
  values: Values | 'mixed' | null;
}

/** A column and everybody who can read it, whether or not a call is on
 *  record. */
export interface ReadableColumn extends ColumnRef {
  /** `now` and `then`: how it comes, where the server says it. */
  callers: Array<{
    kind: CallerKind;
    id: string;
    name: string;
    now?: string;
    then?: string;
    /** Held until now, and then a text with only parts of it covered. */
    opens?: boolean;
  }>;
  more: number;
  /** Scripts that name its table. */
  scripts: Array<{ kind: string; id: string | number; name: string }>;
}

export interface Rehearsal {
  callers: RehearsedCaller[];
  canRead?: { columns: ReadableColumn[]; more: number } | null;
  more: number;
  unchanged: Unchanged[];
  callsDays?: number;
  /** The time of the server. */
  callsUntil?: string;
  callsSince?: { calls?: string | null; fields?: string | null } | null;
  scripts?: { known: boolean; more: number; list: ScriptUse[] } | null;
  limit?: { rate: number; period: string; shared: boolean } | null;
  allowed?: boolean;
  version?: string;
}

/** A column that would come masked in another form, for everybody. */
export interface FormatChange extends ColumnRef {
  id: string;
  format: MaskFormat;
  /** What it had of its own, to go back to. */
  was: MaskFormat | null;
  /** Its kind, where nobody has decided about it: the form is the decision. */
  decides?: string | null;
}

/** Everything that can be rehearsed, alone or together. */
export interface RehearsalRequest {
  callers?: ValuesRequest;
  columns?: Array<
    ColumnRef & { class?: string | null; format?: MaskFormat | null }
  >;
  /** Ids of keys that would be stopped, replaced or deleted. */
  stop?: number[];
  /** A rate limit as system/limit takes it. */
  limit?: Record<string, unknown>;
  /** All rows of role_service_access as they would be. */
  role?: { id: number; access: unknown[] };
}

/** How the calls of one caller ended since a change. */
export interface CallsSince {
  kind: CallerKind;
  id: string;
  name: string | null;
  known: boolean;
  calls: number | null;
  ok?: number;
  refused?: number;
  limited?: number;
  failed?: number;
  lastAt?: string | null;
}

/** Whose calls are watched after a change, and from when on. */
export interface Watched {
  /** By the clock of the server. */
  at: string;
  callers: Array<{ id: string; name: string }>;
}
