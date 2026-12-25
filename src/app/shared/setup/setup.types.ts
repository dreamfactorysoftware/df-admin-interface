import { Params } from '@angular/router';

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
export type IdleReason = 'na' | 'needsRole' | 'dismissed' | 'unknown';

export interface PortCell {
  state: PortState;
  idle?: IdleReason;
  /** In place, but worth a look: a role that can change everything. */
  warn?: boolean;
  /** Sensitive columns, roles or keys behind the port. */
  count?: number;
  link: SetupLink;
}

/** The steps that belong to one API, in the order they build on each other. */
export const ROW_STEPS = [
  'access',
  'call',
  'limit',
  'scan',
  'mask',
  'mcp',
] as const;
export type RowStep = (typeof ROW_STEPS)[number];
export type StepState = 'done' | 'open' | 'none';

/** What masking knows about the columns of one API. */
export interface PersonalData {
  scanned: boolean;
  /** Columns that hold personal data. */
  columns: number;
  /** Columns the scan is not sure about. */
  review: number;
  /** Those that an active key can read, while masking is not on. */
  readable: number;
  masked: boolean;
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
  steps: Record<RowStep, StepState>;
  /** Active keys that reach it. */
  keys: Array<{ id: number; name: string }>;
  limits: Array<{ id?: number; rate?: number; period?: string | number }>;
  /** MCP servers that offer it. */
  agents: Array<{ id: number; name: string }>;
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

export type StepId =
  | RowStep
  | 'api'
  | 'baseline'
  | 'catalog'
  | 'agentCall'
  | 'admin'
  | 'alert'
  | 'sso';

export interface GoalStep {
  id: StepId;
  done: boolean;
  link: SetupLink;
  /** The API it is about, when there is one. */
  api?: string;
  /** Columns, for the steps about personal data. */
  count?: number;
  /** An active key reads personal data as it is. */
  urgent?: boolean;
}

/** A step put away: until a time, for good, or for everyone on the instance. */
export interface AwayStep extends GoalStep {
  until: number | 'never' | 'everyone';
}

export type GoalId = 'live' | 'protected' | 'agents' | 'team';

export interface Goal {
  id: GoalId;
  /** Done and open ones; what was put away is not counted. */
  steps: GoalStep[];
  done: number;
  finished: boolean;
}

export interface GoalState {
  goals: Goal[];
  /** The goal the next step belongs to; undefined when all are finished. */
  current?: Goal;
  next?: GoalStep;
  away: AwayStep[];
}
