/**
 * Data Masking API types, as the UI sees them: responses pass through the
 * case interceptor, so snake_case wire keys arrive camelCased
 * (finished_at -> finishedAt, can_grant -> canGrant).
 */
import type { JsonType } from 'src/app/shared/rehearsal/rehearsal.types';
import { MaskFormat, Tier } from './data-masking.catalog';

export type MaskingMode = 'off' | 'preview' | 'on';
export type Verdict = 'masked' | 'review' | 'clear';
export type StripMark = Tier | 'clear' | 'review';

/** A database service as the coverage lists name it. */
export interface CoverageService {
  service: string;
  label: string;
  /** Service type, e.g. "pgsql", "mongodb". */
  type: string;
}

/** A database the last scan could not read. `reason` carries no data. */
export interface ScanFailure {
  serviceId?: number;
  service: string;
  label: string;
  reason?: string | null;
}

export type ScanOutcome = 'done' | 'partial' | 'failed';

export interface MaskingOverview {
  mode: MaskingMode;
  scan: {
    status: 'idle' | 'running';
    progress?: number | null;
    finishedAt?: string | null;
    columns: number;
    /** Outcome of the last finished scan; null before the first one. */
    lastStatus?: ScanOutcome | null;
    /** Databases the last scan could not read. */
    failed?: ScanFailure[];
    /**
     * The server could not read its scan history (a database error), so
     * finishedAt, lastStatus and failed say nothing: "never scanned" is
     * unknown, not true.
     */
    unknown?: boolean;
  };
  counts: { masked: number; review: number; clear: number };
  /** The list of columns by what is known of them; missing on older servers,
   *  null when it could not be read. */
  groups?: {
    personal: number;
    decide: number;
    notPersonal: number;
    nothingFound: number;
  } | null;
  /** Kinds of data that belong together. */
  classGroups?: Array<{
    id: string;
    label: string;
    classes: string[];
    note?: string | null;
  }>;
  /** What this server can do beyond the first version, by name. */
  features?: string[];
  you: {
    canGrant: boolean;
    seesRealValues: boolean;
    grantExpiresAt?: string | null;
  };
  /**
   * SQL services Data Masking covers, and database services it cannot mask
   * (humans and apps are unaffected; AI sessions are blocked from them
   * while masking is on).
   */
  coverage?: {
    covered: CoverageService[];
    uncovered: CoverageService[];
  };
}

export type EvidenceKind = 'name' | 'values' | 'context' | 'text' | 'penalty';

export interface EvidenceLine {
  points: number;
  kind: EvidenceKind;
  text: string;
}

export interface Evidence {
  total: number;
  thresholdMask: number;
  thresholdReview: number;
  lines: EvidenceLine[];
  /** [shape, percent] pairs, e.g. ["999-99-9999", 100]. */
  shapes?: [string, number][];
}

export interface ColumnFormat {
  format: MaskFormat;
  label: string;
  example: string | null;
  /** The exact value and its kind for a program; missing on older servers. */
  jsonType?: JsonType;
  json?: unknown;
}

/** A column to decide about together with another one. */
export interface LinkedColumn {
  id: string;
  table: string;
  column: string;
  verdict: Verdict;
  class: string | null;
  format: MaskFormat | null;
}

