import { NO_HISTORY } from 'src/app/shared/calls/calls-testing';
import {
  provideRealValues,
  realValues,
} from 'src/app/shared/access/real-values.fixture';
import { DfRealValuesService } from 'src/app/shared/access/df-real-values.service';
import { DfDecisionsService } from 'src/app/shared/decisions/df-decisions.service';
import {
  TestBed,
  fakeAsync,
  flush,
  tick,
  discardPeriodicTasks,
} from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { DfPaidReadsService } from 'src/app/shared/live/paid-reads.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import {
  COLUMNS_WAIT_MS,
  DataMaskingStore,
  READ_TIMEOUT_MS,
  isRuleLine,
  ruleFootprint,
  summarize,
} from './data-masking.store';
import { DfUndoToastService } from 'src/app/shared/components/df-undo-toast/df-undo-toast.component';
import { DfDataMaskingApiService } from './data-masking-api.service';
import { column, dmTransloco } from './dm-testing';
import {
  AccessSettings,
  ActivityEvent,
  ActivityQuery,
  DetectionRule,
  MaskedColumn,
  MaskingOverview,
} from './data-masking.types';

const overview = (over: Partial<MaskingOverview> = {}): MaskingOverview => ({
  mode: 'preview',
  scan: { status: 'idle', columns: 3, finishedAt: '2026-10-28T00:00:00Z' },
  counts: { masked: 1, review: 1, clear: 1 },
  you: { canGrant: true, seesRealValues: false },
  ...over,
});

const access = (ai: AccessSettings['ai']): AccessSettings => ({
  admins: { mode: 'none', grants: [], available: [] },
  ai,
  roles: [],
});

const boom = () => throwError(() => ({ status: 500, message: 'boom' }));

