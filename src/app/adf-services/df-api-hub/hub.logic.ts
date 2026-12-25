import { reachableTables } from 'src/app/shared/access/access-rule';
import { Caller } from 'src/app/shared/access/access.types';
import { TranslatableText } from 'src/app/shared/utilities/access-usage';

const text = (
  key: string,
  params?: TranslatableText['params']
): TranslatableText => ({ key: `services.hub.${key}`, params });

/* ---- when ---- */

const DAY_MS = 86_400_000;
const CLOCK = new Intl.DateTimeFormat('en-US', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const DATE = new Intl.DateTimeFormat('en-US', {
  day: 'numeric',
  month: 'short',
});
const DATE_AND_YEAR = new Intl.DateTimeFormat('en-US', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

/** "today 14:02", "yesterday 09:12", "Dec 3", "Dec 3, 2025" */
export function describeWhen(date: Date, now = new Date()): TranslatableText {
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  const days = Math.round(
    (midnight - new Date(date).setHours(0, 0, 0, 0)) / DAY_MS
  );
  if (days <= 0) return text('when.today', { time: CLOCK.format(date) });
  if (days === 1) return text('when.yesterday', { time: CLOCK.format(date) });
  const sameYear = date.getFullYear() === now.getFullYear();
  return text('when.on', {
    date: (sameYear ? DATE : DATE_AND_YEAR).format(date),
  });
}

/* ---- rate limits ---- */

export interface LimitRecord {
  id: number;
  type: string;
  rate: number;
  period: string;
  isActive: boolean;
  serviceId: number | null;
  roleId: number | null;
}

const SECONDS: Record<string, number> = {
  minute: 60,
  hour: 3600,
  day: 86400,
  '7-day': 604800,
  '30-day': 2592000,
};
const FOR_ALL = ['instance', 'instance.each_user'];
const FOR_SERVICE = ['instance.service', 'instance.each_user.service'];

/**
 * The limit that a call to this API meets first. Limits on one path or for one
 * user hold only for some calls, so they are not named here.
 */
export function limitOn(
  limits: LimitRecord[],
  serviceId: number,
  roleId?: number | null
): LimitRecord | null {
  const perSecond = (limit: LimitRecord) =>
    limit.rate / (SECONDS[limit.period] ?? 60);
  return (
    limits
      .filter(
        limit =>
          limit.isActive !== false &&
          (FOR_ALL.includes(limit.type) ||
            (FOR_SERVICE.includes(limit.type) &&
              limit.serviceId === serviceId) ||
            (limit.type === 'instance.role' &&
              !!roleId &&
              limit.roleId === roleId))
      )
      .sort((a, b) => perSecond(a) - perSecond(b))[0] ?? null
  );
}

export function describeLimit(limit: LimitRecord): TranslatableText {
  const period = limit.period in SECONDS ? limit.period : 'minute';
  return text(`limit.${period}`, { rate: limit.rate });
}

/* ---- what a key did ---- */

/** ok = calls it, warn = waiting for its first call, open = refused,
 *  idle = stopped or not known. */
export type Light = 'ok' | 'warn' | 'open' | 'idle';

export interface Use {
  light: Light;
  /** Translated one after the other, with a comma between them. */
  texts: TranslatableText[];
}

/** The usage report names only the busiest APIs of a key. */
const TOP_SERVICES = 3;

export function describeUse(caller: Caller, service: string): Use {
  if (!caller.active) return { light: 'idle', texts: [text('use.stopped')] };
  if (!caller.roleActive)
    return { light: 'idle', texts: [text('use.roleOff')] };
  const { lastDeniedAt, lastUsedAt } = caller;
  if (lastDeniedAt && lastDeniedAt > (lastUsedAt ?? new Date(0))) {
    return {
      light: 'open',
      texts: [text('use.refused'), describeWhen(lastDeniedAt)],
    };
  }
  if (caller.usageKnown === false) return { light: 'idle', texts: [] };
  const here = caller.topServices.find(top => top.service === service);
  if (here?.requests) {
    return {
      light: 'ok',
      texts: [
        text(here.requests === 1 ? 'use.call' : 'use.calls', {
          count: here.requests,
        }),
        ...(lastUsedAt && caller.lastService === service
          ? [describeWhen(lastUsedAt)]
          : []),
      ],
    };
  }
  if (caller.lastService === service && lastUsedAt) {
    return {
      light: 'ok',
      texts: [text('use.last'), describeWhen(lastUsedAt)],
    };
  }
  // A key without calls in the report may still have some here.
  const unknown =
    !caller.neverUsed &&
    (caller.calls === null || caller.topServices.length >= TOP_SERVICES);
  return unknown
    ? { light: 'idle', texts: [] }
    : { light: 'warn', texts: [text('use.waiting')] };
}

/* ---- personal data ---- */

export interface ScannedTable {
  name: string;
  columns?: { masked?: number };
}

export interface MaskingFacts {
  mode: string;
  scannedAt: string | null;
  scanError: string | null;
  tables: ScannedTable[];
}

export interface PersonalData {
  state: 'notScanned' | 'failed' | 'none' | 'masked' | 'open';
  columns: number;
  /** Active keys that read such columns unmasked, by name. */
  readers: string[];
}

export function personalData(
  facts: MaskingFacts,
  callers: Caller[],
  service: string
): PersonalData {
  const withData = facts.tables.filter(table => table.columns?.masked);
  const count = (tables: ScannedTable[]) =>
    tables.reduce((sum, table) => sum + (table.columns?.masked ?? 0), 0);
  const columns = count(withData);
  if (!facts.scannedAt) {
    const state = facts.scanError ? 'failed' : 'notScanned';
    return { state, columns: 0, readers: [] };
  }
  if (!columns) return { state: 'none', columns, readers: [] };
  if (facts.mode === 'on') return { state: 'masked', columns, readers: [] };
  const names = withData.map(table => table.name);
  const seen = new Set<string>();
  const readers = callers.filter(caller => {
    if (!caller.active || !caller.roleActive) return false;
    const tables = reachableTables(caller.rows, service, names);
    tables.forEach(table => seen.add(table));
    return tables.length > 0;
  });
  return {
    state: 'open',
    // Only what a key reads, as long as one does.
    columns: readers.length
      ? count(withData.filter(table => seen.has(table.name)))
      : columns,
    readers: readers.map(caller => caller.name),
  };
}
