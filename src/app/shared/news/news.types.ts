import { Params } from '@angular/router';

export type NewsKind =
  | 'refused'
  | 'firstCall'
  | 'changed'
  | 'deleted'
  | 'broken';

/** One sentence with the place it leads to. */
export interface NewsItem {
  id: string;
  kind: NewsKind;
  /** needs = act now, good = something worked, plain = worth knowing. */
  tone: 'needs' | 'good' | 'plain';
  text: string;
  at: Date | null;
  /** Who did it, when known. */
  by?: string;
  link?: string;
  query?: Params;
  /** Button text; "Open" when missing. */
  action?: string;
  /** One more fact, for a second line. */
  detail?: string;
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
  | 'masking';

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
  /** What was done, where the server says it in words. */
  said?: string;
  /** Like changes in a row are one line. */
  count: number;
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

/** `missing` names what could not be read, in the reader's words. */
export interface Answer<T> {
  rows: T[];
  missing: string[];
}
