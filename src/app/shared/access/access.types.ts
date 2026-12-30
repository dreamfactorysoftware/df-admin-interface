import { AccessRow } from './access-rule';

/** One key with everything a page needs to say about it. */
export interface Caller {
  keyId: number;
  name: string;
  /** The key was made with this agent, and has its name. */
  agentId?: number;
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
  /** What somebody wrote about the key, or what it was made for. */
  description?: string | null;
  /** The same for its role. */
  roleDescription?: string | null;
  topServices: Array<{ service: string; requests: number }>;
  /** HTTP status of the call at `lastUsedAt`. */
  lastStatus?: number | null;
  createdAt?: Date | null;
  /** The key, and its role, were last saved. */
  changedAt?: Date | null;
  roleChangedAt?: Date | null;
  /** False when the role could not be read, so empty `rows` say nothing. */
  accessKnown?: boolean;
  /** False when nothing is known about calls: not the same as never used. */
  usageKnown?: boolean;
  /** Rate limits on its role. Missing when they could not be read. */
  limits?: Array<{ rate: number; period: string }>;
}

export interface GiveAccessData {
  serviceId: number;
  serviceName: string;
  serviceLabel: string;
  /** Empty stands for a database. */
  serviceType: string;
  /** The table somebody was looking at; it comes ticked for sample data. */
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
