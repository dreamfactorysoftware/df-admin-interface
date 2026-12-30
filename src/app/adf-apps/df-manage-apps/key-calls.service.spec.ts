import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { Used } from 'src/app/shared/calls/calls.types';
import { DfCallContextService } from 'src/app/shared/calls/df-call-context.service';
import { DfCallsService } from 'src/app/shared/calls/df-calls.service';
import { DfKeyCallsService, KeyCalls, weekOf } from './key-calls.service';

const NOW = new Date(2026, 11, 25, 21, 0);
const at = (hour: number) => new Date(2026, 11, 25, hour, 0);
const used = (
  appId: number,
  table: string,
  over: Partial<Used> = {}
): Used => ({
  appId,
  caller: `key ${appId}`,
  roleId: 7,
  service: 'claims',
  table,
  verb: 'GET',
  ok: 0,
  refused: 1,
  limited: 0,
  failed: 0,
  rows: 0,
  firstAt: at(18),
  lastAt: at(20),
  lastRefusedAt: at(20),
  lastReason: 'not_allowed',
  ...over,
});
let created: Date | null = null;
const caller = (keyId: number, active = true) => ({
  keyId,
  createdAt: created,
  active,
  roleId: 7,
  roleActive: true,
  accessKnown: true,
  rows: [],
});

describe('DfKeyCallsService', () => {
  /** What the log has since the key was made. */
  let own: Used[] = [];
  const read = (rows: Used[] | null, over: object = {}, active = true) => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: DfCallsService,
          useValue: {
            summary: ({ appId }: { appId?: number }) =>
              of(
                rows && {
                  rows: appId === undefined ? rows : own,
                  truncated: false,
                  since: at(10),
                  refusedSince: at(18),
                  ...over,
                }
              ),
            used: () => of(rows),
            calls: () => of({ rows: [], before: null }),
          },
        },
        {
          provide: DfCallersService,
          useValue: { all: () => of([4, 5].map(id => caller(id, active))) },
        },
        {
          provide: DfCallContextService,
          useValue: {
            loadKept: () => of([]),
            exists: (_: string, table: string) => of(table !== 'gone'),
          },
        },
      ],
    });
    let calls: KeyCalls | null | undefined;
    TestBed.inject(DfKeyCallsService)
      .read(NOW)
      .subscribe(result => (calls = result));
    return calls;
  };

  it('knows nothing without a log', () => {
    expect(read(null)).toBeNull();
  });

  it('counts the calls per key and says since when', () => {
    const calls = read([used(4, 'a'), used(4, 'b', { refused: 2 })]);
    expect(calls?.counts.get(4)).toMatchObject({ calls: 3, refused: 3 });
    expect(calls?.last.get(4)).toEqual(at(20));
    expect(calls?.since).toBe(
      'Calls are recorded since today 10:00, refused calls since today 18:00.'
    );
    expect(read([used(4, 'a')], { truncated: true })?.atLeast).toBe(true);
  });

  it('tells calls with a key it had before from those of the new one', () => {
    const old = { refused: 2, lastReason: 'old_key' } as const;
    const calls = read([
      used(4, 'a', { ...old, tests: 1 }),
      used(5, 'a', { ...old, ok: 9 }),
      used(5, 'b'),
    ]);
    expect(calls?.counts.get(4)?.calls).toBe(2);
    expect(weekOf(calls, 4)).toMatchObject({ refused: 0, fresh: 'tested' });
    expect(weekOf(calls, 5)).toEqual({ ok: 9, refused: 1, atLeast: false });
  });

  it('leaves out calls from before the key was made', () => {
    created = at(19);
    const calls = read([
      used(4, 'a', { lastAt: at(18) }),
      used(4, 'b', { refused: 2 }),
    ]);
    created = null;
    expect(calls?.counts.get(4)?.calls).toBe(2);
  });

  it('leaves out tests of an older key with the same number', () => {
    created = at(19);
    const tests = { refused: 0, tests: 2, firstAt: null, lastAt: null };
    const rows = [used(4, 'a', { lastAt: at(18) }), used(4, 'a', tests)];
    expect(read(rows)?.counts.get(4)?.tested ?? false).toBe(false);
    own = [used(4, 'a', tests)];
    expect(read(rows)?.counts.get(4)).toMatchObject({ calls: 0, tested: true });
    created = null;
  });

  it('points to a key by the rule of the list of calls', () => {
    const look = (rows: Used[], active = true) => [
      ...(read(rows, {}, active)?.look ?? []),
    ];
    // Once is a rule at work, three times is somebody who keeps asking.
    expect(look([used(4, 'a')])).toEqual([]);
    expect(look([used(4, 'a', { refused: 3 })])).toEqual([4]);
    expect(look([used(4, 'gone', { refused: 3 })])).toEqual([]);
    // Answered there before.
    expect(look([used(5, 'a', { ok: 2 })])).toEqual([5]);
    // A stopped key is refused on purpose.
    expect(look([used(5, 'a', { ok: 2 })], false)).toEqual([]);
    expect(look([used(5, 'a', { ok: 2, lastReason: 'key_off' })])).toEqual([]);
  });
});
