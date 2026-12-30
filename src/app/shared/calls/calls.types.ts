import type { Verb } from '../access/access-rule';

export type Outcome = 'ok' | 'refused' | 'limited' | 'failed';

/** Why the server turned a call down. */
export type RefusalReason =
  | 'not_allowed'
  | 'key_off'
  | 'role_off'
  | 'no_role'
  | 'unknown_key'
  | 'old_key'
  | 'no_key'
  | 'signed_out'
  | 'bad_login'
  /** The rows depend on who calls, and nobody was signed in. */
  | 'needs_person'
  /** They depend on a value that this caller does not have. */
  | 'no_value'
  | 'other';

/** Columns by name, never a value, that say why a call found nothing. */
export interface NoRows {
  /** The filter has conditions on these, and whoever called does not get them.
   *  `*`: the filter could not be read. */
  filter?: string[];
  /** Compared with what is stored, not with what the caller sees. */
  compared?: string[];
  /** Linked records are missing, because the linking column is covered. */
  link?: Array<{ related: string; column: string }>;
}

/** One call to an API, as the server wrote it down. */
export interface Call {
  id: number;
  at: Date;
  traceId: string | null;
  appId: number | null;
  /** The key was deleted; another one can have its number now. */
  keyDeleted?: boolean;
  /** The key of one of DreamFactory's own pages. */
  builtIn?: boolean;
  /** Name of the key or person at the time of the call. */
  caller: string | null;
  userId: number | null;
  user: string | null;
  agent: string | null;
  /** The agent behind the call, also one that uses the key of an app. Older
   *  servers do not say. */
  byAgent?: string | null;
  roleId: number | null;
  role: string | null;
  service: string;
  resource: string | null;
  table: string | null;
  verb: Verb;
  status: number;
  outcome: Outcome;
  reason: RefusalReason | null;
  error: string | null;
  rows: number | null;
  /** Covered columns that kept records away. Null: nothing to say, or not
   *  known. Missing on older servers. */
  noRows?: NoRows | null;
  durationMs: number | null;
  /** Fields and conditions without their values. */
  query: string | null;
  clientIp: string | null;
  /** Made by this interface, to show or try something. */
  console: boolean;
  /** An empty write, sent to see whether one is let through. */
  writeCheck?: 'allowed' | 'refused' | null;
  /** Read by a page for itself; nobody asked for it. */
  lookup?: boolean;
  /** One line stands for an unknown number of such calls. */
  sampled?: boolean;
  /** What the role did not cover. With related records it can be another
   *  table than the one that was called. */
  refusedService?: string | null;
  refusedTable?: string | null;
  /** Personal columns in the answer, by name; null where nobody looked. */
  maskedFields?: string[] | null;
  realFields?: string[] | null;
  /** Those of `maskedFields` of which nothing went out. Missing: the server
   *  does not tell them apart. */
  noneFields?: string[] | null;
  /** The tool read the rows to calculate; the agent did not ask for them. */
  byTool?: boolean;
  /** The MCP tool that made the call. */
  tool: { name: string; server: string; client: string | null } | null;
}

/** One tool an agent called, with the calls it led to. */
export interface ToolCall {
  id: number;
  at: Date;
  traceId: string | null;
  /** Sent from these pages; missing on older servers. */
  console?: boolean;
  tool: string;
  server: string;
  appId: number | null;
  caller: string | null;
  roleId: number | null;
  role: string | null;
  client: string | null;
  /** Like `query` of a data call: "fields=id; filter=member_id = ?". Missing
   *  on older servers and on calls from before. */
  asked?: string | null;
  outcome: Outcome;
  error: string | null;
  durationMs: number | null;
  calls: Array<
    Pick<
      Call,
      | 'service'
      | 'table'
      | 'verb'
      | 'status'
      | 'outcome'
      | 'rows'
      | 'query'
      | 'byTool'
      | 'noRows'
    >
  >;
}

