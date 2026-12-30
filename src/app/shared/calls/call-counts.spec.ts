import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import {
  Counted,
  countBy,
  countOf,
  countText,
  usedByTest,
  withTests,
} from './call-counts';
import { aCall } from './calls-testing';
import type { Call, CallFilter, Used } from './calls.types';
import { DfCallCountsService } from './df-call-counts.service';
import { DfCallsService } from './df-calls.service';

const used = (extra: Partial<Used> = {}): Used => ({
  appId: 4,
  userId: null,
  caller: 'Claims dashboard',
  roleId: 7,
  service: 'claims',
  table: 'members',
  verb: 'GET',
  ok: 0,
  refused: 0,
  limited: 0,
  failed: 0,
  rows: 0,
  lastAt: null,
  ...extra,
});
const early = new Date(2026, 11, 24);
const late = new Date(2026, 11, 25);

describe('counting calls', () => {
  const rows = [
    used({ ok: 5, failed: 1, lastAt: late }),
    used({ table: 'claims', refused: 2, lastAt: early, tests: 3 }),
    used({ appId: 5, service: 'lending', table: null, limited: 4 }),
    used({ appId: null, caller: null, refused: 1 }),
  ];

  it('adds up every ending, and tests apart', () => {
    expect(countOf(rows)).toEqual({
      calls: 13,
      ok: 5,
      refused: 3,
      limited: 4,
      failed: 1,
      rows: 0,
      tests: 3,
      tested: true,
      lastAt: late,
    });
  });

  it('knows a key that was only tested, without a number', () => {
    const only = [used({ tests: 0, tried: 3 })];
    expect(countOf(only)).toMatchObject({ calls: 0, tests: 0, tested: true });
    expect(countOf([used()]).tested).toBe(false);
  });

  it('counts tests by how they ended for a list of them', () => {
    const rows = withTests([
      used({ ok: 2 }),
      usedByTest(aCall({ console: true })),
    ]);
    expect(countOf(rows)).toMatchObject({ calls: 3, ok: 2, refused: 1 });
  });

  it('gives the same per API, key and table', () => {
    expect(countBy(rows, 'api').get('claims')?.calls).toBe(9);
    expect(countBy(rows, 'key').get(4)?.calls).toBe(8);
    expect([...countBy(rows, 'key').keys()]).toEqual([4, 5]);
    expect(countBy(rows, 'table').get('claims')?.refused).toBe(2);
  });

  it('writes a minimum as one', () => {
    expect(countText(1204)).toBe('1,204');
    expect(countText(1204, true)).toBe('1,204+');
  });
});

describe('DfCallCountsService', () => {
  const read = (
    summary: Used[] | null,
    calls: Call[] = [],
    filter: CallFilter = {},
    before: number | null = null
  ) => {
    const list = jest.fn(() => of({ rows: calls, before }));
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: DfCallsService,
          useValue: {
            summary: () =>
              of(summary && { rows: summary, truncated: false, since: early }),
            calls: list,
            // As the real one does with a single page.
            collect: (
              page: (paging: object) => ReturnType<typeof list>,
              _: number,
              { only }: { only: (call: Call) => boolean }
            ) => {
              void page({});
              return of({ rows: calls.filter(only), before });
            },
          },
        },
      ],
    });
    let counted: Counted | null | undefined;
    TestBed.inject(DfCallCountsService)
      .read(filter, { tests: true })
      .subscribe(result => (counted = result));
    return { counted, list };
  };

  it('knows nothing without a log', () => {
    expect(read(null).counted).toBeNull();
  });

  it('leaves out what a page read for itself', () => {
    const { counted } = read(
      [used({ ok: 5 })],
      [
        aCall({ console: true }),
        // Read by a page for whoever looks at it.
        aCall({ console: true, userId: 1 }),
      ]
    );
    expect(counted?.tests).toBe('all');
    expect(countOf(counted?.rows ?? [])).toMatchObject({ calls: 5, tests: 1 });
    expect(read([], [], {}, 88).counted?.tests).toBe('atLeast');
  });

  it('counts the tests that the list shows, whatever else is summed up', () => {
    const { counted } = read(
      [used({ ok: 5, tests: 1 }), used({ appId: null, userId: 1, tests: 40 })],
      [aCall({ console: true, lookup: false })]
    );
    expect(countOf(counted?.rows ?? [])).toMatchObject({ calls: 5, tests: 1 });
  });

  it('asks for the tests with every filter of the calls', () => {
    const filter = { appId: 4, table: 'loan', agents: true, since: early };
    expect(read([], [], filter).list).toHaveBeenCalledWith(
      expect.objectContaining({ ...filter, console: true, lookup: false })
    );
  });

  it('drops what an older server did not filter', () => {
    const rows = [used({ ok: 1, userId: 2 }), used({ ok: 9, userId: 3 })];
    const { counted } = read(rows, [], { userId: 2 });
    expect(countOf(counted?.rows ?? []).calls).toBe(1);
  });

  it('counts an API from when it was made, not what an older one got', () => {
    const made = new Date(2026, 11, 24, 12);
    const summary = jest.fn(({ service }: CallFilter) =>
      of({
        truncated: false,
        rows: service
          ? [used({ ok: 1, firstAt: late, lastAt: late })]
          : [
              used({ ok: 9, firstAt: early, lastAt: late }),
              used({ service: 'lending', ok: 4, firstAt: early }),
              used({ service: 'fresh', ok: 2, firstAt: late, lastAt: late }),
              // Only tests: nothing says that it is an older one.
              used({ service: 'fresh', ok: 0, tests: 3, firstAt: null }),
            ],
      })
    );
    TestBed.configureTestingModule({
      providers: [
        {
          provide: DfCallsService,
          useValue: {
            summary,
            apisMadeAfter: () =>
              of(
                new Map([
                  ['claims', made],
                  ['fresh', made],
                ])
              ),
          },
        },
      ],
    });
    let counted: Counted | null | undefined;
    TestBed.inject(DfCallCountsService)
      .perApi(early)
      .subscribe(result => (counted = result));
    const by = countBy(counted?.rows ?? [], 'api');
    expect([...by].map(([name, { ok }]) => [name, ok]).sort()).toEqual([
      ['claims', 1],
      ['fresh', 2],
      ['lending', 4],
    ]);
    // Only the one whose calls begin earlier is asked for again.
    expect(summary).toHaveBeenCalledTimes(2);
    expect(summary).toHaveBeenLastCalledWith(
      expect.objectContaining({ service: 'claims', since: made })
    );
  });
});
