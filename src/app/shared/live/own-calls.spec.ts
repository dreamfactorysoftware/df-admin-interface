import { AccessUsageRow } from '../types/access-usage';
import { noteOwnCall, ownCalls, withoutOwnCalls } from './own-calls';

const row = (part: Partial<AccessUsageRow>) =>
  ({
    subjectId: 1,
    requests30d: 0,
    lastDeniedAt: null,
    lastUsedAt: null,
    neverUsed: false,
    ...part,
  }) as AccessUsageRow;
const now = () => new Date().toISOString().slice(0, 19).replace('T', ' ');

beforeEach(() => localStorage.clear());

it('counts answers and dates refusals, per key', () => {
  noteOwnCall(1, 200);
  noteOwnCall(1, 404);
  noteOwnCall(1, 401);
  noteOwnCall(1, 0);
  expect(ownCalls(1)).toEqual({
    counted: 2,
    refusedAt: expect.any(Date),
    first: false,
  });
  expect(ownCalls(2).counted).toBe(0);
});

it('leaves a key nobody else used as never used', () => {
  noteOwnCall(1, 200, true);
  expect(
    withoutOwnCalls(row({ requests30d: 1, lastUsedAt: now() }))
  ).toMatchObject({ requests30d: 0, neverUsed: true, lastUsedAt: null });
  // Then the app calls for the first time.
  expect(
    withoutOwnCalls(row({ requests30d: 2, lastUsedAt: now() }))
  ).toMatchObject({ requests30d: 1, neverUsed: false });
});

it('knows each of the refusals caused here, not only the last', () => {
  jest.useFakeTimers();
  noteOwnCall(1, 401);
  const lastDeniedAt = now();
  jest.advanceTimersByTime(60_000);
  noteOwnCall(1, 403);
  jest.useRealTimers();
  expect(withoutOwnCalls(row({ lastDeniedAt })).lastDeniedAt).toBeNull();
});

it('drops the refusal caused here and keeps an older one', () => {
  noteOwnCall(1, 401);
  expect(withoutOwnCalls(row({ lastDeniedAt: now() })).lastDeniedAt).toBeNull();
  const older = row({ lastDeniedAt: '2026-01-01 00:00:00' });
  expect(withoutOwnCalls(older)).toBe(older);
});
