import { provideRealValues } from 'src/app/shared/access/real-values.fixture';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { Router, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { DfDmColumnsComponent } from './df-dm-columns.component';
import { DataMaskingStore, summarize } from '../data-masking.store';
import { DfDataMaskingApiService } from '../data-masking-api.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { NO_COST, column, dmTransloco } from '../dm-testing';
import { MaskingOverview } from '../data-masking.types';
import { DfUndoToastService } from 'src/app/shared/components/df-undo-toast/df-undo-toast.component';

const overview = (over: Partial<MaskingOverview> = {}): MaskingOverview => ({
  mode: 'off',
  scan: { status: 'idle', progress: null, finishedAt: null, columns: 0 },
  counts: { masked: 0, review: 0, clear: 0 },
  you: { canGrant: true, seesRealValues: false },
  coverage: {
    covered: [{ service: 'crm', label: 'CRM', type: 'pgsql' }],
    uncovered: [
      { service: 'events', label: 'Event store', type: 'mongodb' },
      { service: 'cache', label: 'Session cache', type: 'couchdb' },
    ],
  },
  ...over,
});

describe('DfDmColumnsComponent (first run and coverage)', () => {
  let fixture: ComponentFixture<DfDmColumnsComponent>;
  let store: DataMaskingStore;
  let api: { scan: jest.Mock; overview: jest.Mock };

  const el = () => fixture.nativeElement as HTMLElement;
  const q = (id: string) =>
    el().querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

  beforeEach(() => {
    api = {
      scan: jest.fn(() =>
        of(overview({ scan: { status: 'running', progress: 0, columns: 0 } }))
      ),
      overview: jest.fn(() => of(overview())),
    };
    TestBed.configureTestingModule({
      imports: [DfDmColumnsComponent, NoopAnimationsModule, dmTransloco()],
      providers: [
        provideRealValues(),
        NO_COST,
        provideRouter([]),
        DataMaskingStore,
        { provide: DfDataMaskingApiService, useValue: api },
        {
          provide: DfSnackbarService,
          useValue: { openSnackBar: jest.fn(), openError: jest.fn() },
        },
        {
          provide: DfUndoToastService,
          useValue: { open: jest.fn(), close: jest.fn() },
        },
      ],
    });
    store = TestBed.inject(DataMaskingStore);
    store.loading = false;
    store.overview = overview();
    // The real /table lists covered services before any scan, empty.
    store.services = [{ service: 'crm', label: 'CRM', tables: [] }];
    fixture = TestBed.createComponent(DfDmColumnsComponent);
    fixture.detectChanges();
  });

  it('a covered service with no tables is still the never-scanned state', () => {
    expect(store.scanned).toBe(false);
    expect(store.unscanned).toBe(true);
    expect(q('dm-no-scan')).toBeTruthy();
    expect(q('dm-search')).toBeNull();
  });

  it('first run offers one primary action', () => {
    const buttons = el().querySelectorAll('[data-testid="empty-state-action"]');
    expect(buttons.length).toBe(1);
    expect(buttons[0].textContent).toContain('Scan databases');
  });

  it('with no SQL database to scan, the first step is adding one', () => {
    const router = TestBed.inject(Router);
    const nav = jest.spyOn(router, 'navigate').mockResolvedValue(true);
    store.overview = overview({ coverage: { covered: [], uncovered: [] } });
    store.services = [];
    fixture.detectChanges();
    expect(q('dm-no-scan')).toBeNull();
    expect(q('dm-no-databases')!.textContent).toContain('No SQL databases yet');
    q('empty-state-action')!.click();
    expect(nav).toHaveBeenCalledWith([
      '/',
      'api-connections',
      'api-types',
      'database',
      'create',
    ]);
    expect(api.scan).not.toHaveBeenCalled();
  });

  it('a default install whose only database has no tables is sent to add one, not to scan', () => {
    store.overview = overview({
      coverage: {
        covered: [
          { service: 'db', label: 'Local SQL Database', type: 'sqlite' },
        ],
        uncovered: [],
      },
    });
    store.services = [
      { service: 'db', label: 'Local SQL Database', tables: [] },
    ];
    store.tableCounts = new Map([['db', 0]]);
    fixture.detectChanges();
    expect(q('dm-no-scan')).toBeNull();
    expect(q('dm-no-databases')!.textContent).toContain('No tables to scan');
    expect(q('empty-state-action')!.textContent).toContain(
      'Create database API'
    );
  });

  it('says which database a first scan could not read', () => {
    store.overview = overview({
      scan: {
        status: 'idle',
        progress: null,
        finishedAt: null,
        columns: 0,
        lastStatus: 'failed',
        failed: [{ service: 'crm', label: 'CRM', reason: 'refused' }],
      },
    });
    fixture.detectChanges();
    expect(q('dm-first-scan-failed')!.textContent).toContain(
      "Scan failed. Couldn't read CRM."
    );
    expect(q('dm-no-scan')).toBeTruthy();
  });

  it('the first scan shows progress in place of the call to action', () => {
    q('empty-state-action')!.click();
    fixture.detectChanges();
    expect(api.scan).toHaveBeenCalledWith(undefined);
    expect(q('dm-no-scan')).toBeNull();
    const panel = q('dm-first-scan')!;
    expect(panel).toBeTruthy();
    expect(panel.textContent).toContain('Scanning 0%');
    // No empty filter flashes while the first scan runs.
    expect(el().textContent).not.toContain('No masked columns');
    expect(el().textContent).not.toContain('All reviewed');
  });

  it('progress without a percentage reads as scanning, not 0%', () => {
    store.overview = overview({
      scan: { status: 'running', progress: null, columns: 0 },
    });
    fixture.detectChanges();
    expect(q('dm-first-scan')!.textContent).toContain('Scanning…');
    expect(
      el()
        .querySelector('.first-scan-bar')!
        .classList.contains('is-indeterminate')
    ).toBe(true);
  });

  describe('after a scan', () => {
    beforeEach(() => {
      const list = [column({ id: 'crm.a.ssn', table: 'a', column: 'ssn' })];
      store.columns.set('crm', list);
      store.services = [
        { service: 'crm', label: 'CRM', tables: [summarize('a', list)] },
        // Added after the last scan: covered, never scanned.
        { service: 'hr', label: 'HR (SQL Server)', tables: [] },
      ];
      store.overview = overview({
        mode: 'preview',
        scan: {
          status: 'idle',
          progress: 100,
          finishedAt: '2026-10-28T00:00:00Z',
          columns: 1,
        },
        counts: { masked: 1, review: 0, clear: 0 },
      });
      fixture.componentInstance.reset();
      fixture.detectChanges();
    });

    it('lists databases that cannot be masked, and says so', () => {
      const rows = Array.from(
        el().querySelectorAll('[data-testid="dm-uncovered-row"]')
      );
      expect(rows.map(r => r.textContent?.trim().split(':')[0])).toEqual([
        'Event store',
        'Session cache',
      ]);
      expect(rows[0].textContent).toContain('cannot be masked');
      expect(rows[0].querySelector('button')).toBeNull();
    });

    it('offers a per-service scan for a covered service never scanned', () => {
      const pending = q('dm-unscanned-row')!;
      expect(pending.textContent).toContain('HR (SQL Server)');
      expect(pending.textContent).toContain('Not scanned yet');
      (pending.querySelector('button') as HTMLButtonElement).click();
      expect(api.scan).toHaveBeenCalledWith('hr');
    });

    it('a rule-matches filter hides coverage rows', () => {
      store.idFilter = { label: 'x', ids: new Set(['crm.a.ssn']) };
      expect(fixture.componentInstance.uncovered).toEqual([]);
      expect(fixture.componentInstance.pendingServices).toEqual([]);
    });
  });

  describe('scanned databases with nothing to list', () => {
    beforeEach(() => {
      const list = [column({ id: 'crm.a.ssn', table: 'a', column: 'ssn' })];
      const inv = [
        column({
          id: 'inv.w.sku',
          service: 'inv',
          table: 'w',
          column: 'sku',
          verdict: 'clear',
          class: null,
          tier: null,
        }),
      ];
      store.columns.set('crm', list);
      store.columns.set('inv', inv);
      store.services = [
        {
          service: 'crm',
          label: 'CRM',
          scannedAt: 'x',
          tables: [summarize('a', list)],
        },
        {
          service: 'inv',
          label: 'Inventory',
          scannedAt: 'x',
          tables: [summarize('w', inv)],
        },
        {
          service: 'db',
          label: 'Local SQL Database',
          scannedAt: 'x',
          tables: [],
        },
        {
          service: 'hr',
          label: 'HR',
          scannedAt: null,
          scanError: 'Login failed for user',
          tables: [],
        },
      ];
      store.overview = overview({
        mode: 'preview',
        scan: { status: 'idle', finishedAt: 'x', columns: 2 },
        counts: { masked: 1, review: 0, clear: 1 },
      });
      fixture.componentInstance.reset();
      fixture.detectChanges();
    });

    it('a database the scan could not read is listed with Retry', () => {
      const failed = q('dm-failed-row')!;
      expect(failed.textContent).toContain('HR');
      expect(failed.textContent).toContain('Login failed for user');
      expect(q('dm-unscanned-row')).toBeNull();
      (failed.querySelector('button') as HTMLButtonElement).click();
      expect(api.scan).toHaveBeenCalledWith('hr');
    });

    it('new results keep the filter and the database', () => {
      const cmp = fixture.componentInstance;
      cmp.setFilter('all');
      cmp.setService('crm');
      store.services = [
        ...store.services,
        { service: 'new', label: 'New', scannedAt: null, tables: [] },
      ];
      store.structure++;
      fixture.detectChanges();
      expect(cmp.filter).toBe('all');
      expect(cmp.service).toBe('crm');
      cmp.setService(null);
      fixture.detectChanges();
      expect(q('dm-unscanned-row')!.textContent).toContain('New');
    });
  });

  describe('opened on a database (?service=)', () => {
    const sku = (verdict: 'clear' | 'masked') =>
      column({
        id: 'inv.w.sku',
        service: 'inv',
        table: 'w',
        column: 'sku',
        verdict,
        ...(verdict === 'clear' && { class: null, tier: null }),
      });

    function openOn(service: string) {
      const list = [column({ id: 'crm.a.ssn', table: 'a', column: 'ssn' })];
      const inv = [sku('clear')];
      store.columns.set('crm', list);
      store.columns.set('inv', inv);
      const at = { scannedAt: 'x' };
      store.services = [
        { ...at, service: 'crm', label: 'CRM', tables: [summarize('a', list)] },
        {
          ...at,
          service: 'inv',
          label: 'Inventory',
          tables: [summarize('w', inv)],
        },
        { service: 'hr', label: 'HR', scannedAt: null, tables: [] },
      ];
      store.overview = overview({
        mode: 'preview',
        scan: { status: 'idle', finishedAt: 'x', columns: 2 },
        counts: { masked: 1, review: 0, clear: 1 },
      });
      store.focusService = service;
      fixture.componentInstance.reset();
      fixture.detectChanges();
      return fixture.componentInstance;
    }

    it('lists only that database, under a filter that lists it', () => {
      const cmp = openOn('inv');
      expect(cmp.service).toBe('inv');
      expect(cmp.filter).toBe('all');
      expect(cmp.rows.map(c => c.id)).toEqual(['inv.w.sku']);
      expect(q('dm-databases')).toBeNull();
    });

    it('offers the scan it still needs, then lists its columns', () => {
      const cmp = openOn('hr');
      const row = q('dm-unscanned-row')!;
      expect(row.textContent).toContain('HR');
      expect(row.textContent).toContain('Not scanned yet');
      row.querySelector('button')!.click();
      expect(api.scan).toHaveBeenCalledWith('hr');

      const hr = [{ ...sku('masked'), id: 'hr.staff.ssn', service: 'hr' }];
      store.columns.set('hr', hr);
      store.services = [
        ...store.services.slice(0, 2),
        {
          service: 'hr',
          label: 'HR',
          scannedAt: 'x',
          tables: [summarize('w', hr)],
        },
      ];
      store.structure++;
      store.version++;
      fixture.detectChanges();
      expect(q('dm-unscanned-row')).toBeNull();
      expect(cmp.rows.map(c => c.id)).toEqual(['hr.staff.ssn']);
    });

    it('says what an uncovered database means', () => {
      openOn('events');
      expect(q('dm-uncovered-row')!.textContent).toContain('Event store');
      expect(fixture.componentInstance.rows).toEqual([]);
      expect(el().querySelector('df-empty-state')).toBeNull();
    });

    it('an unknown name changes nothing', () => {
      const cmp = openOn('nope');
      expect(cmp.service).toBeNull();
      expect(cmp.filter).toBe('masked');
    });
  });

  it('after a scan that found no tables anywhere, the next step is adding a database', () => {
    store.services = [
      {
        service: 'db',
        label: 'Local SQL Database',
        scannedAt: 'x',
        tables: [],
      },
    ];
    store.overview = overview({
      mode: 'preview',
      scan: { status: 'idle', finishedAt: 'x', columns: 0 },
    });
    fixture.detectChanges();
    expect(q('dm-no-tables')!.textContent).toContain('No tables to scan');
    expect(q('dm-search')).toBeNull();
  });

  describe('when the server could not read the scan history', () => {
    const LINE = "Couldn't read the scan history. Check the DreamFactory log.";

    it('says so in place of the never-scanned state, with no scan action', () => {
      store.overview = overview({
        scan: {
          status: 'idle',
          finishedAt: null,
          columns: 0,
          lastStatus: null,
          failed: [],
          unknown: true,
        },
      });
      store.services = [
        { service: 'crm', label: 'CRM', scannedAt: null, tables: [] },
      ];
      fixture.detectChanges();
      expect(store.scanUnknown).toBe(true);
      expect(q('dm-scan-unknown')!.textContent).toContain(LINE);
      expect(q('dm-no-scan')).toBeNull();
      expect(el().textContent).not.toContain('No scan yet');
      expect(el().textContent).not.toContain('Scan databases');
      expect(
        el().querySelector('[data-testid="empty-state-action"]')
      ).toBeNull();
    });

    it("an entry's scan_unknown alone is enough", () => {
      store.services = [
        {
          service: 'crm',
          label: 'CRM',
          scannedAt: null,
          scanUnknown: true,
          tables: [],
        },
      ];
      fixture.detectChanges();
      expect(q('dm-scan-unknown')).toBeTruthy();
      expect(q('dm-no-scan')).toBeNull();
    });

    it('a database with no classified tables is not "Not scanned yet"', () => {
      const list = [column({ id: 'crm.a.ssn', table: 'a', column: 'ssn' })];
      store.columns.set('crm', list);
      store.services = [
        {
          service: 'crm',
          label: 'CRM',
          scannedAt: null,
          scanUnknown: true,
          tables: [summarize('a', list)],
        },
        {
          service: 'hr',
          label: 'HR (SQL Server)',
          scannedAt: null,
          scanUnknown: true,
          tables: [],
        },
      ];
      store.overview = overview({
        mode: 'preview',
        scan: { status: 'idle', finishedAt: null, columns: 1, unknown: true },
        counts: { masked: 1, review: 0, clear: 0 },
      });
      fixture.componentInstance.reset();
      fixture.detectChanges();
      // Results still show; a line says the history is unreadable.
      expect(q('dm-search')).toBeTruthy();
      expect(q('dm-unscanned-row')).toBeNull();
      expect(q('dm-scan-unknown')!.textContent).toContain(LINE);
      expect(el().textContent).not.toContain('Not scanned yet');
    });
  });
});
