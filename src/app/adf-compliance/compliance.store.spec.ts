import { NO_HISTORY } from 'src/app/shared/calls/calls-testing';
import {
  provideRealValues,
  reads,
  realValues,
  valuesCaller,
} from 'src/app/shared/access/real-values.fixture';
import {
  TestBed,
  discardPeriodicTasks,
  fakeAsync,
  tick,
} from '@angular/core/testing';
import {
  HttpClient,
  HttpErrorResponse,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { caseInterceptor } from 'src/app/shared/interceptors/case.interceptor';
import { errorInterceptor } from 'src/app/shared/interceptors/error.interceptor';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { DfTrialService } from 'src/app/shared/services/df-trial.service';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { NEVER, Observable, Subject, of, throwError } from 'rxjs';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import {
  DfMaskingImpactService,
  MaskingFacts,
} from 'src/app/adf-data-masking/masking-impact.service';
import { column } from 'src/app/adf-data-masking/dm-testing';
import type { MaskedColumn } from 'src/app/adf-data-masking/data-masking.types';
import { DfUndoToastService } from 'src/app/shared/components/df-undo-toast/df-undo-toast.component';
import { DfDataMaskingApiService } from 'src/app/adf-data-masking/data-masking-api.service';
import * as fileUtils from 'src/app/shared/utilities/file';
import { DfComplianceApiService } from './compliance-api.service';
import {
  ComplianceStore,
  SCAN_POLL_MS,
  fixLink,
  parseTextError,
} from './compliance.store';
import {
  control,
  cpTransloco,
  detail,
  overview,
  summary,
} from './compliance-testing';
import { BaselineDetail } from './compliance.types';

jest.mock('src/app/shared/utilities/file', () => ({
  saveRawAsFile: jest.fn(),
}));

describe('ComplianceStore', () => {
  let store: ComplianceStore;
  let api: Record<string, jest.Mock>;
  let masking: Record<string, jest.Mock>;
  let snack: { openSnackBar: jest.Mock; openError: jest.Mock };
  let undoToast: { open: jest.Mock };

  const list = () => [
    summary({ id: 'soc2', name: 'SOC 2', vertical: 'general' }),
    summary(),
    summary({
      id: 'pci_dss',
      name: 'PCI DSS',
      vertical: 'payments',
      adopted: true,
    }),
    summary({ id: 'iso27001', name: 'ISO 27001', vertical: 'general' }),
  ];

  beforeEach(() => {
    api = {
      list: jest.fn(() => of(list())),
      get: jest.fn((id: string) => of(detail({ id, name: id.toUpperCase() }))),
      apply: jest.fn(),
      stopTracking: jest.fn(() => of({})),
      report: jest.fn(() => of('{"ok":true}')),
    };
    masking = {
      overview: jest.fn(() => of(overview('preview'))),
      setMode: jest.fn(() => of(overview('on'))),
      updateAccess: jest.fn(() => of({})),
      setMask: jest.fn(() => of([])),
    };
    snack = { openSnackBar: jest.fn(), openError: jest.fn() };
    undoToast = { open: jest.fn() };
    (fileUtils.saveRawAsFile as jest.Mock).mockClear();
    TestBed.configureTestingModule({
      imports: [cpTransloco()],
      providers: [
        NO_HISTORY,
        provideRealValues(),
        ComplianceStore,
        { provide: DfComplianceApiService, useValue: api },
        { provide: DfDataMaskingApiService, useValue: masking },
        { provide: DfSnackbarService, useValue: snack },
        { provide: DfUndoToastService, useValue: undoToast },
        {
          provide: DfMaskingImpactService,
          useValue: { load: () => of({ all: [], services: [], values: null }) },
        },
        {
          provide: DfUserDataService,
          useValue: { userData: { name: 'Ada', email: 'ada@example.com' } },
        },
      ],
    });
    store = TestBed.inject(ComplianceStore);
  });

  describe('load and select', () => {
    it('selects the requested baseline when it exists', () => {
      store.load('soc2');
      expect(store.selectedId).toBe('soc2');
      expect(api['get']).toHaveBeenCalledWith('soc2');
      expect(store.maskingMode).toBe('preview');
      // Never toasts on failure.
      expect(masking['overview']).toHaveBeenCalledWith(true);
    });

    it('then the chosen one, whatever was opened here last', () => {
      api['list'].mockReturnValue(
        of([...list(), summary({ id: 'gdpr', chosen: true })])
      );
      store.load();
      store.open('hipaa');
      store.load();
      expect(store.selectedId).toBe('gdpr');
      localStorage.clear();
    });

    it('the one opened here last where none is followed', () => {
      api['list'].mockReturnValue(
        of([summary({ id: 'gdpr' }), summary({ id: 'hipaa' })])
      );
      store.load();
      store.open('hipaa');
      store.load();
      expect(store.selectedId).toBe('hipaa');
      localStorage.clear();
    });

    it('otherwise the chosen one', () => {
      api['list'].mockReturnValue(
        of([...list(), summary({ id: 'gdpr', chosen: true })])
      );
      store.load();
      expect(store.selectedId).toBe('gdpr');
    });

    it('chooses one for all, and only one', () => {
      store.load('hipaa');
      api['choose'] = jest.fn(() => of(detail({ id: 'hipaa', chosen: true })));
      api['list'].mockReturnValue(
        of(list().map(b => ({ ...b, chosen: b.id === 'hipaa' })))
      );
      store.choose('hipaa', true);
      expect(api['choose']).toHaveBeenCalledWith('hipaa', true);
      expect(store.baselines?.filter(b => b.chosen).map(b => b.id)).toEqual([
        'hipaa',
      ]);
      expect(store.detail?.chosen).toBe(true);
    });

    it('otherwise the first tracked one, else it asks', () => {
      store.load('nope');
      expect(store.selectedId).toBe('pci_dss');
      expect(store.asksKind).toBe(false);
      api['list'].mockReturnValue(of([summary({ id: 'gdpr' })]));
      store.load(null);
      expect(store.selectedId).toBeNull();
      expect(store.asksKind).toBe(true);
      store.open('gdpr');
      expect(store.asksKind).toBe(false);
      localStorage.clear();
    });

    it('lets no check pass that names an exception', () => {
      const passing = control({ id: 'masking.classes', status: 'pass' });
      api['get'].mockReturnValue(of(detail({ controls: [passing] })));
      store.load('hipaa');
      expect(store.detail?.controls[0].status).toBe('pass');
      store.facts = {
        all: [
          column({
            verdict: 'clear',
            source: 'admin',
            suggestions: [
              {
                code: 'same_name',
                text: 'people.ssn is personal.',
                class: 'national_id',
                columns: [{ service: 'crm', table: 'people', column: 'ssn' }],
              },
            ],
          } as unknown as MaskedColumn),
        ],
        services: [],
      } as unknown as MaskingFacts;
      const [open] = store.detail!.controls;
      expect(open.status).toBe('fail');
      expect(open.detail).toContain('users.ssn');
    });

    it('groups by vertical in catalog order', () => {
      store.load();
      expect(store.groups.map(g => g.vertical)).toEqual([
        'healthcare',
        'payments',
        'general',
      ]);
      expect(store.groups[2].baselines.map(b => b.id)).toEqual([
        'soc2',
        'iso27001',
      ]);
    });

    it('marks a failed list so the page can offer retry', () => {
      api['list'].mockReturnValue(throwError(() => ({ status: 500 })));
      store.load();
      expect(store.loadFailed).toBe(true);
      expect(store.loading).toBe(false);
      expect(store.loadError).toBeNull();
    });

    it("keeps the server's reason when the list fails with one", () => {
      const notSetUp = normalizeError(
        new HttpErrorResponse({
          status: 503,
          error: {
            error: {
              code: 503,
              message:
                'Data Masking is not set up yet. Run: php artisan df:masking setup',
            },
          },
        })
      );
      api['list'].mockReturnValue(throwError(() => notSetUp));
      store.load();
      expect(store.loadError).toBe(
        'Data Masking is not set up yet. Run: php artisan df:masking setup'
      );
    });

    it('a slow detail for a baseline already left never fails the new one', () => {
      store.load('soc2');
      const slow = new Subject<BaselineDetail>();
      api['get']
        .mockReturnValueOnce(slow)
        .mockReturnValueOnce(of(detail({ id: 'hipaa' })));
      store.select('iso27001');
      store.select('hipaa');
      slow.error({ status: 500 });
      expect(store.detailFailed).toBe(false);
      expect(store.detail?.id).toBe('hipaa');
    });

    it('keeps the rail score in step with a fresh detail', () => {
      store.load('hipaa');
      const hipaa = store.baselines!.find(b => b.id === 'hipaa')!;
      // detail(): 1 pass, 2 fail, 1 manual, 1 n/a
      expect(hipaa.score.pass).toBe(1);
      expect(hipaa.score.fail).toBe(2);
      expect(hipaa.score.manual).toBe(1);
    });
  });

  describe('apply', () => {
    beforeEach(() => store.load('hipaa'));

    it('adopts, refreshes every score, and says so', () => {
      const stale = detail({ id: 'soc2' });
      store.details.set('soc2', stale);
      api['apply'].mockReturnValue(of(detail({ adopted: true, changes: [] })));
      store.apply('hipaa').subscribe();
      expect(api['apply']).toHaveBeenCalledWith('hipaa');
      // Settings are instance-wide: other cached checks are stale.
      expect(store.details.get('soc2')).not.toBe(stale);
      expect(store.detail?.adopted).toBe(true);
      expect(api['list']).toHaveBeenCalledTimes(2);
      expect(masking['overview']).toHaveBeenCalledTimes(2);
      expect(snack.openSnackBar).toHaveBeenCalledWith(
        'HIPAA applied',
        'success'
      );
      expect(store.busy).toBeNull();
    });

    it('reads the scores of the other baselines again', () => {
      api['apply'].mockReturnValue(of(detail({ adopted: true, changes: [] })));
      store.apply('hipaa').subscribe();
      expect([...store.details.keys()]).toEqual(
        expect.arrayContaining(store.baselines!.map(({ id }) => id))
      );
    });

    it('on a never-scanned instance says the scan started, polls it, then re-reads the checks', fakeAsync(() => {
      masking['overview'].mockReturnValue(
        of(overview('preview', { finishedAt: null, columns: 0 }))
      );
      store.load('hipaa');
      expect(store.neverScanned).toBe(true);
      store.details.set('soc2', detail({ id: 'soc2' }));
      api['apply'].mockReturnValue(
        of({ ...detail({ adopted: true, changes: [] }), scanStarted: true })
      );
      // The server just started the scan.
      masking['overview'].mockReturnValue(
        of(
          overview('preview', {
            status: 'running',
            progress: 40,
            finishedAt: null,
          })
        )
      );
      store.apply('hipaa').subscribe();
      expect(snack.openSnackBar).toHaveBeenCalledWith(
        'HIPAA applied. Scanning…',
        'success'
      );
      expect(store.scanning).toBe(true);
      expect(store.scanProgress).toBe(40);
      api['get'].mockClear();
      api['list'].mockClear();
      tick(SCAN_POLL_MS);
      expect(store.scanning).toBe(true);
      expect(api['get']).not.toHaveBeenCalled();
      // The scan finishes: the checks are read again.
      masking['overview'].mockReturnValue(of(overview('preview')));
      tick(SCAN_POLL_MS);
      expect(store.scanning).toBe(false);
      expect(store.neverScanned).toBe(false);
      expect(api['get']).toHaveBeenCalledWith('hipaa');
      expect(api['list']).toHaveBeenCalledTimes(1);
      const calls = masking['overview'].mock.calls.length;
      tick(SCAN_POLL_MS * 3);
      expect(masking['overview'].mock.calls.length).toBe(calls);
      discardPeriodicTasks();
    }));

    it('shows the scan Apply started even before the overview reports it running', fakeAsync(() => {
      masking['overview'].mockReturnValue(
        of(overview('preview', { finishedAt: null, columns: 0 }))
      );
      store.load('hipaa');
      api['apply'].mockReturnValue(
        of({ ...detail({ adopted: true, changes: [] }), scanStarted: true })
      );
      store.apply('hipaa').subscribe();
      // The overview still says idle and never scanned: the scan is queued.
      expect(store.scanning).toBe(true);
      api['get'].mockClear();
      masking['overview'].mockReturnValue(of(overview('preview')));
      tick(SCAN_POLL_MS);
      expect(store.scanning).toBe(false);
      expect(api['get']).toHaveBeenCalledWith('hipaa');
      discardPeriodicTasks();
    }));

    it('keeps what it had and toasts once on failure', () => {
      const before = store.detail;
      api['apply'].mockReturnValue(throwError(() => ({ status: 403 })));
      store.apply('hipaa').subscribe({ error: () => undefined });
      expect(store.detail).toBe(before);
      expect(snack.openError).toHaveBeenCalledTimes(1);
      expect(store.busy).toBeNull();
    });
  });

  describe('the scan', () => {
    it('a scan that found no columns counts as none', () => {
      masking['overview'].mockReturnValue(
        of({
          ...overview('off', { columns: 0 }),
          counts: { masked: 0, review: 0, clear: 0 },
        })
      );
      store.load('hipaa');
      expect(store.neverScanned).toBe(true);
    });

    it('knows that nothing was scanned yet, and copes with not knowing', () => {
      masking['overview'].mockReturnValue(
        of(overview('off', { finishedAt: null, columns: 0 }))
      );
      store.load('hipaa');
      expect(store.neverScanned).toBe(true);
      masking['overview'].mockReturnValue(throwError(() => ({ status: 503 })));
      store.load('hipaa');
    });

    it('shows a scan already running when the page opens, and stops polling on destroy', fakeAsync(() => {
      masking['overview'].mockReturnValue(
        of(overview('preview', { status: 'running', progress: null }))
      );
      store.load('hipaa');
      expect(store.scanning).toBe(true);
      expect(store.scanProgress).toBeNull();
      store.ngOnDestroy();
      const calls = masking['overview'].mock.calls.length;
      tick(SCAN_POLL_MS * 2);
      expect(masking['overview'].mock.calls.length).toBe(calls);
    }));
  });

  it('stop tracking clears the tracked state and reloads the checks', () => {
    api['get'].mockImplementation((id: string) =>
      of(detail({ id, name: 'PCI DSS', adopted: true }))
    );
    store.load('pci_dss');
    expect(store.selected?.adopted).toBe(true);
    api['get'].mockReset();
    api['get'].mockReturnValue(new Subject<BaselineDetail>());
    store.stopTracking('pci_dss');
    expect(api['stopTracking']).toHaveBeenCalledWith('pci_dss');
    expect(store.baselines!.find(b => b.id === 'pci_dss')!.adopted).toBe(false);
    expect(api['get']).toHaveBeenCalledWith('pci_dss');
    expect(snack.openSnackBar).toHaveBeenCalledWith(
      'Stopped tracking PCI DSS. Its settings and rules stay.',
      'success'
    );
  });

  describe('what holds now', () => {
    const settings = () =>
      detail({
        controls: [
          control({ id: 'masking.mode', status: 'fail' }),
          control({ id: 'access.ai' }),
          control({ id: 'platform.https' }),
        ],
      });

    it('reads the other baselines for their scores, quietly', () => {
      api['get'].mockImplementation((id: string) => of({ ...settings(), id }));
      store.load('hipaa');
      expect(api['get']).toHaveBeenCalledWith('soc2', true);
      const soc2 = store.baselines!.find(b => b.id === 'soc2')!;
      expect(store.countsOf(soc2)).toEqual(
        expect.objectContaining({ pass: 1, inactive: 1, checked: 3 })
      );
    });

    it('shows no score it does not know', () => {
      api['get'].mockReturnValue(new Subject());
      store.load('hipaa');
      expect(store.countsOf(store.baselines![0])).toBeNull();
      masking['overview'].mockReturnValue(of(overview('on')));
      store.load('hipaa');
      expect(store.countsOf(store.baselines![0])?.checked).toBe(12);
    });

    it('a fix sends its one setting and says what the check reads then', () => {
      api['get'].mockImplementation((id: string) => of({ ...settings(), id }));
      store.load('hipaa');
      store.facts = {
        access: { ai: 'same_as_admins', admins: { mode: 'all' }, roles: [] },
      } as never;
      store.runFix('access.ai', {
        change: 'ai',
        params: {},
        access: { ai: 'masked' },
        affected: [],
      });
      expect(masking['updateAccess'].mock.calls[0][0].ai).toBe('masked');
      expect(api['apply']).not.toHaveBeenCalled();
      // Says that it does not count yet, and offers the way back.
      expect(undoToast.open).toHaveBeenCalledWith(
        expect.stringContaining('Saved.'),
        expect.any(String),
        expect.any(Function),
        false
      );
      undoToast.open.mock.calls[0][2]();
      expect(masking['updateAccess'].mock.calls[1][0].ai).toBe(
        'same_as_admins'
      );
    });
  });

  it('speaks of new keys and names where values are set reader by reader', () => {
    masking['overview'].mockReturnValue(
      of({ ...overview('on'), features: ['callers'] })
    );
    api['get'].mockReturnValue(
      of(
        detail({
          controls: [
            control({ code: 'ok', detail: 'Masking is on.' }),
            control({
              id: 'access.ai',
              status: 'fail',
              code: 'waits_for_masking',
              detail: 'Set, but masking is off.',
            }),
          ],
        })
      )
    );
    store.load('hipaa');
    const [mode, ai] = store.detail!.controls;
    expect(mode.detail).toBe('New keys get covered values.');
    expect(ai.detail).toBe(
      'First mask new keys. Until then this setting changes nothing for anybody.'
    );
    expect(store.plain(mode)).toBeNull();
    expect(store.exportFacts.mode).toBe('new keys covered');
    expect(mode.title).toBe(control().title);
    // Somebody still gets real values: then only new keys pass the check.
    const values = realValues(
      [
        valuesCaller('key', '4', {
          name: 'Front desk',
          reads: [reads('crm', 'users', { ssn: 'real' })],
        }),
      ],
      { byCaller: true }
    );
    Object.assign(store, { facts: { all: [], values } });
    expect(store.detail!.controls[0].title).toBe('New keys get covered values');
  });

  describe('export', () => {
    const saved = () => {
      const save = fileUtils.saveRawAsFile as jest.Mock;
      expect(save).toHaveBeenCalledTimes(1);
      return save.mock.calls[0] as string[];
    };
    const withSetting = () =>
      detail({
        controls: [
          control({ id: 'access.ai', title: 'AI gets masked values' }),
          control({ id: 'platform.https', title: 'HTTPS' }),
        ],
      });

    it('the JSON is the server file with the checks as they hold now', () => {
      api['get'].mockReturnValue(of(withSetting()));
      api['report'].mockReturnValue(
        of(
          JSON.stringify({
            generated_at: 'then',
            score: { pass: 2 },
            controls: [
              { id: 'access.ai', status: 'pass' },
              { id: 'platform.https', status: 'pass' },
            ],
          })
        )
      );
      store.exportReport('hipaa', 'json');
      const [text, name, type] = saved();
      const file = JSON.parse(text);
      expect(file.generated_at).toBe('then');
      expect(file.controls.map((c: { status: string }) => c.status)).toEqual([
        'not in force',
        'pass',
      ]);
      expect(file.controls[0].detail).toBe(
        'Not in force: masking is in Preview.'
      );
      expect(file.score.pass).toBe(1);
      expect(file.score.not_in_force).toBe(1);
      expect(file.prepared_by).toBe('Ada (ada@example.com)');
      expect(name).toMatch(
        /^dreamfactory-hipaa-baseline-\d{4}-\d{2}-\d{2}\.json$/
      );
      expect(type).toBe('json');
      expect(store.busy).toBeNull();
      expect(snack.openSnackBar).toHaveBeenCalledWith(
        `Saved as ${name}`,
        'success'
      );
    });

    it('the CSV is written here and says the same', () => {
      api['get'].mockReturnValue(of(withSetting()));
      store.exportReport('hipaa', 'csv');
      expect(api['report']).not.toHaveBeenCalled();
      const [, ai, https] = saved()[0].split('\n');
      expect(ai).toContain(',not in force,');
      expect(ai).toContain(',preview');
      expect(https).toContain(',pass,');
    });

    it('nothing is saved when the masking mode cannot be read', () => {
      masking['overview'].mockReturnValue(throwError(() => ({ status: 500 })));
      store.exportReport('hipaa', 'csv');
      expect(fileUtils.saveRawAsFile).not.toHaveBeenCalled();
      expect(snack.openError).toHaveBeenCalledTimes(1);
    });

    it('surfaces the server message from a text error body', () => {
      api['report'].mockReturnValue(
        throwError(
          () =>
            new HttpErrorResponse({
              status: 403,
              error: JSON.stringify({
                error: { code: 403, message: 'Not allowed' },
              }),
            })
        )
      );
      store.exportReport('hipaa', 'json');
      expect(snack.openError).toHaveBeenCalledWith(
        expect.objectContaining({ status: 403, message: 'Not allowed' })
      );
      expect(fileUtils.saveRawAsFile).not.toHaveBeenCalled();
    });
  });

  describe('helpers', () => {
    it('turns a fix route into router commands, in-app only', () => {
      expect(fixLink('/api-security/data-masking?tab=access')).toEqual({
        path: '/api-security/data-masking',
        query: { tab: 'access' },
      });
      expect(fixLink('api-security/rate-limiting')).toEqual({
        path: '/api-security/rate-limiting',
        query: {},
      });
      expect(fixLink('#/system-settings/cors')).toEqual({
        path: '/system-settings/cors',
        query: {},
      });
      expect(fixLink('/dreamfactory/dist/#/admin-settings/admins')).toEqual({
        path: '/admin-settings/admins',
        query: {},
      });
      expect(fixLink('https://evil.example/x')).toBeNull();
      expect(fixLink('javascript:alert(1)')).toBeNull();
      expect(fixLink('//evil.example')).toBeNull();
      expect(fixLink('')).toBeNull();
      expect(fixLink(null)).toBeNull();
      expect(fixLink('/')).toBeNull();
    });

    it('leaves non-text errors alone', () => {
      const e = { status: 500 };
      expect(parseTextError(e)).toBe(e);
      const bad = new HttpErrorResponse({ status: 502, error: '<html>' });
      expect(parseTextError(bad)).toBe(bad);
      const html = normalizeError(bad);
      expect(parseTextError(html)).toBe(html);
    });

    it('reads the envelope out of an already-normalized text error', () => {
      const appError = normalizeError(
        new HttpErrorResponse({
          status: 404,
          url: '/api/v2/system/security_baseline/x/report',
          error: JSON.stringify({
            error: { code: 404, message: 'Baseline not found' },
          }),
        })
      );
      expect(appError.message).toBe('errors.notFound');
      expect(parseTextError(appError)).toEqual(
        expect.objectContaining({ status: 404, message: 'Baseline not found' })
      );
    });
  });
});

// --------------------------------------------------------------------------
// Report download errors through the app's real interceptor chain (RU-10).
// --------------------------------------------------------------------------
describe('What the checks say after a change', () => {
  const change = { changes: [], newKeys: 'masked' as const };
  const open = (id: string, over = {}) =>
    control({ id, title: id, status: 'fail', ...over });
  const d = detail({
    controls: [
      open('masking.mode'),
      open('access.ai'),
      open('access.admins_all'),
      open('masking.format', { code: 'waits_for_masking', status: 'inactive' }),
      open('platform.https'),
      control({ id: 'access.grant_expiry' }),
    ],
  });
  const ask = (answers: Record<string, string | null>, request = change) => {
    const openAfter = jest.fn((_: string, id: string) =>
      id in answers ? of(answers[id]) : throwError(() => new Error('no'))
    );
    const store = Object.create(ComplianceStore.prototype);
    store.api = { openAfter };
    let said: unknown;
    ComplianceStore.prototype.checksAfter
      .call(store, d, 'masking.mode', request)
      .subscribe(one => (said = one));
    return { said, asked: openAfter.mock.calls.map(call => call[1]) };
  };
  const answers = {
    'masking.mode': null,
    'access.ai': 'One role.',
    'access.admins_all': null,
  };

  it('asks for the open ones about real values, and names what passes', () => {
    const { said, asked } = ask(answers);
    expect(asked).toEqual(['masking.mode', 'access.ai', 'access.admins_all']);
    expect(said).toEqual({
      open: null,
      passes: ['masking.mode', 'access.admins_all', 'masking.format'],
    });
  });

  it('counts none that waits for masking while new keys stay real', () => {
    const { said } = ask(answers, { changes: [] } as never);
    expect(said).toMatchObject({
      passes: ['masking.mode', 'access.admins_all'],
    });
  });

  it('names none as long as one answer is missing', () => {
    expect(ask({ 'masking.mode': 'One role.' }).said).toEqual({
      open: 'One role.',
      passes: null,
    });
  });
});

describe('ComplianceStore export errors (real interceptors)', () => {
  it("shows the server's message when the evidence report fails", () => {
    const snack = { openSnackBar: jest.fn(), openError: jest.fn() };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [cpTransloco()],
      providers: [
        NO_HISTORY,
        provideRealValues(),
        provideRouter([]),
        provideHttpClient(
          withInterceptors([caseInterceptor, errorInterceptor])
        ),
        provideHttpClientTesting(),
        ComplianceStore,
        DfComplianceApiService,
        { provide: DfSnackbarService, useValue: snack },
        {
          provide: DfUserDataService,
          useValue: {
            clearToken: jest.fn(),
            userData: null,
            userData$: NEVER,
          },
        },
        { provide: DfTrialService, useValue: { markLocked: jest.fn() } },
        {
          provide: DfDataMaskingApiService,
          useValue: { overview: jest.fn(() => of(overview('preview'))) },
        },
      ],
    });
    TestBed.inject(HttpClient);
    const http = TestBed.inject(HttpTestingController);
    const store = TestBed.inject(ComplianceStore);
    store.exportReport('hipaa', 'json');
    http
      .expectOne(r => r.url.endsWith('/security_baseline/hipaa'))
      .flush(detail());
    const req = http.expectOne(r =>
      r.url.includes('/security_baseline/hipaa/report')
    );
    // DreamFactory's JSON error envelope; responseType 'text' hands it to
    // the app as a string, and the error interceptor normalizes it first.
    req.flush(
      JSON.stringify({
        error: { code: 403, message: 'Not allowed to export this baseline' },
      }),
      { status: 403, statusText: 'Forbidden' }
    );
    expect(snack.openError).toHaveBeenCalledTimes(1);
    expect(snack.openError.mock.calls[0][0].message).toBe(
      'Not allowed to export this baseline'
    );
    expect(fileUtils.saveRawAsFile).not.toHaveBeenCalled();
    http.verify();
  });
});

