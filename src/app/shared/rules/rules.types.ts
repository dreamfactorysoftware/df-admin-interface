/** What the table of Rules, a draft, a caller's page and a printed sheet say
 *  about who gets what. Two sources fill it: the server's own sheet, or the
 *  roles where the server has none. Nobody downstream can tell them apart but
 *  by what is null. */

export type Verb = 'read' | 'create' | 'change' | 'delete';
export const VERBS: readonly Verb[] = ['read', 'create', 'change', 'delete'];

/** A kind of personal data, by its name on the server: `email`. */
export type Kind = string;
/** How a covered value arrives: `last4`, `year`. Null: as black. */
export type Style = string | null;

export interface Column {
  table: string;
  column: string;
}

/** The number of a record with its kind in front: key:12, agent:5, chat:12,
 *  person:9:4 (person 9 with role 4). */
export interface CallerRef {
  id: string;
  name: string;
}

export type CallerKind = 'key' | 'agent' | 'chat' | 'person';

export interface Owner {
  contactId: number | null;
  name: string;
  deputy: string | null;
}

export interface Caller extends CallerRef {
  kind: CallerKind;
  /** Of the key, the agent or the person. */
  recordId: number;
  role: number;
  on: boolean;
  /** On, with a role that is on. */
  works: boolean;
  /** MCP servers that let this key in. */
  through: string[];
  /** Null: nobody is entered. Undefined: this server keeps no owners. */
  owner?: Owner | null;
  madeAt: Date | null;
}

export interface Role {
  id: number;
  name: string;
  on: boolean;
  /** Equal for roles with equal rights. */
  rights: string;
  callers: Caller[];
}

export interface Api {
  id: number;
  /** In its address. */
  name: string;
  label: string;
  type: string;
  /** `tables`: a database. `whole`: a script, a remote service, files, mail:
   *  one line, and no word about tables. */
  kind: 'tables' | 'whole';
  on: boolean;
  /** Null while nobody has read the list. */
  tables: number | null;
  /** Reading its rows can cost money. Missing where the server does not say. */
  charged?: boolean;
}

export interface Admin {
  id: number;
  name: string;
  you: boolean;
  /** With a role of their own that narrows them. */
  limited: boolean;
}

export interface Hidden {
  apis: number;
  roles: number;
  callers: number;
}

/** Everything but the rights themselves. */
export interface Sheet {
  apis: Api[];
  roles: Role[];
  /** Empty where only their number is known. */
  admins: Admin[];
  /** Null where it is not known either. */
  adminCount: number | null;
  /** Keys without a role, which can do nothing. */
  withoutRole: number;
  /** What this person may not see: counted, never named. */
  hidden: Hidden;
}

/** What a role may do with one table, or with an API that has none. */
export interface Reach {
  verbs: readonly Verb[];
  /** Conditions leave only some rows. */
  filtered: boolean;
}

/** How many procedures and functions somebody may call. Without a number where
 *  a line is about all of them, or where only the number of lines is known. */
export type Runs = number | 'procedures' | 'functions' | 'both' | 'some';

/** The same for all tables of an API together. */
export interface Span {
  /** Tables of the API; null while the list is not read. */
  of: number | null;
  /** So many tables; `all` where that is all one can say without the list. */
  counts: Record<Verb, number | 'all'>;
  filtered: number;
  /** Procedures and functions it may call. */
  other: Runs;
  /** The tables it reads, where they are few and known by name. */
  names: string[] | null;
}

/** Who may do what. Filled by the server's sheet or worked out from roles. */
export interface Rights {
  reach(role: number, api: Api, table: string | null): Reach;
  span(role: number, api: Api): Span | null;
}

/** Somebody said that these real values are wanted. */
export interface Yes {
  id: number;
  kind: Kind;
  by: string;
  on: Date | null;
  until: Date | null;
}

export interface Values {
  /** Personal data that arrives as it is stored. */
  real: Kind[];
  covered: Array<{ kind: Kind; style: Style }>;
  /** Nobody has decided whether these are personal, and they arrive as stored. */
  open: Column[];
  /** The same, and they arrive empty until somebody decides. */
  held: Column[];
  /** Somebody chose that this caller gets nothing of them. */
  left?: Column[];
  yes: Yes[];
  /** False where the server keeps no reasons: then nothing is missing. */
  reasons: boolean;
  /** Whether the person looking gets real values too. */
  shownToYou: boolean;
}

export interface Limit {
  rate: number;
  /** minute, hour, day, 7-day, 30-day */
  period: string;
  /** For calls with this verb only: `GET`. */
  verb?: string;
  /** Other limits that hold beside it. */
  more?: readonly Limit[];
}

export interface Calls {
  read: number;
  written: number;
  refused: number;
  failed: number;
  lastAt: Date | null;
}

/** Really called, not worked out. */
export interface Proof {
  at: string;
  /** `as-said`: also a refusal that was expected. `broken`: no answer, or a
   *  refusal of what is allowed. `not-refused`: got what it may not have. */
  result: 'as-said' | 'broken' | 'not-refused';
}

/**
 * One cell: a role and a table, or a role and a whole API (`table` null).
 * Everything hangs on the role, so two callers of one role never differ.
 */
export interface Rule {
  role: number;
  /** The id of whom a setting belongs to: role:4, or
   *  role:4:ai where AI sessions get other values than the keys of the role. */
  who: string;
  callers: CallerRef[];
  api: number;
  table: string | null;
  verbs: readonly Verb[];
  rows: 'all' | 'filtered';
  /** Null for one table, and for an API without tables. */
  span: Span | null;
  /** Null: not known here, without masking or for a limited administrator. */
  values: Values | null;
  /** One count for all callers of the role. */
  limit: Limit | null;
  /** The last seven days. Null: not counted here. */
  calls7: Calls | null;
  /** Null: worked out. */
  proof: Proof | null;
}

/** Tables of an API, as far as they are read. */
export interface Tables {
  state: 'unread' | 'reading' | 'ready' | 'failed';
  names: readonly string[];
}

/** What can be missing while the rest stands. */
export type Part =
  | 'rights'
  | 'values'
  | 'calls'
  | 'tries'
  | 'limits'
  | 'people'
  | 'admins';

export type State = 'loading' | 'ready' | 'partly' | 'failed';