/** What one key did with one table and one method. */
export interface Used {
  appId: number | null;
  /** The key was deleted; another one can have its number now. */
  keyDeleted?: boolean;
  /** The key of one of DreamFactory's own pages. */
  builtIn?: boolean;
  /** The person, for a call without a key. */
  userId?: number | null;
  caller: string | null;
  roleId: number | null;
  service: string;
  table: string | null;
  verb: Verb;
  ok: number;
  refused: number;
  limited: number;
  failed: number;
  rows: number;
  /** Tests from this interface, in none of the numbers above; filled in by
   *  DfCallCountsService. */
  tests?: number;
  /** What the server adds up as tests. It holds what signed-in people did here
   *  as well, so it only says whether a key was tested. */
  tried?: number;
  /** The entry is one test: how it ended, and when. */
  test?: {
    ending: Outcome;
    at: Date;
  };
  firstAt?: Date | null;
  /** The last call of any outcome. */
  lastAt: Date | null;
  lastRefusedAt?: Date | null;
  lastReason?: RefusalReason | null;
  lastRefusedService?: string | null;
  lastRefusedTable?: string | null;
}

/** Calls from one address; `calls` holds the `tests`. */
export interface AddressUse {
  address: string;
  calls: number;
  tests: number;
  lastAt: Date | null;
}

export interface Summary extends Recorded {
  rows: Used[];
  /** The server left out the quietest ones. */
  truncated: boolean;
}

/** From when on something is known. Null when the server did not say. */
export interface Recorded {
  since?: Date | null;
  /** Refused calls may be known for a shorter time than answered ones. */
  refusedSince?: Date | null;
  /** From when on it is written down which personal fields an answer held;
   *  undefined on a server that cannot filter by them. */
  fieldsSince?: Date | null;
  /** Kept for so many days; 0 = without end. */
  retentionDays?: number | null;
  /** The setting of the server that says so. */
  retentionSetting?: string | null;
  /** What this server can be asked for; missing on an older one. */
  views?: string[];
}

/** `any`: masked or real; `not_known`: nobody looked at that answer. */
export type PersonalIn = 'any' | 'real' | 'masked' | 'none' | 'not_known';

export interface CallFilter {
  /** 0: without a key. */
  appId?: number;
  userId?: number;
  roleId?: number;
  service?: string;
  table?: string;
  verb?: string;
  outcome?: Outcome[];
  traceId?: string;
  /** Not every server filters by it; the list sorts the others out. */
  clientIp?: string;
  since?: Date;
  until?: Date;
  /** Calls older than this one. */
  before?: number;
  limit?: number;
  console?: boolean;
  lookup?: boolean;
  /** Through an MCP server, or with the key of an agent. */
  agents?: boolean;
  /** How personal fields were in the answers. */
  personal?: PersonalIn;
  /** Answers that held this column; needs `service` and `table`. */
  column?: string;
  /** False: without tests that only asked whether a write is allowed. */
  writeCheck?: boolean;
  /** Only by administrators, or without them. */
  admins?: boolean;
  /** Calls of a second or more, the longest first and one page of them. Only
   *  where `Recorded.views` has `log`: an older server gives every call. */
  slow?: boolean;
  /** Also how many there are of each outcome, see Page.counts. */
  counts?: boolean;
}

/** Why the log of the server has lines of a call, or none. */
export type LogState =
  | 'found'
  | 'none'
  | 'not_recorded'
  | 'not_marked'
  | 'too_old'
  | 'elsewhere';

/** What one call wrote into the log of the server, oldest line first. */
export interface CallLog {
  state: LogState;
  lines: Array<{ at: Date | null; level: string; message: string }>;
  /** Place of the first error in `lines`. */
  firstError: number | null;
  /** There are more lines than these. */
  more: boolean;
  /** The file they are in. */
  file: string | null;
  traceId: string | null;
}

/** `calls` holds the `tests`; `sampled`: not every one was written down. */
export interface Tally {
  calls: number;
  tests: number;
  sampled: boolean;
  /** Of newer servers: calls noted once a minute, so there may be more. */
  sampledCalls?: number;
  /** Tests that only asked whether a write is allowed. */
  writeChecks?: number;
}

