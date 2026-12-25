import { AccessRow, VERB, canCall } from 'src/app/shared/access/access-rule';

/** What decides how a key is doing. Dates are null when nobody knows. */
export interface KeyFacts {
  active: boolean;
  roleId: number | null;
  roleActive: boolean;
  usageKnown: boolean;
  lastUsedAt: Date | null;
  lastDeniedAt: Date | null;
  /** The key itself was last saved. */
  changedAt: Date | null;
  /** Its role was last saved. */
  roleChangedAt: Date | null;
  /** When a check of this console was last refused. */
  ownRefusalAt: Date | null;
}

export type KeyWord =
  | 'working'
  | 'waiting'
  | 'refused'
  | 'stopped'
  | 'stoppedCalled'
  | 'roleOff'
  | 'noRole';

export interface KeyState {
  word: KeyWord;
  /** See `.port` in _base.scss. */
  light: 'ok' | 'warn' | 'open' | 'idle';
}

const RECENT_MS = 7 * 24 * 60 * 60 * 1000;
/** The check after stopping is recorded as a refusal like any other. */
const OWN_MS = 10_000;

export const isOwnRefusal = (at: Date, own: Date): boolean =>
  Math.abs(at.getTime() - own.getTime()) < OWN_MS;

/** A call was refused lately, and nothing was changed since that would let it
 *  through. The same rule as in the sidebar and the news. */
export function refusalOpen(key: KeyFacts, now: number): boolean {
  const denied = key.lastDeniedAt?.getTime() ?? 0;
  // The keys the console itself uses have no role.
  if (!key.roleId || !denied || now - denied >= RECENT_MS) return false;
  if (key.ownRefusalAt && isOwnRefusal(new Date(denied), key.ownRefusalAt)) {
    return false;
  }
  const changed = key.changedAt?.getTime() ?? 0;
  return key.active
    ? denied > changed && denied > (key.roleChangedAt?.getTime() ?? 0)
    : denied > changed + OWN_MS;
}

export function keyState(key: KeyFacts, now: number): KeyState {
  const refused = refusalOpen(key, now);
  if (!key.active) {
    return refused
      ? { word: 'stoppedCalled', light: 'open' }
      : { word: 'stopped', light: 'idle' };
  }
  if (!key.roleId) return { word: 'noRole', light: 'idle' };
  if (!key.roleActive) {
    return { word: 'roleOff', light: refused ? 'open' : 'idle' };
  }
  if (refused) return { word: 'refused', light: 'open' };
  return key.usageKnown && !key.lastUsedAt
    ? { word: 'waiting', light: 'warn' }
    : { word: 'working', light: 'ok' };
}

/** The tables a role cannot use in one way yet. */
export function tablesWithout(
  rows: AccessRow[],
  api: string,
  tables: string[],
  mask: number
): string[] {
  const verbs = (Object.keys(VERB) as Array<keyof typeof VERB>).filter(
    verb => VERB[verb] & mask
  );
  return tables.filter(table =>
    verbs.some(
      verb =>
        !canCall(rows, api, verb, `_table/${table}`) ||
        // New records are sent to the table, never to one record.
        (verb !== 'POST' && !canCall(rows, api, verb, `_table/${table}/1`))
    )
  );
}
