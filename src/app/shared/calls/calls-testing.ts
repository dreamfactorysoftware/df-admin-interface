import type { Caller } from '../access/access.types';
import type { Call, LoggedChange } from './calls.types';
import { DfCallsService } from './df-calls.service';

/** One call as the service hands it on; only for tests. */
export function aCall(extra: Partial<Call> = {}): Call {
  return {
    id: 1,
    at: new Date(2026, 11, 25, 14, 0),
    traceId: '7f3a9c21',
    appId: 4,
    caller: 'Claims dashboard',
    userId: null,
    user: null,
    agent: null,
    roleId: 7,
    role: 'Claims analyst',
    service: 'claims',
    resource: '_table/ssn_vault',
    table: 'ssn_vault',
    verb: 'GET',
    status: 401,
    outcome: 'refused',
    reason: 'not_allowed',
    error: null,
    rows: null,
    durationMs: 12,
    query: 'fields=ssn; limit=10',
    clientIp: '10.0.0.4',
    console: false,
    tool: null,
    ...extra,
  };
}

export function aCaller(extra: Partial<Caller> = {}): Caller {
  return {
    keyId: 4,
    name: 'Claims dashboard',
    apiKey: 'k',
    active: true,
    roleId: 7,
    roleName: 'Claims analyst',
    roleActive: true,
    rows: [
      {
        service: 'claims',
        component: '_table/members/*',
        verbMask: 1,
        requestorMask: 3,
      },
    ],
    calls: 3,
    lastUsedAt: null,
    lastDeniedAt: null,
    lastService: null,
    neverUsed: false,
    topServices: [],
    accessKnown: true,
    ...extra,
  };
}

export function aChange(extra: Partial<LoggedChange> = {}): LoggedChange {
  return {
    id: 88,
    at: new Date(2026, 11, 25, 10, 6),
    batch: 'b',
    actorId: 1,
    actor: 'Rob Patel',
    via: null,
    type: 'role',
    recordId: 7,
    name: 'Claims analyst',
    action: 'changed',
    changes: [],
    ...extra,
  };
}

/** A server without a history: a page writes back itself what was. */
export const NO_HISTORY = {
  provide: DfCallsService,
  useValue: {
    takeBack: <T>(_press: unknown, _types: unknown, otherwise: () => T) =>
      otherwise(),
  },
};
