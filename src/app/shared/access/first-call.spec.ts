import { Caller } from './access.types';
import { NO_CALL, afterOwnCall, readCall } from './first-call';

const at = (time: string) => new Date(`2026-12-25T${time}:00Z`);
const NOW = at('14:05');
const caller = (change: Partial<Caller> = {}) =>
  ({ calls: 0, lastUsedAt: null, lastDeniedAt: null, ...change }) as Caller;

describe('first call', () => {
  it('waits while nothing came', () => {
    const first = readCall(NO_CALL, caller(), NOW);
    expect(first.arrivedAt).toBeNull();
    expect(first.refusedAt).toBeNull();
  });

  it('takes time and status from the server', () => {
    const first = readCall(
      NO_CALL,
      caller({ calls: 1, lastUsedAt: at('14:02'), lastStatus: 200 }),
      NOW
    );
    expect(first.arrivedAt).toEqual(at('14:02'));
    expect(first.status).toBe(200);
  });

  it('does not take a test call for the first one', () => {
    let first = afterOwnCall(NO_CALL, 200);
    const used = { lastUsedAt: at('14:02'), lastStatus: 200 };
    first = readCall(first, caller({ calls: 1, ...used }), NOW);
    expect(first.arrivedAt).toBeNull();
    // The date stands still for minutes, only the count moves.
    first = readCall(first, caller({ calls: 2, ...used }), NOW);
    expect(first.arrivedAt).toEqual(NOW);
    expect(first.status).toBeNull();
  });

  it('reports a refusal, and a call after it', () => {
    let first = readCall(NO_CALL, caller({ lastDeniedAt: at('14:01') }), NOW);
    expect(first.refusedAt).toEqual(at('14:01'));
    first = readCall(
      first,
      caller({ calls: 1, lastDeniedAt: at('14:01'), lastUsedAt: at('14:03') }),
      NOW
    );
    expect(first.arrivedAt).toEqual(at('14:03'));
  });

  it('does not report the refusal of a test call', () => {
    let first = afterOwnCall(NO_CALL, 401);
    first = readCall(first, caller({ lastDeniedAt: at('14:01') }), NOW);
    expect(first.refusedAt).toBeNull();
    first = readCall(first, caller({ lastDeniedAt: at('14:07') }), NOW);
    expect(first.refusedAt).toEqual(at('14:07'));
  });

  it('reports the first refusal of an app where the server knows tests', () => {
    let first = afterOwnCall(NO_CALL, 401, true);
    first = readCall(first, caller({ lastDeniedAt: at('14:01') }), NOW);
    expect(first.refusedAt).toEqual(at('14:01'));
  });

  it('goes by the date when calls are not counted', () => {
    const first = readCall(
      NO_CALL,
      caller({ calls: null, lastUsedAt: at('14:02') }),
      NOW
    );
    expect(first.arrivedAt).toEqual(at('14:02'));
  });
});
