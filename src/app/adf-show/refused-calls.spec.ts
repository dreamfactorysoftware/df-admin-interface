import type { Summary, Used } from '../shared/calls/calls.types';
import { refusedOf } from './refused-calls';

const used = (over: Partial<Used>): Used => ({
  appId: 4,
  caller: 'Dashboard',
  roleId: 1,
  service: 'crm',
  table: 'people',
  verb: 'GET',
  ok: 0,
  refused: 0,
  limited: 0,
  failed: 0,
  rows: 0,
  lastAt: null,
  ...over,
});
const summary = (rows: Used[], since = '2026-12-01'): Summary => ({
  rows,
  truncated: false,
  since: new Date(since),
  refusedSince: null,
  retentionDays: 90,
});
const asked = new Date('2026-12-20');

describe('refusedOf', () => {
  it('adds up what each shown key was refused, and names the last place', () => {
    const { rows, since } = refusedOf(
      summary([
        used({ refused: 2, lastRefusedAt: new Date('2026-12-21') }),
        used({
          refused: 5,
          table: null,
          lastRefusedAt: new Date('2026-12-23'),
          lastRefusedTable: 'vault',
        }),
        used({ appId: 5, caller: 'Portal', refused: 9 }),
        used({ appId: 6, caller: 'Not here', refused: 30 }),
        used({ appId: null, caller: 'Somebody', refused: 1 }),
      ]),
      [4, 5],
      asked
    );
    expect(rows).toEqual([
      { keyId: 5, name: 'Portal', calls: 9, last: null },
      {
        keyId: 4,
        name: 'Dashboard',
        calls: 7,
        last: { at: new Date('2026-12-23'), service: 'crm', table: 'vault' },
      },
    ]);
    expect(since).toBeNull();
  });

  it('has nothing without refusals, without a log and for a deleted key', () => {
    expect(refusedOf(summary([used({ ok: 3 })]), [4], asked).rows).toEqual([]);
    expect(refusedOf(null, [4], asked)).toEqual({ rows: [], since: null });
    expect(
      refusedOf(summary([used({ refused: 3, keyDeleted: true })]), [4], asked)
        .rows
    ).toEqual([]);
  });

  it('says from when on, where the log is younger than the week', () => {
    expect(refusedOf(summary([], '2026-12-22'), [4], asked).since).toEqual(
      new Date('2026-12-22')
    );
  });
});
