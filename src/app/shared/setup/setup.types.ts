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

/** Why a port is idle; an i18n key under setup.idle. */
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