describe('ComplianceStore writes refused with 403 (real interceptors)', () => {
  const MESSAGE =
    'Only a system administrator can change Compliance baselines.';
  let store: ComplianceStore;
  let http: HttpTestingController;
  let snack: { openSnackBar: jest.Mock; openError: jest.Mock };
  let user: {
    clearToken: jest.Mock;
    userData: null;
    userData$: Observable<never>;
  };

  beforeEach(() => {
    snack = { openSnackBar: jest.fn(), openError: jest.fn() };
    user = { clearToken: jest.fn(), userData: null, userData$: NEVER };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [cpTransloco()],
      providers: [
        NO_HISTORY,
        provideRealValues(),
        provideRouter([]),
        provideHttpClient(
          withInterceptors([caseInterceptor, errorInterceptor])
        ),
        provideHttpClientTesting(),
        ComplianceStore,
        DfComplianceApiService,
        { provide: DfSnackbarService, useValue: snack },
        { provide: DfUserDataService, useValue: user },
        { provide: DfTrialService, useValue: { markLocked: jest.fn() } },
        {
          provide: DfDataMaskingApiService,
          useValue: { overview: jest.fn(() => of(overview('preview'))) },
        },
      ],
    });
    TestBed.inject(HttpClient);
    http = TestBed.inject(HttpTestingController);
    store = TestBed.inject(ComplianceStore);
    store.load('hipaa');
    http
      .expectOne(r => r.url.endsWith('/security_baseline'))
      .flush({ resource: [{ ...summary(), adopted: true }] });
    http
      .expectOne(r => r.url.endsWith('/security_baseline/hipaa'))
      .flush({ ...detail(), adopted: true });
  });

  afterEach(() => http.verify());

  const forbid = (method: string) =>
    http
      .expectOne(r => r.method === method)
      .flush(
        { error: { code: 403, message: MESSAGE, status_code: 403 } },
        { status: 403, statusText: 'Forbidden' }
      );

  const expectServerToast = () => {
    expect(snack.openError).toHaveBeenCalledTimes(1);
    expect(snack.openError.mock.calls[0][0].message).toBe(MESSAGE);
    expect(user.clearToken).not.toHaveBeenCalled();
    expect(snack.openSnackBar).not.toHaveBeenCalled();
  };

  it('apply: the checks and tracking stay as the server has them', () => {
    const before = store.detail;
    store.apply('hipaa').subscribe({ error: () => undefined });
    forbid('POST');
    expect(store.detail).toBe(before);
    expect(store.busy).toBeNull();
    expectServerToast();
  });

  it('stop tracking: still tracked', () => {
    store.stopTracking('hipaa');
    forbid('DELETE');
    expect(store.selected?.adopted).toBe(true);
    expect(store.baselines?.[0].adopted).toBe(true);
    expect(store.busy).toBeNull();
    expectServerToast();
  });
});
