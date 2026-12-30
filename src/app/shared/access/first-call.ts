import { Caller } from './access.types';

/** Whether the first call with a new key has arrived. The tester's own calls
 *  with the key are not it. */
export interface FirstCall {
  arrivedAt: Date | null;
  /** Null when the server does not say for this call. */
  status: number | null;
  refusedAt: Date | null;
  /** Counted so far, own calls included. */
  own: number;
  /** An own call was refused; the next refusal seen is that one. */
  ownRefused: boolean;
  usedAt: number;
  deniedAt: number;
}

export const NO_CALL: FirstCall = {
  arrivedAt: null,
  status: null,
  refusedAt: null,
  own: 0,
  ownRefused: false,
  usedAt: 0,
  deniedAt: 0,
};

const isRefusal = (status: number) => status === 401 || status === 403;

/** A refused call does not count as a request on the server. `known`: the server
 *  knows tests, so the last refusal it names is not this one. */
export function afterOwnCall(
  first: FirstCall,
  status: number,
  known = false
): FirstCall {
  if (isRefusal(status)) return known ? first : { ...first, ownRefused: true };
  // Already arrived: nothing left to tell apart.
  return first.arrivedAt ? first : { ...first, own: first.own + 1 };
}

/** Without what is left of an older key that had the same id. */
export function ofThisKey(caller: Caller, madeAt?: Date | null): Caller {
  const own = (at: Date | null) => (at && madeAt && at < madeAt ? null : at);
  const lastUsedAt = own(caller.lastUsedAt);
  return {
    ...caller,
    lastUsedAt,
    lastDeniedAt: own(caller.lastDeniedAt),
    ...(caller.lastUsedAt &&
      !lastUsedAt && { calls: 0, lastStatus: null, topServices: [] }),
  };
}

export function readCall(
  first: FirstCall,
  caller: Caller,
  now: Date
): FirstCall {
  const usedAt = caller.lastUsedAt?.getTime() ?? 0;
  const deniedAt = caller.lastDeniedAt?.getTime() ?? 0;
  const next = { ...first, usedAt, deniedAt };
  if (deniedAt > first.deniedAt) {
    if (first.ownRefused) next.ownRefused = false;
    else next.refusedAt = caller.lastDeniedAt;
  }
  if (first.arrivedAt) return next;
  // Without a count only the date is left, and own calls move that too.
  const arrived =
    caller.calls === null ? !first.own && usedAt > 0 : caller.calls > first.own;
  if (!arrived) return next;
  // The date and status move only now and then; they may be of an own call.
  const fresh = usedAt > first.usedAt && !first.own;
  return {
    ...next,
    arrivedAt: fresh ? caller.lastUsedAt : now,
    status: fresh ? (caller.lastStatus ?? null) : null,
  };
}