export interface MaskedColumn {
  /** service.table.column */
  id: string;
  service: string;
  table: string;
  column: string;
  type: string;
  verdict: Verdict;
  /** The group that every page counts it in; missing on older servers. */
  stands?: 'personal' | 'decide' | 'not_personal' | 'nothing_found';
  class: string | null;
  tier: Tier | null;
  source: 'detected' | 'admin';
  decidedBy?: string | null;
  decidedAt?: string | null;
  /** The decision came with made-up records, so it is nobody's word. */
  madeBy?: 'sample_data' | null;
  /** Why a person decided so, where the server keeps it. */
  reason?: string | null;
  /** The compliance check asks for a reason when it is not personal data. */
  reasonNeeded?: boolean;
  /** Whether the scan looked at it, also when a person decided since. */
  checked?: boolean;
  uncheckedReason?: 'key_column' | 'no_values' | 'few_values' | null;
  /** Set for this column; missing or null: the format of its class. */
  ownFormat?: MaskFormat | null;
  /** Who set the form it has: this column, its kind, or nobody. Missing on
   *  older servers. */
  formatFrom?: 'column' | 'class' | 'default' | null;
  formatBy?: string | null;
  formatAt?: string | null;
  /** Kinds that belong together, by the id of the group. */
  group?: string | null;
  /** A key that comes as stored and names the same record as personal ones. */
  alike?: { class: string | null; with: string[]; decided?: boolean } | null;
  /** What this column can come as, each with an example. */
  formats?: ColumnFormat[];
  /** It identifies a record, here or in the table it points to. */
  key?: { kind: 'primary' | 'foreign'; ref: string | null } | null;
  /** Columns that hold the same numbers; null in the list of a database. */
  linked?: LinkedColumn[] | null;
  /** The other dates of the same record; null like `linked`. */
  dates?: LinkedColumn[] | null;
  confidence: number;
  /** Masked rendering of a real value; never raw for masked/review. */
  example?: string | null;
  /** What the stored value is in JSON; missing on older servers. */
  jsonType?: JsonType | null;
  /** Format `example` was rendered with. */
  format?: MaskFormat | null;
  evidence: Evidence;
  /** What the scan takes it for and by what; null where it found nothing. */
  why?: { code: string; text: string; by: string } | null;
  /** Why somebody should look at it again, though the scan is sure. */
  suggestions?: Suggestion[] | null;
}

/** The same name or a linked key that was judged otherwise, or something that
 *  tells about the person in the same table. */
export interface Suggestion {
  code: 'same_name' | 'linked' | 'with_person';
  text: string;
  /** The columns it is about, in the same database. */
  columns?: { table: string; column: string; class?: string | null }[];
}

export interface TableSummary {
  name: string;
  rows?: number | null;
  columns: { masked: number; review: number; clear: number };
  /** One mark per column; review marks keep their tier for the outline. */
  strip: { column: string; mark: StripMark; tier?: Tier | null }[];
}

export interface ServiceTables {
  service: string;
  label: string;
  /**
   * When the service was last scanned; null = never. Tells a scanned
   * database that holds no tables (`tables: []`) from one never scanned.
   */
  scannedAt?: string | null;
  /** Why the last scan could not read this database; null when it could. */
  scanError?: string | null;
  /** The scan history could not be read: scannedAt null means unknown. */
  scanUnknown?: boolean;
  tables: TableSummary[];
}

export type AdminAccessMode = 'none' | 'selected' | 'all';
export type GrantDuration = '1h' | '8h' | '24h' | '7d' | 'forever';

export interface AdminGrant {
  adminId: number;
  name: string;
  email: string;
  /** null = until turned off. */
  expiresAt: string | null;
}

export interface AdminRow {
  adminId: number;
  name: string;
  email: string;
  you?: boolean;
}

export interface RoleAccess {
  roleId: number;
  name: string;
  enabled: boolean;
  scope: 'all' | 'except_restricted';
  /** Masked whatever the mode is; missing on servers without it. */
  enforce?: boolean;
  /** Its AI sessions are masked whatever the mode is. */
  enforceAi?: boolean;
  /** Its settings count whatever the mode is. */
  applyAlways?: boolean;
  /** Turning masking on made this exception. */
  setByTurnOn?: boolean;
}

export interface AccessSettings {
  admins: {
    mode: AdminAccessMode;
    grants: AdminGrant[];
    /** Every admin the super admin can pick from. */
    available: AdminRow[];
  };
  ai: 'masked' | 'same_as_admins';
  roles: RoleAccess[];
  /**
   * Opaque version of these settings. PATCH sends it back; the server
   * answers 409 when someone changed access since it was read.
   */
  version?: string;
}