/** Refused calls of one caller to one place, for one reason. */
export interface Refusal {
  appId: number | null;
  userId: number | null;
  caller: string | null;
  /** The agent behind the last of them. */
  lastByAgent?: string | null;
  roleId: number | null;
  role: string | null;
  verb: Verb;
  write: boolean;
  service: string;
  table: string | null;
  reason: RefusalReason | null;
  refusedService?: string | null;
  refusedTable?: string | null;
  calls: number;
  tests: number;
  lastId: number;
  lastAt: Date | null;
  sampled: boolean;
}

export interface ChangeFilter {
  /** Also what other records know of the time before, see Page.older. */
  older?: boolean;
  type?: string;
  recordId?: number | string;
  actorId?: number;
  action?: string;
  since?: Date;
  until?: Date;
  before?: number;
  limit?: number;
}

export interface Page<T> extends Recorded {
  rows: T[];
  /** Ask with this to get the next older ones; null at the end. */
  before: number | null;
  /** Whatever outcome the list was asked for; missing on an older server. */
  counts?: Record<Outcome | 'all', Tally>;
  /** Real calls and tests, whichever of them the list was asked for; missing
   *  on an older server. */
  totals?: Partial<Record<'real' | 'test' | 'read', { all: number }>>;
  /** What other records tell of the time before the log began, and whether
   *  there is more of it. */
  older?: { rows: T[]; more: boolean };
  /** What was refused, writes first. */
  refusals?: Refusal[];
  /** What other records know of the time before a log of changes. */
  beforeSince?: Array<LoggedChange['action']>;
}

/** Of a `secret` the values are never known. */
export interface FieldChange {
  field: string;
  secret?: boolean;
  /** Of a long text only the number of lines before and after is kept. */
  lines?: boolean;
  /** A number, or for the format of a column its path service.table.column. */
  id?: number | string;
  old?: unknown;
  new?: unknown;
  /** What a number stood for at the time. */
  oldName?: string | null;
  newName?: string | null;
}

/** Whether a change can still be taken back. */
export interface CanUndo {
  possible: boolean;
  needsSuperAdmin?: boolean;
  reason?:
    | 'not_kept'
    | 'changed_since'
    | 'gone'
    | 'taken_back'
    | 'in_use'
    | 'cost_not_acknowledged'
    | null;
  /** Made by the press, and deleted again with it. */
  removes?: Array<{ type: string; recordId: number | string; name: string }>;
}

/** Who took it back, and when. */
export interface Undone {
  /** Null where several entries did it together. */
  id: number | null;
  at: Date;
  actorId: number | null;
  actor: string | null;
  /** Why, as whoever did it wrote. */
  note?: string | null;
}

/** Where a change was made; null where that was not recorded. */
export type Origin =
  | 'interface'
  | 'api'
  | 'command_line'
  | 'scan'
  | 'link'
  /** With the administration tools of an AI client, for whoever signed in. */
  | 'ai_client'
  /** By the server: every other personal column of the caller is covered. */
  | 'others_covered';

export interface LoggedChange {
  /** Below zero for what is only known from another record. */
  id: number;
  at: Date;
  batch: string | null;
  /** The same for all that one press changed. */
  actionId?: string | null;
  actorId: number | null;
  actor: string | null;
  /** The key it was done with, `console` for the command line, or `scan` for
   *  what a scan set that the actor had started. */
  via: string | null;
  type: string;
  recordId: number | string | null;
  name: string;
  action: 'created' | 'changed' | 'deleted';
  changes: FieldChange[];
  /** What the person wrote beside it. */
  note?: string | null;
  /** Known from the record itself or from an alert, not from the log. */
  source?: 'record' | 'alert_log';
  /** Missing where the server cannot take a change back. */
  undo?: CanUndo;
  origin?: Origin | null;
  /** What an AI client calls itself. */
  client?: string | null;
  /** The entry that this one took back. */
  undoes?: number | null;
  undone?: Undone | null;
}

/** All that one press changed. An older server knows single changes only; each
 *  of them is a press of its own there. */
export interface Press extends Pick<
  LoggedChange,
  | 'id'
  | 'at'
  | 'actorId'
  | 'actor'
  | 'via'
  | 'note'
  | 'source'
  | 'undo'
  | 'origin'
  | 'client'
  | 'undoes'
  | 'undone'
> {
  /** Goes with every write of the press. */
  actionId?: string | null;
  entries: LoggedChange[];
}
