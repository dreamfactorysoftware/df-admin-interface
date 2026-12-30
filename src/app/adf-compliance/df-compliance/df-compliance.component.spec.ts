import {
  provideRealValues,
  reads,
  realValues,
  valuesCaller,
} from 'src/app/shared/access/real-values.fixture';
import { column } from 'src/app/adf-data-masking/dm-testing';
import { Component, Input } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DfPaywallComponent } from 'src/app/shared/components/df-paywall/df-paywall.component';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { By } from '@angular/platform-browser';
import {
  ActivatedRoute,
  ParamMap,
  Router,
  convertToParamMap,
  provideRouter,
} from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { BehaviorSubject, of, throwError } from 'rxjs';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { DfDataMaskingApiService } from 'src/app/adf-data-masking/data-masking-api.service';
import * as fileUtils from 'src/app/shared/utilities/file';
import { DfQuestionsService } from 'src/app/adf-rules/questions.service';
import { DfRulesService } from 'src/app/shared/rules/df-rules.service';
import { DfComplianceComponent } from './df-compliance.component';
import {
  DfMaskingImpactService,
  MaskingFacts,
} from 'src/app/adf-data-masking/masking-impact.service';
import { DfSystemConfigDataService } from 'src/app/shared/services/df-system-config-data.service';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { TableReadersService } from 'src/app/adf-data-explorer/services/table-readers.service';
import { DfComplianceApiService } from '../compliance-api.service';
import {
  control,
  cpTransloco,
  detail,
  overview,
  summary,
} from '../compliance-testing';
import { BaselineDetail } from '../compliance.types';

jest.mock('src/app/shared/utilities/file', () => ({
  saveRawAsFile: jest.fn(),
}));

/** The shared paywall tracks a hit and boots Calendly: stubbed here. */
@Component({ selector: 'df-paywall', standalone: true, template: '' })
class StubPaywallComponent {
  @Input() serviceName = '';
}

const facts = () =>
  ({
    overview: overview('preview'),
    services: [{ service: 'crm', label: 'CRM', tables: [{ name: 'a' }] }],
    all: [],
    access: { admins: { mode: 'all', grants: [] }, roles: [], version: 'v' },
    values: realValues([
      valuesCaller('agent', 'mcp:1:key:1', {
        name: 'Bot',
        reads: [reads('crm', 'a', { ssn: 'real' })],
      }),
    ]),
    impact: {
      scanned: 40,
      columns: [],
      databases: 1,
      readers: [],
      unread: [],
      unchecked: 0,
      notChecked: 0,
    },
  }) as unknown as MaskingFacts;

