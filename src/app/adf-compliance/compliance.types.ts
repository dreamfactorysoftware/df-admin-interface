/**
 * Compliance baseline API types, as the UI sees them: responses pass through
 * the case interceptor, so snake_case wire keys arrive camelCased
 * (adopted_at -> adoptedAt). Backend contract, section 8.
 */

/**
 * The server sends pass, fail, manual and na. The interface adds: inactive
 * (set, but masking is not on, so not in force) and empty (nothing was there
 * to check). See compliance-truth.ts.
 */
export type ControlStatus =
  | 'pass'
  | 'fail'
  | 'manual'
  | 'na'
  | 'inactive'
  | 'empty';

export interface BaselineScore {
  pass: number;
  fail: number;
  manual: number;
  total: number;
}

/** One row of GET /system/security_baseline. */
export interface BaselineSummary {
  id: string;
  name: string;
  /** healthcare | payments | banking | government | privacy | general */
  vertical: string;
  frameworks: string[];
  adopted: boolean;
  /** The one this instance goes by; older servers do not keep it. */
  chosen?: boolean;
  score: BaselineScore;
}

export interface ControlFix {
  /**
   * apply: Apply fixes it. link: the admin fixes it at `route`.
   * none: nothing DreamFactory can do (or nothing to do).
   */
  kind: 'apply' | 'link' | 'none';
  route: string | null;
}

export interface BaselineControl {
  id: string;
  title: string;
  /** While it is open: what is wrong; older servers send none. */
  openTitle?: string | null;
  /** Framework control references, e.g. "45 CFR 164.312(b)". */
  refs: string[];
  status: ControlStatus;
  /** Why it failed or what was found; never data values. */
  detail: string | null;
  /** Names that sentence, whatever its wording; older servers send none. */
  code?: string | null;
  /** The numbers and times in it, by name (camelCase here, like all keys). */
  params?: Record<string, number | string | null>;
  fix: ControlFix;
}

/** One line of what Apply would change right now. */
export interface BaselineChange {
  id: string;
  text: string;
  /** Rules: the columns it matches now, and those of them nobody had found.
   *  Null where only a scan can tell; older servers send none. */
  matches?: number | null;
  new?: number | null;
}

/** An API that holds personal data. */
export interface BaselineService {
  service: string;
  label: string;
}

/** GET /system/security_baseline/{id}/rules, in the order of `rule:N`. */
export interface BaselineRule {
  /** Null for rules on values: only a scan can tell. */
  matches: number | null;
  /** At most 200 of them. */
  columns: { id: string; new: boolean }[];
  /** Why a rule on names matches nothing. */
  why?: {
    code: 'key_column' | 'not_scanned' | 'no_such_name';
    /** Columns it would match, by id. */
    columns: string[];
    /** Databases no scan has read, by label. */
    databases: string[];
  } | null;
}

/** GET /system/security_baseline/{id} (and the apply response). */
export interface BaselineDetail {
  id: string;
  name: string;
  vertical: string;
  frameworks: string[];
  adopted: boolean;
  chosen?: boolean;
  chosenBy?: string | null;
  adoptedAt: string | null;
  appliedAt: string | null;
  controls: BaselineControl[];
  /** Exactly what Apply would change now; empty when nothing to do. */
  changes: BaselineChange[];
  services?: BaselineService[];
  /** The one with the data this baseline is about; null when there is none. */
  suggestedService?: string | null;
  /**
   * Apply response only (`scan_started`): Apply ran on an instance that
   * was never scanned, so it started the first scan.
   */
  scanStarted?: boolean;
}

/** What to ask the request log for, to get exactly the calls of a number. Its
 *  names are the ones of the server. */
export type LogFilter = Record<string, string | number | boolean>;

/** Answered reads of personal columns, without tests and without what admins
 *  read on these pages. One call can have both kinds of values. */
export interface CountedReads {
  reads: number;
  real: number;
  masked: number;
  notKnown: number;
  filter: LogFilter | null;
}

/** What one caller read of one table. */
export interface CallerReads extends CountedReads {
  kind: 'key' | 'agent' | 'admin' | 'person' | 'nobody';
  id: number | null;
  name: string | null;
  service: string;
  table: string;
  lastAt: string | null;
  /** The API is no longer there. */
  gone: boolean;
  /** The caller is; another one can have the same id. */
  deleted?: boolean;
  notKnownFilter: LogFilter | null;
}

/** Reads of personal data, as the report counts them. */
export interface ReportReads {
  /** Answers with real values; those of admins are among them. */
  real: number;
  byAdmins: number;
  masked: number;
  /** Those of them that came from tests on these pages; null: not told. */
  tests: { real: number; masked: number } | null;
  notKnown: number;
  /** Tests among them; null: not told. */
  notKnownTests: number | null;
  reasons: Array<{ reason: string; count: number }>;
  /** Where these were; older servers do not tell. */
  notKnownBy: Array<{
    service: string;
    table: string;
    reason: string;
    count: number;
  }>;
  /** From when on the log tells real and masked apart. */
  since: string | null;
  days: number;
  /** Missing on older servers, as are the next three. */
  counted?: CountedReads | null;
  byCaller?: CallerReads[];
  /** Rows that were left out. */
  byCallerMore?: number;
  /** From when on each kind of record exists. */
  starts?: Partial<Record<'calls' | 'refused' | 'fields', string | null>>;
}

/** What a person can do, as far as the report says it. */
export interface PersonReach {
  lastSignIn: string | null;
  keys: Array<{ name: string; roleId: number | null; works: boolean }>;
}

export type ReportFormat = 'json' | 'csv';
