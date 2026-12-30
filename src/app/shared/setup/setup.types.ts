import { Params } from '@angular/router';
import type { StateLine } from '../access/values-state';

/**
 * ok = in place, open = still to do, idle = nothing to do here (does not apply
 * to this API, waits on an earlier step, or was marked "not needed").
 */
export type PortState = 'ok' | 'open' | 'idle';

/** The per-API columns, in the order the steps build on each other. */
export const API_PORTS = [
  'call',
  'role',
  'key',
  'limit',
  'mask',
  'mcp',
] as const;
export type ApiPort = (typeof API_PORTS)[number];

/** Set up once for the whole instance. */
export const PLATFORM_PORTS = [
  'baseline',
  'sso',
  'admin',
  'ai',
  'catalog',
  'alert',
  'script',
  'task',
  'aauth',
] as const;
export type PlatformPort = (typeof PLATFORM_PORTS)[number];

export type SetupId = 'api' | ApiPort | PlatformPort;

export interface SetupLink {
  path: string;
  query?: Params;
}

/** Why there is nothing to do; agents read these words. */
export type IdleReason =
  | 'na'
  | 'needsRole'
  | 'dismissed'
  | 'decided'
  | 'unknown';

export interface PortCell {
  state: PortState;
  idle?: IdleReason;
  /** In place, but worth a look: a role that can change everything. */
  warn?: boolean;
  /** Sensitive columns, roles or keys behind the port. */
  count?: number;
  link: SetupLink;
}

/** What masking knows about the columns of one API. */
export interface PersonalData {
  scanned: boolean;
  /** Columns that hold personal data. */
  columns: number;
  /** Columns somebody has to decide about. */
  review: number;
  /** There are more, and their number is not known here. */
  reviewCut?: boolean;
  /** Those known to be personal that somebody besides the admins gets as they
   *  are stored. */
  readable: number;
  /** Those of them that nobody opened on purpose. */
  undecided: number;
  /** The others: "api.table.column". */
  onPurpose: string[];
  /** Keys, agents and people that read some of them. */
  readers: number;
  /** Whoever reads it gets it masked, administrators aside. */
  masked: boolean;
  /** What they get, in one line. */
  line: StateLine;
}

export interface ApiRow {
  id: number;
  name: string;
  label: string;
  type: string;
  /** "PostgreSQL" for pgsql. */
  typeLabel: string;
  link: string;
  ports: Record<ApiPort, PortCell>;
  open: number;
  /** Active keys that reach it. */
  keys: Array<{ id: number; name: string }>;
  limits: Array<{ id?: number; rate?: number; period?: string | number }>;
  /** Keys with a limit; missing where one counts for every caller. */
  limitedKeys?: number;
  /** MCP servers that offer it. */
  agents: Array<{ name: string; path: string }>;
  /** Missing when masking does not cover it or could not be read. */
  personal?: PersonalData;
}

export interface SetupItem {
  id: SetupId;
  state: PortState;
  /** The licence or build does not include it. Never counted. */
  locked: boolean;
  dismissed: boolean;
  /** Per-API items: how many APIs have it, out of how many it applies to. */
  done?: number;
  of?: number;
  link: SetupLink;
  /** Per-API items: the first API that still needs it. */
  api?: string;
  count?: number;
  /** Nothing of the kind exists yet, whatever it would apply to. */
  none?: boolean;
}

export interface SetupState {
  rows: ApiRow[];
  /** Items this person can see and act on, in recommended order. */
  items: SetupItem[];
  done: number;
  total: number;
  /** The first open item, or undefined when everything is in place. */
  next?: SetupItem;
}

/** A check of the baseline somebody follows, as the Compliance page has it. */
export interface FollowedCheck {
  id: string;
  title: string;
  state: 'pass' | 'fail' | 'inactive' | 'empty';
}