describe('DfComplianceComponent', () => {
  afterEach(() => localStorage.clear());

  let fixture: ComponentFixture<DfComplianceComponent>;
  let api: Record<string, jest.Mock>;
  let masking: {
    overview: jest.Mock;
    setMode: jest.Mock;
    tableCount: jest.Mock;
    activity: jest.Mock;
  };
  let dialog: { open: jest.Mock };
  let closeWith: unknown;
  let query: BehaviorSubject<ParamMap>;
  let hipaa: BaselineDetail;

  const el = () => fixture.nativeElement as HTMLElement;
  const q = (id: string) =>
    el().querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

  function create(params: Record<string, string> = {}, access = 'ok') {
    query = new BehaviorSubject(convertToParamMap(params));
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: {
        data: of({ data: access }),
        queryParamMap: query,
        snapshot: { queryParamMap: convertToParamMap(params) },
      },
    });
    fixture = TestBed.createComponent(DfComplianceComponent);
    fixture.detectChanges();
  }

  beforeEach(() => {
    hipaa = detail();
    api = {
      list: jest.fn(() =>
        of([
          summary(),
          summary({
            id: 'pci_dss',
            name: 'PCI DSS',
            vertical: 'payments',
            adopted: true,
            score: { pass: 7, fail: 5, manual: 1, total: 13 },
          }),
          summary({ id: 'soc2', name: 'SOC 2', vertical: 'general' }),
        ])
      ),
      get: jest.fn((id: string) =>
        of(
          id === 'hipaa'
            ? hipaa
            : detail({ id, name: id === 'soc2' ? 'SOC 2' : 'PCI DSS' })
        )
      ),
      apply: jest.fn(() => of(detail({ adopted: true, changes: [] }))),
      stopTracking: jest.fn(() => of({})),
      report: jest.fn(() => of('control,status\n')),
      requestLog: jest.fn(() => of(null)),
      asked: jest.fn(() => of([])),
      keepAsked: jest.fn((change: (asked: unknown[]) => unknown[]) =>
        of(change([]))
      ),
    };
    masking = {
      overview: jest.fn(() => of(overview('preview'))),
      setMode: jest.fn(() => of(overview('on'))),
      tableCount: jest.fn(() => of(0)),
      activity: jest.fn(() => of({ events: [], hasMore: false })),
    };
    closeWith = undefined;
    dialog = {
      open: jest.fn(() => ({ afterClosed: () => of(closeWith) })),
    };
    TestBed.configureTestingModule({
      imports: [DfComplianceComponent, NoopAnimationsModule, cpTransloco()],
      providers: [
        provideRealValues(),
        // The first sheet of the report has tests of its own.
        {
          provide: DfRulesService,
          useValue: { state: () => 'reading', book: () => null },
        },
        { provide: DfQuestionsService, useValue: { live$: of(null) } },
        provideRouter([]),
        { provide: DfComplianceApiService, useValue: api },
        { provide: DfDataMaskingApiService, useValue: masking },
        {
          provide: DfMaskingImpactService,
          useValue: { load: () => of(facts()) },
        },
        {
          provide: TableReadersService,
          useValue: {
            sources: () =>
              of({
                keys: [],
                roles: [],
                people: [],
                admins: [],
                agents: [],
                servers: [],
                values: realValues(),
              }),
          },
        },
        { provide: DfUserDataService, useValue: { userData: { name: 'Ada' } } },
        { provide: DfSystemConfigDataService, useValue: { environment: {} } },
        {
          provide: DfSnackbarService,
          useValue: { openSnackBar: jest.fn(), openError: jest.fn() },
        },
      ],
    });
    TestBed.overrideProvider(MatDialog, { useValue: dialog });
  });

  it('asks once for the kind of organization where none is followed', () => {
    api['list'].mockReturnValue(
      of([
        summary({ id: 'hipaa', adopted: false }),
        summary({ id: 'pci_dss', vertical: 'payments', adopted: false }),
      ])
    );
    create();
    expect(q('cp-ask-kind')).not.toBeNull();
    expect(api['get']).not.toHaveBeenCalled();
    q('cp-kind-payments')!.click();
    fixture.detectChanges();
    expect(q('cp-ask-kind')).toBeNull();
    expect(api['get']).toHaveBeenCalledWith('pci_dss');
    // The next visit opens it.
    expect(localStorage.getItem('complianceBaseline')).toBe('pci_dss');
  });

  it('groups baselines by vertical in the rail, with scores', () => {
    create({ baseline: 'hipaa' });
    const heads = Array.from(el().querySelectorAll('.rail-vertical')).map(h =>
      h.textContent?.replace(/\s+/g, ' ').trim()
    );
    expect(heads).toEqual(['Healthcare', 'Payments', 'General']);
    const pci = q('cp-rail-pci_dss')!;
    expect(pci.querySelector('.rail-score')?.textContent).toBe('0/3');
    expect(pci.querySelector('.rail-tracking')).toBeTruthy();
    expect(pci.getAttribute('aria-label')).toBe(
      'PCI DSS, Tracking, 0 of 3 checks pass'
    );
    expect(q('cp-rail-hipaa')!.getAttribute('aria-current')).toBe('true');
  });

  it('shows the score of automated checks only', () => {
    masking.overview.mockReturnValue(of(overview('on')));
    create({ baseline: 'hipaa' });
    expect(q('cp-score')!.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      '1 of 3'
    );
    expect(q('cp-rest')!.textContent?.trim()).toBe('2 not met');
    const meter = el().querySelector('[role="meter"]')!;
    expect(meter.getAttribute('aria-valuenow')).toBe('1');
    expect(meter.getAttribute('aria-valuemax')).toBe('3');
    expect(meter.getAttribute('aria-label')).toBe('1 of 3 checks pass');
  });

  it('gives each check a spoken status, refs as chips and at most one action', () => {
    create({ baseline: 'hipaa' });
    const review = q('cp-control-masking.review')!;
    expect(review.querySelector('.cdk-visually-hidden')?.textContent).toBe(
      'Not met:'
    );
    expect(review.querySelector('.c-detail')?.textContent).toBe(
      'The scan took these columns for personal data, and nobody has decided about them.'
    );
    expect(review.querySelector('[data-testid="cp-stake"]')?.textContent).toBe(
      'For someone who knows the data.'
    );
    expect(
      Array.from(review.querySelectorAll('.ref')).map(r => r.textContent)
    ).toEqual(['45 CFR 164.514(b)']);
    const fix = review.querySelector('[data-testid="cp-fix"]')!;
    expect(fix.getAttribute('href')).toBe(
      '/api-security/data-masking?tab=columns'
    );
    expect(fix.getAttribute('aria-label')).toBe('Fix: Review queue is empty');
    // The button says that the reader can do it.
    expect(
      q('cp-control-access.ai')!.querySelector('[data-testid="cp-stake"]')
    ).toBeNull();
    // Its own setting, not all of Apply.
    (
      q('cp-control-access.ai')!.querySelector(
        '[data-testid="cp-fix"]'
      ) as HTMLElement
    ).click();
    const data = dialog.open.mock.calls[0][1].data;
    expect(data.fix.access).toEqual({ ai: 'masked' });
    expect(data.fix.affected).toEqual(['Bot']);
    // Set, but Preview masks nothing: neither green nor counted.
    const mode = q('cp-control-masking.mode')!;
    expect(mode.classList).toContain('is-inactive');
    expect(mode.querySelector('.df-square')?.getAttribute('data-st')).toBe(
      'warn'
    );
    // n/a trails the checks that count.
    const ids = Array.from(
      q('cp-controls')!.querySelectorAll('[data-testid^="cp-control-"]')
    ).map(li => li.getAttribute('data-testid'));
    expect(ids[ids.length - 1]).toBe('cp-control-platform.rate_limit');
  });

  it('keeps manual checks collapsed at the end until asked', () => {
    create({ baseline: 'hipaa' });
    expect(q('cp-control-manual.encryption')).toBeNull();
    const toggle = q('cp-manual-toggle')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.textContent).toContain('Manual checks');
    toggle.click();
    fixture.detectChanges();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(q('cp-control-manual.encryption')).toBeTruthy();
  });

  it('Apply confirms with exactly the server changes', () => {
    create({ baseline: 'hipaa' });
    expect(q('cp-apply')!.textContent).toContain('Apply HIPAA');
    closeWith = true;
    q('cp-apply')!.click();
    const data = dialog.open.mock.calls[0][1].data;
    expect(data.name).toBe('HIPAA');
    expect(data.changes).toEqual(hipaa.changes);
    expect(api['apply']).toHaveBeenCalledWith('hipaa');
  });

  it('counts no rule that matches nothing, and offers no Apply for only those', () => {
    const idle = { id: 'rule:0', text: 'A rule', matches: 0, new: 0 };
    const mode = { id: 'mode', text: 'Masking mode: Preview' };
    hipaa = detail({ changes: [mode, idle] });
    create({ baseline: 'hipaa' });
    expect(fixture.componentInstance.matter(hipaa)).toEqual([mode]);
    q('cp-apply')!.click();
    const { changes, idle: rest } = dialog.open.mock.calls[0][1].data;
    expect([changes, rest]).toEqual([[mode], [idle]]);
  });

  it('offers no Apply where only rules that match nothing are left', () => {
    const idle = { id: 'rule:0', text: 'A rule', matches: 0, new: 0 };
    hipaa = detail({ changes: [idle] });
    masking.overview.mockReturnValue(
      of({ ...overview('on'), features: ['baseline_chosen'] })
    );
    create({ baseline: 'hipaa' });
    expect(q('cp-apply')).toBeNull();
  });

  it('a tracked baseline with nothing to change or fix has no Apply, but Stop tracking', () => {
    hipaa = detail({
      adopted: true,
      adoptedAt: '2026-10-20T10:00:00Z',
      changes: [],
      controls: detail().controls.map(c =>
        c.fix.kind === 'apply' ? { ...c, status: 'pass' as const } : c
      ),
    });
    create({ baseline: 'hipaa' });
    expect(q('cp-apply')).toBeNull();
    expect(q('cp-tracking')!.textContent).toContain('Tracking');
    q('cp-stop')!.click();
    expect(api['stopTracking']).toHaveBeenCalledWith('hipaa');
  });

  it('a tracked baseline has no Apply where the server lists nothing it would do', () => {
    hipaa = detail({ adopted: true, changes: [] });
    masking.overview.mockReturnValue(
      of({ ...overview('preview'), features: ['baseline_chosen'] })
    );
    create({ baseline: 'hipaa' });
    expect(q('cp-apply')).toBeNull();
    expect(q('cp-stop')).toBeTruthy();
  });

  it('a server setting offers ready text for whoever runs the server', () => {
    hipaa = detail({
      controls: [
        control({
          id: 'platform.https',
          title: 'API served over HTTPS',
          status: 'fail',
          detail: 'Set APP_URL.',
          fix: { kind: 'none', route: null },
        }),
      ],
    });
    create({ baseline: 'hipaa' });
    q('cp-ask')!.click();
    const { text } = dialog.open.mock.calls[0][1].data;
    expect(text).toContain('Check: API served over HTTPS (HIPAA baseline)');
    expect(text).toContain('Found: Set APP_URL.');
    expect(text).toContain('compliance?baseline=hipaa');

    // In words first, with the exact setting one click away.
    const row = q('cp-control-platform.https')!;
    expect(row.querySelector('.c-detail')?.textContent).toContain('not https');
    expect(row.textContent).not.toContain('APP_URL');
    q('cp-exact')!.click();
    fixture.detectChanges();
    expect(q('cp-exact-text')!.textContent).toContain('Set APP_URL.');

    // The line remembers who was asked.
    dialog.open.mock.calls[0][1].data.note(' Tom ');
    fixture.detectChanges();
    expect(q('cp-asked')!.textContent).toMatch(/^Asked Tom, .+ \(Ada\)$/);
    expect(q('cp-ask')!.textContent).toContain('Ask again');
  });

  it('the line about logged reads knows the request log', () => {
    hipaa = detail({
      controls: [
        control({ id: 'platform.audit', status: 'fail', detail: 'No log.' }),
      ],
    });
    create({ baseline: 'hipaa' });
    const line = () =>
      q('cp-control-platform.audit')!.querySelector('.c-detail')!.textContent;
    expect(line()).toContain('It cannot be made up for later.');
    fixture.componentInstance.store.requestLog = {
      since: new Date(2026, 11, 25, 20),
      days: 90,
    };
    fixture.detectChanges();
    expect(line()).toContain('since Dec 25, 2026, 20:00');
    expect(line()).toContain('after 90 days');
    expect(line()).not.toContain('made up');
  });

  it('a database without tables keeps no check open by itself', () => {
    masking.overview.mockReturnValue(of(overview('on')));
    const all = facts();
    all.services = [
      {
        service: 'crm',
        label: 'CRM',
        scannedAt: new Date().toISOString(),
        tables: [{ name: 'a' }],
      },
      { service: 'db', label: 'Local', scannedAt: null, tables: [] },
    ] as unknown as MaskingFacts['services'];
    TestBed.overrideProvider(DfMaskingImpactService, {
      useValue: { load: () => of(all) },
    });
    hipaa = detail({
      controls: [
        control({
          status: 'fail',
          detail:
            'Masking is on, but 1 database has never been scanned: Local.',
        }),
      ],
    });
    create({ baseline: 'hipaa' });
    expect(masking.tableCount.mock.calls).toEqual([['db']]);
    fixture.detectChanges();
    expect(q('cp-control-masking.mode')!.classList).toContain('is-pass');
  });

  it('starts at the first open point for whoever came for those', () => {
    jest.useFakeTimers();
    create({ baseline: 'hipaa', at: 'open' });
    document.body.append(el());
    jest.runOnlyPendingTimers();
    const first = q('cp-group-fail-high')!.querySelector('h3');
    expect(document.activeElement).toBe(first);
    expect(first?.textContent).toMatch(/^High, not met: \d$/);
    el().remove();
    jest.useRealTimers();
  });

  it('puts open checks before all others, by how much is at stake', () => {
    create({ baseline: 'hipaa' });
    const groups = Array.from(
      el().querySelectorAll('[data-testid^="cp-group-"]')
    ).map(g => g.getAttribute('data-testid'));
    expect(groups).toEqual([
      'cp-group-fail-high',
      'cp-group-fail-medium',
      'cp-group-inactive',
      'cp-group-na',
    ]);
  });

  it('the report says who gets real values and what is open, and claims nothing', () => {
    create({ baseline: 'hipaa', report: '1' });
    const text = q('cp-report')!.textContent!.replace(/\s+/g, ' ');
    expect(text).toContain('HIPAA baseline report');
    expect(text).toContain('It is not a certification');
    expect(text).toContain('Prepared byAda');
    expect(q('cp-report-mode')!.textContent).toContain('Real values');
    expect(text).toContain('Not in force');
    expect(text).toContain('No column was marked not personal by a person.');
    // Said once.
    expect(text.split('most harmful first')).toHaveLength(2);
    window.dispatchEvent(new Event('beforeprint'));
    expect(document.querySelectorAll('.cp-sheet').length).toBe(1);
    window.dispatchEvent(new Event('afterprint'));
    expect(document.querySelector('.cp-sheet')).toBeNull();
  });

  it('exports from the menu', () => {
    create({ baseline: 'hipaa' });
    q('cp-export')!.click();
    fixture.detectChanges();
    const csv = document.querySelector(
      '[data-testid="cp-export-csv"]'
    ) as HTMLButtonElement;
    expect(csv).toBeTruthy();
    csv.click();
    expect(fileUtils.saveRawAsFile).toHaveBeenCalled();
  });

  it('follows ?baseline= and writes the selection back to it', () => {
    create({ baseline: 'hipaa' });
    const router = TestBed.inject(Router);
    const nav = jest.spyOn(router, 'navigate').mockResolvedValue(true);
    q('cp-rail-soc2')!.click();
    fixture.detectChanges();
    expect(nav).toHaveBeenCalledWith(
      [],
      expect.objectContaining({ queryParams: { baseline: 'soc2' } })
    );
    // Its own step in the browser's history.
    expect(nav.mock.calls[0][1]?.replaceUrl).toBeFalsy();
    expect(el().querySelector('#cp-title')?.textContent).toBe('SOC 2 baseline');
    query.next(convertToParamMap({ baseline: 'pci_dss' }));
    fixture.detectChanges();
    expect(el().querySelector('#cp-title')?.textContent).toBe(
      'PCI DSS baseline'
    );
  });

  it('titles the page as a baseline, names what it maps to and that it is not a certification', () => {
    hipaa = detail({
      frameworks: ['HIPAA Security Rule', 'HIPAA Privacy Rule'],
    });
    create({ baseline: 'hipaa' });
    expect(el().querySelector('#cp-title')?.textContent).toBe('HIPAA baseline');
    expect(q('cp-mapped')!.textContent?.trim()).toBe(
      'Mapped to HIPAA Security Rule, HIPAA Privacy Rule · Not a certification'
    );
  });

  describe('a failing "Masking is on" check (fix kind apply)', () => {
    // What the real backend returns after a default Apply on an instance in
    // Preview: adopted, nothing left in `changes`, masking.mode failing with
    // fix {kind:'apply', route:null} (GET /system/security_baseline/soc2).
    beforeEach(() => {
      hipaa = detail({
        adopted: true,
        adoptedAt: '2026-10-29T06:00:00Z',
        changes: [],
        controls: [
          control({
            id: 'masking.mode',
            title: 'Masking is on',
            status: 'fail',
            detail: 'Masking is in Preview: values are not masked yet.',
            fix: { kind: 'apply', route: null },
          }),
          control({ id: 'access.ai', title: 'AI masked', status: 'pass' }),
        ],
      });
    });

    it('leads to the page where that is decided', () => {
      create({ baseline: 'hipaa' });
      const row = q('cp-control-masking.mode')!;
      expect(row.classList).toContain('is-fail');
      const fix = row.querySelector('[data-testid="cp-fix"]')!;
      expect(fix.getAttribute('href')).toBe('/api-security/data-masking');
    });
  });

  it('leads to the rules where real values lack a reason', () => {
    hipaa = detail({
      controls: [
        control({
          id: 'masking.mode',
          status: 'fail',
          code: 'real_without_reason',
          detail: '2 callers get personal columns as stored without a reason.',
        }),
      ],
    });
    create({ baseline: 'hipaa' });
    const row = q('cp-control-masking.mode')!;
    expect(row.textContent).toContain('without a reason');
    expect(
      row.querySelector('[data-testid="cp-fix"]')!.getAttribute('href')
    ).toMatch(/^\/home/);
  });

  it('names who gets real values for a reason, where the check passes', () => {
    const said = 'Masking is on, with 1 exception: Letters.';
    hipaa = detail({
      controls: [
        control({
          id: 'masking.mode',
          status: 'pass',
          code: 'reasons',
          detail: said,
        }),
      ],
    });
    create({ baseline: 'hipaa' });
    const row = q('cp-control-masking.mode')!;
    expect(row.textContent).toContain(said);
    expect(row.querySelector('[data-testid="cp-look"]')).not.toBeNull();
  });

  it('leads from a check about marked columns to exactly those', () => {
    hipaa = detail({
      controls: [
        control({
          id: 'masking.classes',
          status: 'fail',
          fix: {
            kind: 'link',
            route: '/api-security/data-masking?filter=clear',
          },
        }),
      ],
    });
    const marked = { verdict: 'clear', class: null, source: 'admin' } as const;
    TestBed.overrideProvider(DfMaskingImpactService, {
      useValue: {
        load: () =>
          of({
            ...facts(),
            all: [
              column({ ...marked, id: 'crm.a.ssn', reasonNeeded: true }),
              column({ ...marked, id: 'crm.b.ssn', reasonNeeded: true }),
              column({ ...marked, id: 'crm.b.note' }),
              column({
                ...marked,
                id: 'crm.c.ssn',
                reasonNeeded: true,
                reason: 'Sample rows',
              }),
            ],
          }),
      },
    });
    create({ baseline: 'hipaa' });
    const fix = q('cp-control-masking.classes')!.querySelector(
      '[data-testid="cp-fix"]'
    )!;
    expect(fix.getAttribute('href')).toBe(
      '/api-security/data-masking?column=crm.a.ssn&column=crm.b.ssn'
    );
  });

  it('shows the first scan Apply started, with its progress', () => {
    masking.overview.mockReturnValue(
      of(overview('preview', { finishedAt: null, columns: 0 }))
    );
    create({ baseline: 'hipaa' });
    expect(q('cp-scanning')).toBeNull();
    api['apply'].mockReturnValue(
      of({ ...detail({ adopted: true, changes: [] }), scanStarted: true })
    );
    masking.overview.mockReturnValue(
      of(
        overview('preview', {
          status: 'running',
          progress: 30,
          finishedAt: null,
        })
      )
    );
    closeWith = true;
    q('cp-apply')!.click();
    fixture.detectChanges();
    expect(q('cp-scanning')!.textContent).toContain('Scanning databases…');
    expect(q('cp-scanning')!.textContent).toContain('30%');
    const snack = TestBed.inject(DfSnackbarService) as unknown as {
      openSnackBar: jest.Mock;
    };
    expect(snack.openSnackBar).toHaveBeenCalledWith(
      'HIPAA applied. Scanning…',
      'success'
    );
    fixture.destroy();
  });

  it('without the security_baseline resource shows the shared paywall, on any license', () => {
    TestBed.overrideComponent(DfComplianceComponent, {
      remove: { imports: [DfPaywallComponent] },
      add: { imports: [StubPaywallComponent] },
    });
    create({}, 'paywall');
    const paywall = fixture.debugElement.query(
      By.directive(StubPaywallComponent)
    );
    expect(paywall).toBeTruthy();
    expect(paywall.componentInstance.serviceName).toBe('Compliance');
    expect(el().querySelector('.cp')).toBeNull();
    expect(api['list']).not.toHaveBeenCalled();
  });

  it('offers retry when the list fails', () => {
    api['list'].mockReturnValueOnce(throwError(() => ({ status: 500 })));
    create();
    expect(q('cp-load-failed')).toBeTruthy();
  });
});