/**
 * PATCH /access body. `grants` is the complete desired list; a grant with a
 * duration (new, or re-timed) gets a fresh expiry from the server, one
 * without keeps the expiry it has. `roles` lists only the roles that change.
 * `version` is added by the store from the last read.
 */
export interface AccessPatch {
  admins?: {
    mode?: AdminAccessMode;
    grants?: { adminId: number; duration?: GrantDuration }[];
  };
  ai?: 'masked' | 'same_as_admins';
  roles?: {
    roleId: number;
    enabled: boolean;
    scope: RoleAccess['scope'];
    enforce?: boolean;
    setByTurnOn?: boolean;
  }[];
  version?: string;
}

export interface MaskSetting {
  class: string;
  tier: Tier;
  format: MaskFormat;
  formatsAllowed: MaskFormat[];
}

export interface DetectionRule {
  id: number;
  match: 'name' | 'value';
  pattern: string;
  class: string;
  matches: number;
  /** 'admin', or 'baseline:<id>' for a rule a Compliance baseline added. */
  source?: string;
  /**
   * A baseline rule's own name ("Medical record, patient and chart
   * numbers"), shown instead of its regex. Admin rules have none.
   */
  title?: string;
}

/** POST rule: the new rule, and whether a scan started to apply it. */
export interface CreatedRule extends DetectionRule {
  /**
   * A value rule applies at a scan: true when the server started (or
   * queued behind the running scan) the one that applies it.
   */
  scanStarted?: boolean;
}

export interface RuleTestResult {
  matches: { id: string }[];
  /** Value rules sample live under a time budget; true when it ran out. */
  partial?: boolean;
}

export type ActivityKind =
  | 'mode'
  | 'decision'
  | 'access'
  | 'scan'
  | 'blocked'
  | 'rule'
  | 'baseline'
  /** Aggregated "would mask" rows while the mode is Preview. */
  | 'preview';

export interface ActivityEvent {
  id: number;
  at: string;
  actor: string;
  kind: ActivityKind;
  text: string;
  target?: string | null;
  /** Rule events: the rule's target, so the UI reads `target` (its pattern) as a sentence. */
  match?: DetectionRule['match'];
  /** Whether it can still be taken back; missing where the server cannot. */
  undo?: { possible: boolean; needsSuperAdmin?: boolean };
  /** Everything that one press wrote, where the server keeps it together. */
  entries?: Array<{ id: number }>;
  /** How many of them; `text` says the last one, or with `saysAll` all. */
  count?: number;
  saysAll?: boolean;
  /** The id of one entry that this one took back. */
  undoes?: number | null;
  undone?: {
    at: string;
    actor: string;
    /** Why, where somebody said it. */
    note?: string | null;
    /** The change stood for a few minutes only. */
    tried?: boolean;
  } | null;
  /** One of a pair: a change that stood for a few minutes, or what took it
   *  back. */
  tried?: boolean;
}

/** One page of activity, newest first. */
export interface ActivityPage {
  events: ActivityEvent[];
  /** Older events exist beyond this page (`before` the last id). */
  hasMore: boolean;
}

export interface ActivityQuery {
  /** Only these kinds; all kinds when absent. */
  kinds?: ActivityKind[] | null;
  limit?: number;
  /** Events older than this activity id. */
  before?: number;
  /** One entry for everything that one press wrote. */
  grouped?: boolean;
}

/** A Compliance baseline as the list endpoint returns it. */
export interface BaselineSummary {
  id: string;
  name: string;
  adopted: boolean;
  /** The one this server goes by; an older one does not keep it. */
  chosen?: boolean;
  score?: { fail: number };
}

export interface Detector {
  class: string;
  detectors: string[];
}

export interface BuiltInRules {
  ruleset: string;
  version: string;
  classes: Detector[];
}
