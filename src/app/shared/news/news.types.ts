import { Params } from '@angular/router';

export type NewsKind =
  | 'refused'
  | 'failed'
  /** An alert did not go out, or an agent waits for an answer. */
  | 'asks'
  /** A stopped or replaced key that is still being used. */
  | 'stopped'
  | 'changed'
  | 'deleted';

/** One sentence with the place it leads to. */
export interface NewsItem {
  id: string;
  kind: NewsKind;
  /** needs = act now, plain = worth knowing. */
  tone: 'needs' | 'plain';
  text: string;
  at: Date | null;
  /** Who did it, when known. */
  by?: string;
  /** The reader did it. */
  own?: boolean;
  link?: string;
  query?: Params;
  /** Button text; "Open" when missing. */
  action?: string;
  /** One more fact, for a second line. */
  detail?: string;
  /** Why, as the key of a text: what a database says is not for a headline. */
  reason?: string;
  /** Before all others: without it the rest would not be told. */
  first?: boolean;
}

export interface News {
  /** In the order to read them. */
  items: NewsItem[];
  /** Calls are only known from here on; null = for the whole time. */
  callsSince: Date | null;
  /** The same for changes, where the server has a log of them. */
  changesSince?: Date | null;
  /** Whether the server writes down single calls. */
  recorded: boolean;
}

/** The kinds of records whose changes are known. */
export type RecordType =
  | 'api'
  | 'role'
  | 'key'
  | 'limit'
  | 'user'
  | 'admin'
  | 'script'
  | 'task'
  | 'cors'
  | 'lookup'
  | 'template'
  | 'agent'
  | 'masking'
  | 'mcp'
  | 'setting'
  | 'alert_channel'
  | 'alert_rule';

export type ChangeAction = 'created' | 'changed' | 'deleted';

export interface Change {
  id: string;
  type: RecordType;
  action: ChangeAction;
  /** What people call it: a label, where there is one. */
  name: string;
  /** The name the server matches records by. */
  key: string;
  at: Date;
  /** Null when the server did not note it. */
  by: Person | null;
  link: string | null;
  /** Old and new values, or what a role reached at that moment. */
  details: string[];
  /** Not made on these pages: "over the API", "from the command line". */
  elsewhere?: string;
  /** What was done, where the server says it in words. */
  said?: string;
  /** The key got a new value, so the old one ended. */
  replaced?: boolean;
  /** Not the key but a one-time link to it: made, opened or ended. */
  linkState?: string;
  /** Like changes in a row are one line. */
  count: number;
  /** The same for all that one press changed. */
  press?: string;
}

/** `ref` is an e-mail address or a key name. */
export interface Person {
  ref: string;
  name: string;
}

/** One key and what it did. */
export interface KeyUse {
  id: number;
  name: string;
  active: boolean;
  roleActive: boolean;
  createdAt: Date | null;
  /** Made by the installer, for this interface and its helpers. */
  builtIn: boolean;
  lastUsedAt: Date | null;
  lastService: string | null;
  lastStatus: number | null;
  lastDeniedAt: Date | null;
  /** Refused again after it was stopped. */
  calledWhileStopped: boolean;
  /** Refused, and neither the key nor its role changed since. */
  refusalOpen: boolean;
  /** Calls in 30 days; null when the server does not count them. */
  calls: number | null;
  services: Array<{ service: string; label: string; requests: number }>;
  /** The same without the calls made from this interface. */
  others: {
    lastUsedAt: Date | null;
    lastDeniedAt: Date | null;
    calls: number | null;
  };
}

/** Calls of one API, oldest day first. */
export interface ApiUse {
  name: string;
  label: string;
  link: string | null;
  days: number[];
  /** All of them; the two below are among them. */
  calls: number;
  /** Answered with 401 or 403. */
  refused: number;
  /** Every other answer from 400 up. */
  errors: number;
}

/** `counted` is false where the server keeps no statistics. */
export interface ApiAnswer extends Answer<ApiUse> {
  dates: Date[];
  counted: boolean;
}

/** `since`: the log that they are from begins later than was asked. */
export interface ChangeAnswer extends Answer<Change> {
  since?: Date | null;
}

/** `missing` names what could not be read, in the reader's words. */
export interface Answer<T> {
  rows: T[];
  missing: string[];
}