describe('DataMaskingStore', () => {
  let store: DataMaskingStore;
  let api: Record<string, jest.Mock>;
  let snack: { openSnackBar: jest.Mock; openError: jest.Mock };
  let undo: { open: jest.Mock; close: jest.Mock };
  let paid: { ask: jest.Mock };

  const seedColumns = () => {
    const list: MaskedColumn[] = [
      column({
        id: 'crm.a.dob',
        table: 'a',
        column: 'dob',
        verdict: 'review',
        class: 'date_of_birth',
        tier: 'identity',
      }),
      column({ id: 'crm.a.ssn', table: 'a', column: 'ssn' }),
    ];
    store.columns.set('crm', list);
    store.services = [
      { service: 'crm', label: 'CRM', tables: [summarize('a', list)] },
    ];
    store.overview = overview();
    return list;
  };

  beforeEach(() => {
    api = {
      overview: jest.fn(() => of(overview())),
      tables: jest.fn(() => of([])),
      columns: jest.fn(() => of([])),
      setMode: jest.fn(),
      scan: jest.fn(),
      decide: jest.fn(),
      access: jest.fn(),
      updateAccess: jest.fn(),
      masks: jest.fn(),
      setMask: jest.fn(),
      rules: jest.fn(),
      builtInRules: jest.fn(() =>
        of({ ruleset: 'x', version: '1', classes: [] })
      ),
      addRule: jest.fn(),
      deleteRule: jest.fn(),
      activity: jest.fn(() => of({ events: [], hasMore: false })),
      tableCount: jest.fn(() => of(0)),
      baselines: jest.fn(() => of([])),
    };
    snack = { openSnackBar: jest.fn(), openError: jest.fn() };
    undo = { open: jest.fn(), close: jest.fn() };
    paid = { ask: jest.fn(() => of(true)) };
    TestBed.configureTestingModule({
      imports: [dmTransloco()],
      providers: [
        NO_HISTORY,
        provideRealValues(),
        DataMaskingStore,
        { provide: DfDataMaskingApiService, useValue: api },
        { provide: DfSnackbarService, useValue: snack },
        { provide: DfUndoToastService, useValue: undo },
        { provide: DfPaidReadsService, useValue: paid },
      ],
    });
    store = TestBed.inject(DataMaskingStore);
  });

  describe('activity', () => {
    it('reloads in place after a change while it is loaded', () => {
      store.overview = overview();
      store.loadActivity();
      expect(api['activity']).toHaveBeenCalledTimes(1);
      api['setMode'].mockReturnValue(of(overview({ mode: 'on' })));
      store.setMode('on');
      expect(api['activity']).toHaveBeenCalledTimes(2);
      // Never back to null: the tab keeps showing the list.
      expect(store.activity).not.toBeNull();
    });

    it('stays unloaded when its tab was never opened', () => {
      store.overview = overview();
      api['setMode'].mockReturnValue(of(overview({ mode: 'on' })));
      store.setMode('on');
      expect(api['activity']).not.toHaveBeenCalled();
      expect(store.activity).toBeNull();
    });
  });

  describe('the last change', () => {
    const event = (id: number, over = {}) => ({
      id,
      at: new Date().toISOString(),
      actor: 'Dora',
      kind: 'access',
      text: 'Web now gets masked values',
      undo: { possible: true },
      ...over,
    });
    const last = (...events: object[]) => {
      api['activity'].mockReturnValue(of({ events, hasMore: false }));
      store.overview = overview();
      store.loadLastChange();
      return store.lastChange?.id ?? null;
    };

    it('is what can still be taken back today', () => {
      const undone = { at: '', actor: 'Dora' };
      expect(last(event(3, { undoes: 2 }), event(2, { undone }))).toBeNull();
      expect(last(event(3, { undoes: 2 }), event(1))).toBe(1);
      expect(last(event(1, { undo: undefined }))).toBeNull();
      expect(last(event(1, { at: '2020-01-01T10:00:00Z' }))).toBeNull();
    });

    it('leaves once something else changes', () => {
      expect(last(event(1))).toBe(1);
      store.invalidateActivity();
      expect(store.lastChange).toBeNull();
    });
  });

  describe('a slow answer', () => {
    const two = [
      { service: 'crm', label: 'CRM', tables: [summarize('a', [])] },
      { service: 'hr', label: 'HR', tables: [summarize('b', [])] },
    ];

    it('shows the mode before the tables are there', () => {
      api['tables'].mockReturnValue(new Subject());
      store.load();
      expect(store.overview?.mode).toBe('preview');
      expect(store.loading).toBe(true);
      store.ngOnDestroy();
    });

    it('one stalled database opens the page and is named, then offers Retry', fakeAsync(() => {
      const slow = new Subject<MaskedColumn[]>();
      api['tables'].mockReturnValue(of(two));
      api['columns'].mockImplementation((s: string) =>
        s === 'hr' ? slow : of([column({ service: 'crm', table: 'a' })])
      );
      store.load();
      expect(store.loading).toBe(true);
      tick(COLUMNS_WAIT_MS);
      expect(store.loading).toBe(false);
      expect([...store.columnsPending]).toEqual(['hr']);
      expect(store.columns.get('crm')?.length).toBe(1);
      tick(READ_TIMEOUT_MS);
      expect(store.columnsPending.size).toBe(0);
      expect([...store.columnsFailed]).toEqual(['hr']);
      api['columns'].mockReturnValue(of([column({ service: 'hr' })]));
      store.retryColumns();
      expect(store.columnsFailed.size).toBe(0);
      expect(store.columns.get('hr')?.length).toBe(1);
    }));

    it('a table list that never comes ends in Retry, not in a wait', fakeAsync(() => {
      api['tables'].mockReturnValue(new Subject());
      store.load();
      tick(READ_TIMEOUT_MS);
      expect(store.loadFailed).toBe(true);
      expect(store.loading).toBe(false);
    }));
  });

  it('a mode change or a new decision takes the Undo away', () => {
    const list = seedColumns();
    api['setMode'].mockReturnValue(of(overview({ mode: 'off' })));
    undo.close.mockClear();
    store.setMode('off');
    expect(undo.close).toHaveBeenCalledTimes(1);
    api['decide'].mockReturnValue(of({ ...list[1], class: 'email' }));
    store.decide(list[1], 'email');
    expect(undo.close).toHaveBeenCalledTimes(2);
  });

  describe('load failures', () => {
    it.each([
      ['access', 'loadAccess', 'access'],
      ['masks', 'loadMasks', 'masks'],
      ['rules', 'loadRules', 'rules'],
      ['activity', 'loadActivity', 'activity'],
    ] as const)(
      'marks %s failed so its tab can offer retry',
      (slice, loader, call) => {
        api[call].mockReturnValue(boom());
        (store[loader] as () => void)();
        expect(store.failed.has(slice)).toBe(true);
        api[call].mockReturnValue(
          of(
            slice === 'access'
              ? access('masked')
              : slice === 'activity'
                ? { events: [], hasMore: false }
                : []
          )
        );
        (store[loader] as () => void)();
        expect(store.failed.has(slice)).toBe(false);
      }
    );
  });

  describe('write ordering', () => {
    it('a late failure never rolls back a newer successful decision', () => {
      const list = seedColumns();
      const first = new Subject<MaskedColumn>();
      const second = new Subject<MaskedColumn>();
      api['decide'].mockReturnValueOnce(first).mockReturnValueOnce(second);

      store.decide(list[0], 'date_of_birth'); // keep masked
      store.decide(store.columns.get('crm')![0], 'email'); // then re-class
      second.next({
        ...list[0],
        verdict: 'masked',
        class: 'email',
        source: 'admin',
      });
      second.complete();
      first.error({ status: 500 });

      const dob = store.columns.get('crm')![0];
      expect(dob.verdict).toBe('masked');
      expect(dob.class).toBe('email');
      expect(store.counts.review).toBe(0);
      expect(snack.openError).not.toHaveBeenCalled();
    });

    it('if the newer decision fails, it rolls back to the last confirmed one', () => {
      const list = seedColumns();
      const first = new Subject<MaskedColumn>();
      const second = new Subject<MaskedColumn>();
      api['decide'].mockReturnValueOnce(first).mockReturnValueOnce(second);

      store.decide(list[0], 'date_of_birth');
      store.decide(store.columns.get('crm')![0], 'email');
      first.next({
        ...list[0],
        verdict: 'masked',
        class: 'date_of_birth',
        source: 'admin',
      });
      first.complete();
      second.error({ status: 500 });

      const dob = store.columns.get('crm')![0];
      expect(dob.class).toBe('date_of_birth');
      expect(dob.verdict).toBe('masked');
      expect(store.counts.review).toBe(0);
      expect(snack.openError).toHaveBeenCalledTimes(1);
    });

    it('access: writes go one at a time, each with the latest version', () => {
      store.overview = overview();
      api['access'].mockReturnValue(of({ ...access('masked'), version: 'v1' }));
      store.loadAccess();
      const first = new Subject<AccessSettings>();
      const second = new Subject<AccessSettings>();
      api['updateAccess']
        .mockReturnValueOnce(first)
        .mockReturnValueOnce(second);

      store.updateAccess({ ai: 'same_as_admins' }, access('same_as_admins'));
      store.updateAccess({ ai: 'masked' }, access('masked'));
      // The second waits for the first: it must carry the version the
      // first produces, or the server would refuse it as stale.
      expect(api['updateAccess']).toHaveBeenCalledTimes(1);
      expect(api['updateAccess'].mock.calls[0][0]).toEqual({
        ai: 'same_as_admins',
        version: 'v1',
      });
      // The newer optimistic state stays on screen meanwhile.
      expect(store.access?.ai).toBe('masked');
      first.next({ ...access('same_as_admins'), version: 'v2' });
      first.complete();
      expect(store.access?.ai).toBe('masked');
      expect(api['updateAccess'].mock.calls[1][0]).toEqual({
        ai: 'masked',
        version: 'v2',
      });
      second.next({ ...access('masked'), version: 'v3' });
      second.complete();
      expect(store.access?.ai).toBe('masked');
      // One toast for the burst.
      expect(snack.openSnackBar).toHaveBeenCalledTimes(1);
    });

    it('access: a stale version (409) restores, drops queued writes and re-reads', () => {
      store.overview = overview();
      api['access'].mockReturnValue(of({ ...access('masked'), version: 'v1' }));
      store.loadAccess();
      const first = new Subject<AccessSettings>();
      api['updateAccess'].mockReturnValueOnce(first);
      const onError1 = jest.fn();
      const onError2 = jest.fn();
      store.updateAccess(
        { ai: 'same_as_admins' },
        access('same_as_admins'),
        onError1
      );
      store.updateAccess({ ai: 'masked' }, access('masked'), onError2);
      // Someone else changed access since this page read it.
      api['access'].mockReturnValue(
        of({ ...access('same_as_admins'), version: 'v9' })
      );
      first.error({
        status: 409,
        message:
          'Access settings changed since you loaded them. Reload and try again.',
      });
      expect(onError1).toHaveBeenCalled();
      expect(onError2).toHaveBeenCalled();
      expect(api['updateAccess']).toHaveBeenCalledTimes(1);
      // The page already re-reads: a UI string says so, not the server's
      // "Reload and try again".
      expect(snack.openError).not.toHaveBeenCalled();
      expect(snack.openSnackBar).toHaveBeenCalledTimes(1);
      expect(snack.openSnackBar).toHaveBeenCalledWith(
        'Access settings changed elsewhere. Showing the latest.',
        'warning'
      );
      // Re-read: the screen shows what the server now has.
      expect(api['access']).toHaveBeenCalledTimes(2);
      expect(store.access?.ai).toBe('same_as_admins');
      expect(store.access?.version).toBe('v9');
    });

    it('access: a failed save restores the confirmed settings and calls back', () => {
      store.overview = overview();
      api['access'].mockReturnValue(of(access('masked')));
      store.loadAccess();
      api['updateAccess'].mockReturnValue(boom());
      const onError = jest.fn();
      store.updateAccess(
        { ai: 'same_as_admins' },
        access('same_as_admins'),
        onError
      );
      expect(store.access?.ai).toBe('masked');
      expect(onError).toHaveBeenCalled();
    });
  });

  describe('scan polling', () => {
    it('never stacks requests and finishes exactly once', fakeAsync(() => {
      store.overview = overview();
      const polls: Subject<MaskingOverview>[] = [];
      api['scan'].mockReturnValue(
        of(overview({ scan: { status: 'running', progress: 0, columns: 3 } }))
      );
      api['overview'].mockImplementation(() => {
        const s = new Subject<MaskingOverview>();
        polls.push(s);
        return s;
      });
      store.scan();
      tick(800);
      tick(800);
      tick(800);
      // The first request is still pending, so no others were sent.
      expect(polls.length).toBe(1);
      polls[0].next(
        overview({ scan: { status: 'running', progress: 50, columns: 3 } })
      );
      polls[0].complete();
      tick(800);
      expect(polls.length).toBe(2);
      polls[1].next(
        overview({
          scan: {
            status: 'idle',
            columns: 3,
            finishedAt: '2026-10-29T00:00:00Z',
            lastStatus: 'done',
          },
        })
      );
      polls[1].complete();
      tick(800);
      tick(800);
      expect(polls.length).toBe(2);
      expect(api['tables']).toHaveBeenCalledTimes(1);
      expect(snack.openSnackBar).toHaveBeenCalledTimes(1);
      expect(store.scanning).toBe(false);
      discardPeriodicTasks();
    }));

    it('polling that keeps failing gives up after its retries, once', fakeAsync(() => {
      store.overview = overview();
      api['scan'].mockReturnValue(
        of(overview({ scan: { status: 'running', progress: 10, columns: 3 } }))
      );
      api['overview'].mockReturnValue(boom());
      store.scan();
      tick(800);
      // Retrying: still shown as running.
      expect(store.scanning).toBe(true);
      tick(1000 + 2000 + 3000 + 4000);
      expect(store.scanning).toBe(false);
      expect(api['overview']).toHaveBeenCalledTimes(5);
      expect(snack.openError).toHaveBeenCalledTimes(1);
      tick(5000);
      expect(api['overview']).toHaveBeenCalledTimes(5);
    }));

    it('one failed poll does not abandon a running scan', fakeAsync(() => {
      store.overview = overview({
        scan: { status: 'running', progress: 10, columns: 3 },
      });
      let n = 0;
      api['overview'].mockImplementation(() => {
        n++;
        // A single 502 from the proxy, then the scan keeps running.
        return n === 1
          ? throwError(() => ({ status: 502 }))
          : of(
              overview({
                scan: { status: 'running', progress: 50, columns: 3 },
              })
            );
      });
      (store as unknown as { startPolling(own: boolean): void }).startPolling(
        true
      );
      tick(800 * 4);
      expect(n).toBeGreaterThan(1);
      expect(store.scanning).toBe(true);
      expect(snack.openError).not.toHaveBeenCalled();
      discardPeriodicTasks();
    }));

    it('a poll issued before a mode change cannot put the old mode back', fakeAsync(() => {
      store.overview = overview({
        mode: 'on',
        scan: { status: 'running', progress: 40, columns: 3 },
      });
      const poll = new Subject<MaskingOverview>();
      api['overview'].mockReturnValue(poll);
      api['tables'].mockReturnValue(of([]));
      (store as unknown as { startPolling(own: boolean): void }).startPolling(
        true
      );
      tick(800); // poll #1 is in flight (server still says On)
      const patch = new Subject<MaskingOverview>();
      api['setMode'].mockReturnValue(patch);
      store.setMode('off');
      patch.next(
        overview({
          mode: 'off',
          scan: { status: 'running', progress: 60, columns: 3 },
        })
      );
      patch.complete();
      expect(store.mode).toBe('off');
      // The slower poll lands last: answered before the PATCH ran, and the
      // scan's final poll at that.
      poll.next(overview({ mode: 'on' }));
      poll.complete();
      flush();
      expect(store.mode).toBe('off');
      discardPeriodicTasks();
    }));
  });

  describe('first scan', () => {
    const unscanned = () =>
      overview({
        mode: 'off',
        scan: { status: 'idle', progress: null, finishedAt: null, columns: 0 },
        counts: { masked: 0, review: 0, clear: 0 },
      });
    const scannedTables = () => [
      {
        service: 'crm',
        label: 'CRM',
        tables: [summarize('a', [column({ table: 'a' })])],
      },
    ];

    it('covered services listed with no tables are not a scan', () => {
      store.overview = unscanned();
      store.services = [{ service: 'crm', label: 'CRM', tables: [] }];
      expect(store.scanned).toBe(false);
      expect(store.unscanned).toBe(true);
      expect(store.firstRun).toBe(true);
      expect(store.unscannedServices.map(s => s.service)).toEqual(['crm']);
    });

    it('a scanned database with no tables is not "not scanned yet"', () => {
      store.overview = overview();
      store.services = [
        ...scannedTables(),
        // The built-in SQLite `db` service of a default install: scanned, empty.
        {
          service: 'db',
          label: 'Local SQL Database',
          scannedAt: '2026-10-29T04:55:58Z',
          tables: [],
        },
        { service: 'hr', label: 'HR', scannedAt: null, tables: [] },
      ];
      expect(store.unscannedServices.map(s => s.service)).toEqual(['hr']);
    });

    it('a scan time alone proves a scan (every database empty)', () => {
      store.overview = unscanned();
      store.services = [
        {
          service: 'db',
          label: 'DB',
          scannedAt: '2026-10-29T04:55:58Z',
          tables: [],
        },
      ];
      expect(store.scanned).toBe(true);
      expect(store.unscannedServices).toEqual([]);
    });

    it('a scan of empty databases found no columns (masking has nothing to act on)', () => {
      store.overview = overview({
        mode: 'off',
        scan: {
          status: 'idle',
          columns: 0,
          finishedAt: '2026-10-29T04:55:58Z',
        },
        counts: { masked: 0, review: 0, clear: 0 },
      });
      store.services = [
        {
          service: 'db',
          label: 'DB',
          scannedAt: '2026-10-29T04:55:58Z',
          tables: [],
        },
      ];
      expect(store.scanned).toBe(true);
      expect(store.foundColumns).toBe(false);
      store.overview = overview();
      store.services = scannedTables();
      expect(store.foundColumns).toBe(true);
    });

    it('says Preview is on when the first scan moved the mode', fakeAsync(() => {
      store.overview = unscanned();
      store.services = [{ service: 'crm', label: 'CRM', tables: [] }];
      api['scan'].mockReturnValue(
        of({
          ...unscanned(),
          scan: { status: 'running', progress: 0, columns: 0 },
        })
      );
      // The server switches Off -> Preview after the first scan ever.
      api['overview'].mockReturnValue(of(overview({ mode: 'preview' })));
      api['tables'].mockReturnValue(of(scannedTables()));
      api['columns'].mockReturnValue(of([column({ table: 'a' })]));
      store.scan();
      expect(store.firstRun).toBe(true);
      tick(800);
      expect(store.mode).toBe('preview');
      expect(store.settling).toBe(false);
      expect(store.firstRun).toBe(false);
      expect(store.unscanned).toBe(false);
      expect(snack.openSnackBar).toHaveBeenCalledWith(
        'Scan finished. 1 personal column, 1 to check. Preview is on.',
        'success'
      );
      discardPeriodicTasks();
    }));

    it('a later scan only says it finished', fakeAsync(() => {
      store.overview = overview();
      store.services = scannedTables();
      api['scan'].mockReturnValue(
        of(overview({ scan: { status: 'running', progress: 0, columns: 3 } }))
      );
      api['overview'].mockReturnValue(
        of(
          overview({
            scan: {
              status: 'idle',
              columns: 3,
              finishedAt: '2026-10-29T01:00:00Z',
              lastStatus: 'done',
            },
          })
        )
      );
      api['tables'].mockReturnValue(of(scannedTables()));
      api['columns'].mockReturnValue(of([column({ table: 'a' })]));
      store.scan();
      tick(800);
      expect(snack.openSnackBar).toHaveBeenCalledWith(
        'Scan finished. 1 personal column, 1 to check.',
        'success'
      );
      discardPeriodicTasks();
    }));

    it('scans one service when asked, and never twice at once', () => {
      store.overview = overview();
      api['scan'].mockReturnValue(new Subject<MaskingOverview>());
      store.scan('hr');
      store.scan('hr');
      expect(api['scan']).toHaveBeenCalledTimes(1);
      expect(api['scan']).toHaveBeenCalledWith('hr');
    });

    it('runs only after a yes to what a read costs', () => {
      store.overview = overview();
      api['scan'].mockReturnValue(new Subject<MaskingOverview>());
      const answers: Subject<boolean>[] = [];
      paid.ask.mockImplementation(() => {
        answers.push(new Subject<boolean>());
        return answers[answers.length - 1];
      });
      store.scan('hr');
      expect(paid.ask).toHaveBeenCalledWith(['hr']);
      expect(store.scanning).toBe(false);
      expect(api['scan']).not.toHaveBeenCalled();
      answers[0].next(false);
      expect(store.scanning).toBe(false);
      expect(api['scan']).not.toHaveBeenCalled();
      // Without a name it is about every database.
      store.scan();
      expect(paid.ask).toHaveBeenLastCalledWith(undefined);
      answers[1].next(true);
      expect(store.scanning).toBe(true);
      expect(store.scanProgress).toBe(0);
      expect(api['scan']).toHaveBeenCalledTimes(1);
    });

    it('does not run when the page is left before the answer', () => {
      store.overview = overview();
      const answer = new Subject<boolean>();
      paid.ask.mockReturnValue(answer);
      store.scan();
      store.ngOnDestroy();
      answer.next(true);
      expect(api['scan']).not.toHaveBeenCalled();
    });

    it('reads coverage from the overview', () => {
      store.overview = overview({
        coverage: {
          covered: [{ service: 'crm', label: 'CRM', type: 'pgsql' }],
          uncovered: [{ service: 'm', label: 'Mongo', type: 'mongodb' }],
        },
      });
      expect(store.uncovered.map(u => u.type)).toEqual(['mongodb']);
      store.overview = overview();
      expect(store.uncovered).toEqual([]);
    });
  });

  describe('mode', () => {
    it('holds further changes while one is saving', () => {
      store.overview = overview();
      const pending = new Subject<MaskingOverview>();
      api['setMode'].mockReturnValue(pending);
      store.setMode('on');
      expect(store.modeSaving).toBe(true);
      store.setMode('off');
      expect(api['setMode']).toHaveBeenCalledTimes(1);
      pending.next(overview({ mode: 'on' }));
      pending.complete();
      expect(store.modeSaving).toBe(false);
      expect(store.mode).toBe('on');
    });
  });

  describe('scan outcome', () => {
    const tables = () => [
      {
        service: 'crm',
        label: 'CRM',
        scannedAt: '2026-10-28T00:00:00Z',
        tables: [summarize('a', [column({ table: 'a' })])],
      },
    ];
    beforeEach(() => {
      store.overview = overview();
      store.services = tables();
      api['scan'].mockReturnValue(
        of(overview({ scan: { status: 'running', progress: 0, columns: 3 } }))
      );
      api['tables'].mockReturnValue(of(tables()));
      api['columns'].mockReturnValue(of([column({ table: 'a' })]));
    });
    const toasts = () =>
      snack.openSnackBar.mock.calls.map(c => [c[0], c[1]] as const);

    it('a scan that failed (no new finished_at) is not announced as finished', fakeAsync(() => {
      // An older backend: no last_status, and finished_at still names the
      // previous successful scan.
      api['overview'].mockReturnValue(of(overview()));
      store.scan('crm');
      tick(800);
      flush();
      expect(toasts().map(t => t[0])).not.toContain('Scan finished');
      expect(toasts()).toEqual([["Scan didn't finish.", 'warning']]);
      discardPeriodicTasks();
    }));

    it('names the database a scan could not read', fakeAsync(() => {
      api['overview'].mockReturnValue(
        of(
          overview({
            scan: {
              status: 'idle',
              columns: 3,
              finishedAt: '2026-10-28T00:00:00Z',
              lastStatus: 'failed',
              failed: [
                { service: 'orders_db', label: 'Orders', reason: 'refused' },
              ],
            },
          })
        )
      );
      store.scan('orders_db');
      tick(800);
      flush();
      expect(toasts()).toEqual([
        ["Scan failed. Couldn't read Orders.", 'warning'],
      ]);
      discardPeriodicTasks();
    }));

    it('a partial scan finishes with a warning naming what it could not read', fakeAsync(() => {
      api['overview'].mockReturnValue(
        of(
          overview({
            scan: {
              status: 'idle',
              columns: 3,
              finishedAt: '2026-10-29T00:00:00Z',
              lastStatus: 'partial',
              failed: [
                { service: 'hr', label: 'HR' },
                { service: 'erp', label: 'ERP' },
              ],
            },
          })
        )
      );
      store.scan();
      tick(800);
      flush();
      expect(toasts()).toEqual([
        ["Scan finished. Couldn't read HR and ERP.", 'warning'],
      ]);
      discardPeriodicTasks();
    }));

    it("lists a database the scan could not read under Couldn't scan, not Not scanned yet", () => {
      store.services = [
        ...tables(),
        {
          service: 'hr',
          label: 'HR',
          scannedAt: null,
          scanError: 'Login failed',
          tables: [],
        },
        {
          service: 'new',
          label: 'New',
          scannedAt: null,
          scanError: null,
          tables: [],
        },
      ];
      expect(store.failedServices.map(s => s.service)).toEqual(['hr']);
      expect(store.unscannedServices.map(s => s.service)).toEqual(['new']);
      expect(store.scanErrorOf(store.services[1])).toBe('Login failed');
    });

    it("a later scan keeps the admin's place (no view reset)", fakeAsync(() => {
      const resets = jest.fn();
      store.viewReset$.subscribe(resets);
      api['overview'].mockReturnValue(
        of(
          overview({
            scan: {
              status: 'idle',
              columns: 3,
              finishedAt: '2026-10-29T00:00:00Z',
              lastStatus: 'done',
            },
          })
        )
      );
      const before = store.structure;
      store.scan();
      tick(800);
      flush();
      expect(resets).not.toHaveBeenCalled();
      expect(store.structure).toBeGreaterThan(before);
      discardPeriodicTasks();
    }));
  });

  describe('background scans (page left open)', () => {
    beforeEach(() => {
      store.loading = false;
      store.overview = overview();
      store.services = [];
    });

    it('new results reload the lists in place, quietly', fakeAsync(() => {
      const resets = jest.fn();
      store.viewReset$.subscribe(resets);
      api['overview'].mockReturnValue(
        of(
          overview({
            scan: {
              status: 'idle',
              columns: 4,
              finishedAt: '2026-10-29T02:00:00Z',
              lastStatus: 'done',
            },
          })
        )
      );
      api['tables'].mockReturnValue(
        of([{ service: 'inv', label: 'Inventory', scannedAt: 'x', tables: [] }])
      );
      store.startWatching();
      tick(30_000);
      expect(api['tables']).toHaveBeenCalledTimes(1);
      expect(store.services.map(s => s.service)).toEqual(['inv']);
      expect(resets).not.toHaveBeenCalled();
      expect(snack.openSnackBar).not.toHaveBeenCalled();
      // Nothing new: nothing reloaded.
      tick(30_000);
      expect(api['tables']).toHaveBeenCalledTimes(1);
      store.stopWatching();
      discardPeriodicTasks();
    }));

    it('a scan running elsewhere is followed to its end', fakeAsync(() => {
      let n = 0;
      api['overview'].mockImplementation(() => {
        n++;
        return of(
          n < 3
            ? overview({
                scan: { status: 'running', progress: 50, columns: 3 },
              })
            : overview({
                scan: {
                  status: 'idle',
                  columns: 3,
                  finishedAt: '2026-10-29T03:00:00Z',
                  lastStatus: 'done',
                },
              })
        );
      });
      store.startWatching();
      tick(30_000);
      expect(store.scanning).toBe(true);
      tick(800);
      tick(800);
      expect(store.scanning).toBe(false);
      expect(api['tables']).toHaveBeenCalledTimes(1);
      store.stopWatching();
      discardPeriodicTasks();
    }));
  });

  describe('decisions', () => {
    it('not sensitive offers Undo, which masks the column again with its class', () => {
      const list = seedColumns();
      api['decide'].mockImplementation((id: string, cls: string | null) =>
        of({
          ...list.find(c => c.id === id)!,
          class: cls,
          verdict: cls ? 'masked' : 'clear',
          source: 'admin',
        })
      );
      store.decide(list[1], null); // ssn, masked as national_id
      expect(undo.open).toHaveBeenCalledTimes(1);
      expect(undo.open.mock.calls[0][0]).toBe('ssn marked not personal');
      expect(undo.open.mock.calls[0][1]).toBe('Undo');
      undo.open.mock.calls[0][2]();
      expect(api['decide']).toHaveBeenLastCalledWith(
        'crm.a.ssn',
        'national_id'
      );
      expect(store.columns.get('crm')![1].verdict).toBe('masked');
      // Masking (keep or re-class) needs no undo toast.
      store.decide(store.columns.get('crm')![0], 'date_of_birth');
      expect(undo.open).toHaveBeenCalledTimes(1);
    });

    describe('taking a decision back', () => {
      const free = (over: Partial<MaskedColumn> = {}) =>
        column({
          id: 'crm.a.note',
          table: 'a',
          column: 'note',
          verdict: 'clear',
          class: null,
          tier: null,
          evidence: {
            total: 0,
            thresholdMask: 70,
            thresholdReview: 40,
            lines: [],
          },
          ...over,
        });
      const seed = (cols: MaskedColumn[], features?: string[]) => {
        store.loading = false;
        store.columns.set(
          'crm',
          cols.map(c => ({ ...c }))
        );
        store.services = [
          { service: 'crm', label: 'CRM', tables: [summarize('a', cols)] },
        ];
        store.overview = overview({ features });
        api['decide'].mockImplementation((id: string, cls: string | null) =>
          of({
            ...cols.find(c => c.id === id)!,
            class: cls,
            verdict: cls ? 'masked' : 'clear',
            source: 'admin',
          })
        );
      };
      const now = (i = 0) => store.columns.get('crm')![i];

      it('offers no Undo that would not lead back', () => {
        seed([free()]);
        store.decide(now(), 'email');
        expect(undo.open).not.toHaveBeenCalled();
      });

      it('undoes to undecided where the server can', () => {
        api['undecide'] = jest.fn(() => of(free()));
        seed([free()], ['undecide']);
        store.decide(now(), 'email');
        expect(undo.open.mock.calls[0][0]).toBe('note set to Email');
        undo.open.mock.calls[0][2]();
        expect(api['undecide']).toHaveBeenCalledWith('crm.a.note');
        expect(now().source).toBe('detected');
        expect(store.unchecked).toBe(1);
      });

      it('undoes a changed decision to the one before', () => {
        seed([free({ source: 'admin' })]);
        store.decide(now(), 'email');
        undo.open.mock.calls[0][2]();
        expect(api['decide']).toHaveBeenLastCalledWith('crm.a.note', null);
      });

      it('decides several at once and says how many were saved', () => {
        seed([free(), free({ id: 'crm.b.note', table: 'b' })]);
        store.decideAll([now(0), now(1)], null);
        expect(snack.openSnackBar).toHaveBeenLastCalledWith(
          'note marked not personal in 2 tables',
          'success'
        );
        expect([now(0).source, now(1).source]).toEqual(['admin', 'admin']);
        api['decide']
          .mockReturnValueOnce(of({ ...now(0), class: 'email' }))
          .mockReturnValueOnce(throwError(() => ({ status: 500 })));
        store.decideAll([now(0), now(1)], 'email');
        // Undo leads back for the one that was saved.
        expect(undo.open.mock.calls[0][0]).toBe(
          'Saved 1 of 2 columns. Try the others again.'
        );
        expect(undo.open.mock.calls[0][3]).toBe(true);
        api['decide'].mockClear();
        undo.open.mock.calls[0][2]();
        expect(api['decide'].mock.calls).toEqual([['crm.a.note', null]]);
      });

      it('decides several with one call where the server can', () => {
        seed(
          [free(), free({ id: 'crm.b.note', table: 'b' })],
          ['undecide', 'reason', 'decide_many']
        );
        api['decide'].mockClear();
        const saved = [now(0), now(1)].map(c => ({ ...c, source: 'admin' }));
        api['decideMany'] = jest.fn(() => of(saved));
        store.decideAll([now(0), now(1)], null, 'Amounts');
        expect(api['decideMany'].mock.calls).toEqual([
          [['crm.a.note', 'crm.b.note'], null, 'Amounts'],
        ]);
        expect(api['decide']).not.toHaveBeenCalled();
        expect([now(0).source, now(1).source]).toEqual(['admin', 'admin']);
      });

      it('keeps the reason through Undo, in both directions', () => {
        api['undecide'] = jest.fn(() => of(free()));
        seed(
          [free({ source: 'admin', reason: 'Test data' })],
          ['undecide', 'reason']
        );
        store.decide(now(), 'email');
        undo.open.mock.calls[0][2]();
        expect(api['decide']).toHaveBeenLastCalledWith(
          'crm.a.note',
          null,
          'Test data'
        );
        store.columns.get('crm')![0] = free({
          source: 'admin',
          reason: 'Test data',
        });
        store.undecide(now());
        expect(now().source).toBe('detected');
        undo.open.mock.calls[1][2]();
        expect(api['decide']).toHaveBeenLastCalledWith(
          'crm.a.note',
          null,
          'Test data'
        );
      });

      it('saves a reason in place and leaves Undo standing', () => {
        seed([free({ source: 'admin' })], ['undecide', 'reason']);
        api['decide'].mockReturnValueOnce(
          of(free({ source: 'admin', reason: 'Test data' }))
        );
        undo.close.mockClear();
        let saved: boolean | undefined;
        store.setReason(now(), 'Test data').subscribe(ok => (saved = ok));
        expect([saved, now().reason]).toEqual([true, 'Test data']);
        expect(undo.close).not.toHaveBeenCalled();
        api['decide'].mockReturnValueOnce(throwError(() => ({ status: 500 })));
        store.setReason(now(), 'Other').subscribe(ok => (saved = ok));
        expect([saved, now().reason]).toEqual([false, 'Test data']);
      });

      it('keeps a reason that was saved before the decision was answered', () => {
        seed([free()], ['undecide', 'reason']);
        const answer = new Subject<MaskedColumn>();
        const clear = { ...free(), verdict: 'clear', source: 'admin' };
        api['decide']
          .mockReturnValueOnce(answer)
          .mockReturnValueOnce(of({ ...clear, reason: 'Test data' }));
        store.decide(now(), null);
        store.setReason(now(), 'Test data').subscribe();
        answer.next({ ...clear, reason: null } as MaskedColumn);
        expect(now().reason).toBe('Test data');
      });

      it('sends a reason only to a server that keeps it', () => {
        seed([free()], ['undecide']);
        store.decideAll([now()], null, 'Test data');
        expect(api['decide']).toHaveBeenLastCalledWith('crm.a.note', null);
      });
    });

    it('an older success never becomes the rollback point after a newer one settled', () => {
      const list = seedColumns();
      const a = new Subject<MaskedColumn>();
      const b = new Subject<MaskedColumn>();
      const c = new Subject<MaskedColumn>();
      api['decide']
        .mockReturnValueOnce(a)
        .mockReturnValueOnce(b)
        .mockReturnValueOnce(c);
      const at = (cls: string) =>
        ({
          ...list[0],
          verdict: 'masked',
          class: cls,
          source: 'admin',
        }) as MaskedColumn;
      store.decide(list[0], 'email');
      store.decide(store.columns.get('crm')![0], 'phone');
      b.next(at('phone'));
      b.complete();
      a.next(at('email')); // late: older than what the server has now
      a.complete();
      store.decide(store.columns.get('crm')![0], 'username');
      c.error({ status: 500 });
      expect(store.columns.get('crm')![0].class).toBe('phone');
    });
  });

  describe('what a scan changed', () => {
    const scan = (after: MaskedColumn[]) => {
      seedColumns();
      store.loading = false;
      api['scan'].mockReturnValue(
        of(overview({ scan: { status: 'running', columns: 2 } }))
      );
      api['overview'].mockReturnValue(
        of(
          overview({
            scan: {
              status: 'idle',
              columns: 2,
              finishedAt: '2026-10-29T05:00:00Z',
              lastStatus: 'done',
            },
          })
        )
      );
      api['tables'].mockReturnValue(
        of([{ service: 'crm', label: 'CRM', tables: [summarize('a', after)] }])
      );
      api['columns'].mockReturnValue(of(after));
      store.scan();
      tick(800);
      discardPeriodicTasks();
    };

    it('names what is new and what is gone', fakeAsync(() => {
      scan([
        column({ id: 'crm.a.ssn', table: 'a', column: 'ssn' }),
        column({ id: 'crm.a.mail', table: 'a', column: 'mail' }),
      ]);
      expect(store.scanResult?.found.map(c => c.id)).toEqual(['crm.a.mail']);
      expect(store.scanResult?.gone.map(c => c.id)).toEqual(['crm.a.dob']);
      expect(store.scanResult?.cleared).toEqual([]);
    }));

    it('names what no longer counts, except what a person cleared', fakeAsync(() => {
      const clear = { table: 'a', verdict: 'clear', class: null } as const;
      scan([
        column({ id: 'crm.a.ssn', column: 'ssn', source: 'admin', ...clear }),
        column({ id: 'crm.a.dob', column: 'dob', ...clear }),
      ]);
      expect(store.scanResult?.cleared.map(c => c.id)).toEqual(['crm.a.dob']);
      expect(store.scanResult?.total).toBe(0);
    }));

    it('offers a scan while a database was last read before a rule was added', () => {
      const list = seedColumns();
      store.loading = false;
      const at = (scannedAt: string) => {
        store.services = [
          {
            service: 'crm',
            label: 'CRM',
            scannedAt,
            tables: [summarize('a', list)],
          },
        ];
      };
      const added = {
        id: 2,
        at: '2026-10-29T06:00:00Z',
        actor: 'Ada',
        kind: 'baseline',
        text: 'Applied the HIPAA baseline (2 changes)',
        target: 'hipaa',
      };
      api['activity'].mockReturnValue(
        of({
          events: [
            { ...added, id: 3, kind: 'rule', text: 'Deleted a value rule' },
            added,
          ],
          hasMore: false,
        })
      );
      store.loadRuleChanges();
      at('2026-10-29T05:00:00Z');
      expect(store.rulesNewer?.baseline).toBe('HIPAA');
      at('2026-10-29T07:00:00Z');
      expect(store.rulesNewer).toBeNull();
    });

    it('a rule deleted since it was added asks for no scan', () => {
      const list = seedColumns();
      store.loading = false;
      store.services = [
        {
          service: 'crm',
          label: 'CRM',
          scannedAt: '2026-10-29T05:00:00Z',
          tables: [summarize('a', list)],
        },
      ];
      const event = (id: number, text: string, target: string) => ({
        id,
        at: '2026-10-29T06:00:00Z',
        actor: 'Ada',
        kind: 'rule',
        text,
        target,
        match: 'value',
      });
      const added = event(1, 'Added a value rule for Email', '^x');
      const events = (list: unknown[]) => {
        api['activity'].mockReturnValue(of({ events: list, hasMore: false }));
        store.loadRuleChanges();
      };
      events([added]);
      expect(store.rulesNewer?.waits).toBe(true);
      events([event(2, 'Deleted a value rule for Email', '^x'), added]);
      expect(store.rulesNewer).toBeNull();
    });
  });

  describe('rules', () => {
    const rule = (over: Partial<DetectionRule> = {}): DetectionRule => ({
      id: 1,
      match: 'name',
      pattern: '(^|_)id$',
      class: 'username',
      matches: 2,
      ...over,
    });
    const ev = (lines: [number, string, string][]) => ({
      total: lines.reduce((n, l) => n + l[0], 0),
      thresholdMask: 70,
      thresholdReview: 40,
      lines: lines.map(([points, kind, text]) => ({
        points,
        kind: kind as 'name',
        text,
      })),
    });

    it('a failed rule delete puts back only that rule', () => {
      const a = rule({ id: 1, pattern: '^a$' });
      const b = rule({ id: 2, pattern: '^b$' });
      store.rules = [{ ...a }];
      const del = new Subject<unknown>();
      api['deleteRule'].mockReturnValue(del);
      api['addRule'].mockReturnValue(of({ ...b }));
      store.deleteRule(store.rules[0]);
      store
        .addRule({ match: 'name', pattern: '^b$', class: 'email' })
        .subscribe();
      del.error({ status: 500 });
      expect(store.rules?.map(r => r.id)).toEqual([1, 2]);
    });

    describe('adding a rule', () => {
      const running = () =>
        overview({ scan: { status: 'running', progress: 40, columns: 3 } });
      const finished = () =>
        overview({
          scan: {
            status: 'idle',
            columns: 3,
            finishedAt: '2026-10-29T00:00:00Z',
            lastStatus: 'done',
          },
        });
      const valueRule = (matches: number) =>
        rule({ id: 7, match: 'value', pattern: '^[A-Z]{2}$', matches });

      it('a value rule that started a scan says so, follows it quietly, then re-reads the rules', fakeAsync(() => {
        store.overview = overview();
        store.rules = [];
        api['addRule'].mockReturnValue(
          of({ ...valueRule(0), scanStarted: true })
        );
        let polls = 0;
        api['overview'].mockImplementation(() =>
          of(++polls < 2 ? running() : finished())
        );
        api['rules'].mockReturnValue(of([valueRule(4)]));
        let saved: DetectionRule | undefined;
        store
          .addRule({ match: 'value', pattern: '^[A-Z]{2}$', class: 'username' })
          .subscribe(r => (saved = r));
        expect(saved?.id).toBe(7);
        expect(store.rules?.map(r => r.id)).toEqual([7]);
        expect('scanStarted' in store.rules![0]).toBe(false);
        expect(snack.openSnackBar).toHaveBeenCalledWith(
          'Rule created. Scanning to apply it.',
          'success'
        );
        // Shown as scanning at once; nothing to reload until it finishes.
        expect(store.scanning).toBe(true);
        expect(api['tables']).not.toHaveBeenCalled();
        tick(800);
        expect(store.scanning).toBe(true);
        tick(800);
        expect(store.scanning).toBe(false);
        expect(api['tables']).toHaveBeenCalledTimes(1);
        expect(api['rules']).toHaveBeenCalledWith(true);
        expect(store.rules?.[0].matches).toBe(4);
        // Finished like a background scan: no "Scan finished" on top.
        expect(snack.openSnackBar).toHaveBeenCalledTimes(1);
        discardPeriodicTasks();
      }));

      it('looks once more after the scan a rule waited for: a follow-up scan is followed too', fakeAsync(() => {
        store.overview = overview();
        store.rules = [];
        api['addRule'].mockReturnValue(
          of({ ...valueRule(0), scanStarted: true })
        );
        // The rule's scan, then (after its finish) the server's follow-up.
        const answers = [
          running(),
          finished(),
          running(),
          overview({
            scan: {
              status: 'idle',
              columns: 3,
              finishedAt: '2026-10-29T00:00:09Z',
              lastStatus: 'done',
            },
          }),
        ];
        api['overview'].mockImplementation(() =>
          of(answers.shift() ?? finished())
        );
        api['rules']
          .mockReturnValueOnce(of([valueRule(0)]))
          .mockReturnValue(of([valueRule(5)]));
        store
          .addRule({ match: 'value', pattern: '^[A-Z]{2}$', class: 'username' })
          .subscribe();
        tick(1600);
        expect(store.scanning).toBe(false);
        expect(store.rules?.[0].matches).toBe(0);
        // The look after the finish finds the follow-up running and follows it.
        tick(1500);
        expect(store.scanning).toBe(true);
        tick(800);
        expect(store.scanning).toBe(false);
        expect(store.rules?.[0].matches).toBe(5);
        expect(api['rules']).toHaveBeenCalledTimes(2);
        // Just once: no more looks.
        tick(5000);
        expect(api['overview']).toHaveBeenCalledTimes(4);
        discardPeriodicTasks();
      }));

      it('a rule with no scan says Rule created and reloads at once', fakeAsync(() => {
        store.overview = overview();
        store.rules = [];
        api['addRule'].mockReturnValue(
          of({ ...rule({ id: 8 }), scanStarted: false })
        );
        store
          .addRule({ match: 'name', pattern: '^b$', class: 'email' })
          .subscribe();
        expect(snack.openSnackBar).toHaveBeenCalledWith(
          'Rule created. It matches 2 columns.',
          'success'
        );
        expect(api['overview']).toHaveBeenCalledTimes(1);
        expect(api['tables']).toHaveBeenCalledTimes(1);
        expect(store.scanning).toBe(false);
        tick(2000);
        expect(api['overview']).toHaveBeenCalledTimes(1);
        discardPeriodicTasks();
      }));

      it('a scan already being followed takes the rule along (and still announces)', fakeAsync(() => {
        store.overview = overview();
        store.rules = [];
        api['scan'].mockReturnValue(of(running()));
        let polls = 0;
        api['overview'].mockImplementation(() =>
          of(++polls < 2 ? running() : finished())
        );
        api['rules'].mockReturnValue(of([valueRule(2)]));
        store.scan();
        api['addRule'].mockReturnValue(
          of({ ...valueRule(0), scanStarted: true })
        );
        store
          .addRule({ match: 'value', pattern: '^[A-Z]{2}$', class: 'username' })
          .subscribe();
        tick(800);
        tick(800);
        expect(store.scanning).toBe(false);
        expect(polls).toBe(2);
        expect(store.rules?.[0].matches).toBe(2);
        expect(snack.openSnackBar).toHaveBeenLastCalledWith(
          'Scan finished. 1 personal column, 1 to check.',
          'success'
        );
        discardPeriodicTasks();
      }));
    });

    it('a finished scan re-reads the rules only once they were loaded', fakeAsync(() => {
      const finishOnce = () => {
        store.overview = overview();
        api['scan'].mockReturnValue(
          of(overview({ scan: { status: 'running', progress: 0, columns: 3 } }))
        );
        api['overview'].mockReturnValue(
          of(
            overview({
              scan: {
                status: 'idle',
                columns: 3,
                finishedAt: '2026-10-30T00:00:00Z',
                lastStatus: 'done',
              },
            })
          )
        );
        store.scan();
        tick(800);
      };
      api['rules'].mockReturnValue(of([rule({ matches: 9 })]));
      finishOnce();
      expect(api['rules']).not.toHaveBeenCalled();
      store.rules = [rule({ matches: 1 })];
      finishOnce();
      expect(api['rules']).toHaveBeenCalledWith(true);
      expect(store.rules[0].matches).toBe(9);
      discardPeriodicTasks();
    }));

    it('a re-read that lands after a newer add never drops it', () => {
      const a = rule({ id: 1 });
      store.rules = [a];
      const reread = new Subject<DetectionRule[]>();
      api['rules'].mockReturnValue(reread);
      (store as unknown as { rereadRules(): void }).rereadRules();
      api['addRule'].mockReturnValue(of({ ...rule({ id: 2 }) }));
      store
        .addRule({ match: 'name', pattern: '^b$', class: 'email' })
        .subscribe();
      reread.next([a]);
      reread.complete();
      expect(store.rules?.map(r => r.id)).toEqual([1, 2]);
    });

    it('knows which columns a rule masked, and which nothing else would flag', () => {
      const r = rule();
      const cols = [
        // Masked by the rule alone: safe to unmask with it.
        column({
          id: 's.t.id',
          verdict: 'masked',
          evidence: ev([[70, 'context', 'Custom rule (^|_)id$']]),
        }),
        // The rule plus a weak signal: would be "review" without it.
        column({
          id: 's.t.user_id',
          verdict: 'masked',
          evidence: ev([
            [70, 'context', 'Custom rule (^|_)id$'],
            [45, 'name', 'Column name'],
          ]),
        }),
        // Masked anyway (strong name evidence): not the rule's doing.
        column({
          id: 's.t.ssn_id',
          verdict: 'masked',
          evidence: ev([
            [70, 'context', 'Custom rule (^|_)id$'],
            [80, 'name', 'Column name "ssn"'],
          ]),
        }),
        // An admin decision is never touched.
        column({
          id: 's.t.cid',
          verdict: 'masked',
          source: 'admin',
          evidence: ev([[70, 'context', 'Custom rule (^|_)id$']]),
        }),
      ];
      const f = ruleFootprint(r, cols);
      expect(f.masked.map(c => c.id)).toEqual(['s.t.id', 's.t.user_id']);
      expect(f.ruleOnly.map(c => c.id)).toEqual(['s.t.id']);
      // Value and baseline rules write their own evidence lines.
      expect(
        ruleFootprint(rule({ match: 'value', source: 'baseline:hipaa' }), [
          column({
            id: 's.t.x',
            evidence: ev([
              [70, 'values', 'Baseline value rule (^|_)id$ (hipaa)'],
            ]),
          }),
        ]).masked.length
      ).toBe(1);
    });

    it("a value rule's lines carry their count; only its own, scored lines count", () => {
      const r = rule({ id: 3, match: 'value', pattern: 'qqq' });
      const cols = [
        // What a scan writes (Rules::apply): the rule's line with its count.
        column({
          id: 's.t.code',
          verdict: 'masked',
          evidence: ev([
            [70, 'values', 'Custom value rule qqq: 9 of 12 values match'],
          ]),
        }),
        // A stricter class masked it: the rule's "Also matches" line scores 0.
        column({
          id: 's.t.ssn',
          verdict: 'masked',
          evidence: ev([
            [90, 'name', 'Column name "ssn"'],
            [
              0,
              'values',
              'Also matches: Custom value rule qqq: 3 of 3 values match',
            ],
          ]),
        }),
        // The rule `qqq: b` is another rule.
        column({
          id: 's.t.other',
          verdict: 'masked',
          evidence: ev([
            [70, 'values', 'Custom value rule qqq: b: 3 of 4 values match'],
          ]),
        }),
        // Not a count.
        column({
          id: 's.t.odd',
          verdict: 'masked',
          evidence: ev([[70, 'values', 'Custom value rule qqq: lots']]),
        }),
      ];
      const f = ruleFootprint(r, cols);
      expect(f.masked.map(c => c.id)).toEqual(['s.t.code']);
      expect(f.ruleOnly.map(c => c.id)).toEqual(['s.t.code']);
      expect(
        isRuleLine(
          'Custom value rule qqq: b: 3 of 4 values match',
          rule({ match: 'value', pattern: 'qqq: b' })
        )
      ).toBe(true);
      // Name rules never carry a count.
      expect(
        isRuleLine(
          'Custom rule qqq: 3 of 4 values match',
          rule({ match: 'name', pattern: 'qqq' })
        )
      ).toBe(false);
    });

    it('a re-read that already lists the new rule does not list it twice', () => {
      store.rules = [rule({ id: 1 })];
      const added = new Subject<DetectionRule>();
      api['addRule'].mockReturnValue(added);
      api['rules'].mockReturnValue(of([rule({ id: 1 }), rule({ id: 2 })]));
      store
        .addRule({ match: 'name', pattern: '^b$', class: 'email' })
        .subscribe();
      // A scan's re-read was served after the INSERT, before the POST answered.
      (store as unknown as { rereadRules(): void }).rereadRules();
      added.next(rule({ id: 2, matches: 3 }));
      expect(store.rules?.map(r => r.id)).toEqual([1, 2]);
      expect(store.rules?.[1].matches).toBe(3);
    });

    it('a re-read served before the DELETE does not bring the rule back', () => {
      store.rules = [rule({ id: 1 }), rule({ id: 2 })];
      const del = new Subject<unknown>();
      api['deleteRule'].mockReturnValue(del);
      api['tables'].mockReturnValue(of([]));
      const reread = new Subject<DetectionRule[]>();
      api['rules'].mockReturnValue(reread);
      store.deleteRule(store.rules[0]);
      // Started after the delete (same epoch), answered with the old list.
      (store as unknown as { rereadRules(): void }).rereadRules();
      reread.next([rule({ id: 1 }), rule({ id: 2 })]);
      expect(store.rules?.map(r => r.id)).toEqual([2]);
      del.next({});
      del.complete();
      expect(store.rules?.map(r => r.id)).toEqual([2]);
    });

    it('delete and unmask marks those columns not sensitive, then says so', () => {
      store.overview = overview();
      const cols = [column({ id: 'crm.a.id', table: 'a', column: 'id' })];
      store.columns.set('crm', cols);
      store.services = [
        { service: 'crm', label: 'CRM', tables: [summarize('a', cols)] },
      ];
      store.rules = [rule()];
      api['deleteRule'].mockReturnValue(of({}));
      api['decide'].mockReturnValue(of({ ...cols[0], verdict: 'clear' }));
      api['tables'].mockReturnValue(of(store.services));
      api['columns'].mockReturnValue(of(cols));
      store.deleteRule(store.rules[0], cols);
      expect(api['decide']).toHaveBeenCalledWith('crm.a.id', null);
      expect(snack.openSnackBar).toHaveBeenCalledWith(
        'Rule deleted. 1 column as stored again.',
        'success'
      );
    });
  });

  describe('activity paging', () => {
    const ev = (id: number, kind: ActivityEvent['kind']): ActivityEvent => ({
      id,
      at: new Date(Date.UTC(2026, 9, 29, 0, 0, id)).toISOString(),
      actor: 'x',
      kind,
      text: kind,
    });

    it("asks the server for a filter's kinds and pages back with before", () => {
      api['activity'].mockImplementation((q: ActivityQuery) =>
        of(
          q.before
            ? { events: [ev(1, 'blocked')], hasMore: false }
            : { events: [ev(3, 'blocked'), ev(2, 'blocked')], hasMore: true }
        )
      );
      store.showActivity(['blocked']);
      expect(api['activity']).toHaveBeenLastCalledWith({
        kinds: ['blocked'],
        limit: 200,
      });
      expect(store.activity?.map(e => e.id)).toEqual([3, 2]);
      expect(store.activityHasMore).toBe(true);
      store.loadOlderActivity();
      expect(api['activity']).toHaveBeenLastCalledWith({
        kinds: ['blocked'],
        limit: 200,
        before: 2,
      });
      expect(store.activity?.map(e => e.id)).toEqual([3, 2, 1]);
      expect(store.activityHasMore).toBe(false);
    });
  });

  describe('activity refresh vs Load older', () => {
    it('a refresh that lands after Load older keeps the older rows', () => {
      const ev = (id: number): ActivityEvent => ({
        id,
        at: new Date(Date.UTC(2026, 9, 29, 0, 0, id)).toISOString(),
        actor: 'x',
        kind: 'mode',
        text: 'm',
      });
      const first = new Subject<{
        events: ActivityEvent[];
        hasMore: boolean;
      }>();
      api['activity']
        .mockReturnValueOnce(of({ events: [ev(4), ev(3)], hasMore: true }))
        .mockReturnValueOnce(first)
        .mockReturnValueOnce(of({ events: [ev(2), ev(1)], hasMore: false }));
      store.showActivity(null);
      store.invalidateActivity(); // a refresh goes out (slow)
      store.loadOlderActivity(); // and the admin pages back meanwhile
      expect(store.activity?.map(e => e.id)).toEqual([4, 3, 2, 1]);
      first.next({ events: [ev(5), ev(4)], hasMore: true });
      first.complete();
      expect(store.activity?.map(e => e.id)).toEqual([5, 4, 3, 2, 1]);
      expect(store.activityHasMore).toBe(false);
    });
  });

  describe('nothing to mask yet', () => {
    it('before any scan, a default install whose only database is empty has nothing to scan', () => {
      api['overview'].mockReturnValue(
        of(
          overview({
            mode: 'off',
            scan: { status: 'idle', finishedAt: null, columns: 0 },
            counts: { masked: 0, review: 0, clear: 0 },
            coverage: {
              covered: [
                { service: 'db', label: 'Local SQL Database', type: 'sqlite' },
              ],
              uncovered: [],
            },
          })
        )
      );
      api['tables'].mockReturnValue(
        of([{ service: 'db', label: 'Local SQL Database', tables: [] }])
      );
      api['tableCount'].mockReturnValue(of(0));
      store.load();
      expect(api['tableCount']).toHaveBeenCalledWith('db');
      expect(store.nothingToScan).toBe(true);
      // A database that could not answer is never assumed empty.
      api['tableCount'].mockReturnValue(throwError(() => ({ status: 500 })));
      store.load();
      expect(store.nothingToScan).toBe(false);
    });

    it('after a scan, no tables anywhere means add a database', () => {
      store.overview = overview();
      store.services = [
        {
          service: 'db',
          label: 'Local SQL Database',
          scannedAt: 'x',
          tables: [],
        },
      ];
      expect(store.noTables).toBe(true);
      store.services = [
        ...store.services,
        { service: 'hr', label: 'HR', scannedAt: null, tables: [] },
      ];
      expect(store.noTables).toBe(false);
    });
  });
});
