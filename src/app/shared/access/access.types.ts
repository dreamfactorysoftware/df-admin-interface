import { AccessRow } from './access-rule';

/** One key with everything a page needs to say about it. */
export interface Caller {
  keyId: number;
  name: string;
  apiKey: string;
  active: boolean;
  roleId: number | null;
  roleName: string | null;
  roleActive: boolean;
  rows: AccessRow[];
  /** Calls in 30 days; null when the instance does not count them. */
  calls: number | null;
  lastUsedAt: Date | null;
  lastDeniedAt: Date | null;
  lastService: string | null;
  neverUsed: boolean;
  topServices: Array<{ service: string; requests: number }>;
  /** HTTP status of the call at `lastUsedAt`. */
  lastStatus?: number | null;
  /** False when the role could not be read, so empty `rows` say nothing. */
  accessKnown?: boolean;
  /** False when nothing is known about calls: not the same as never used. */
  usageKnown?: boolean;
}

export interface GiveAccessData {
  serviceId: number;
  serviceName: string;
  serviceLabel: string;
  /** Empty stands for a database. */
  serviceType: string;
  /** The table somebody was looking at; it comes ticked. */
  table?: string;
  /** Opens on this choice. */
  who?: 'app' | 'agent';
}

export interface GiveAccessResult {
  keyId: number;
  apiKey: string;
  keyName: string;
  roleId: number;
}
