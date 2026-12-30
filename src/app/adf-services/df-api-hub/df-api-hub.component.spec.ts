import { Router } from '@angular/router';
import { NO_ERRORS_SCHEMA, signal, WritableSignal } from '@angular/core';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { NEVER, Observable, Subject, of, throwError } from 'rxjs';
import { SemanticAvailabilityService } from 'src/app/adf-semantic-catalog/semantic-availability.service';
import { Caller } from 'src/app/shared/access/access.types';
import { DfKeyControlService } from 'src/app/adf-apps/key-control/df-key-control.service';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { DfGiveAccessDialog } from 'src/app/shared/access/df-give-access-dialog';
import { APP_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { DfApiHealthService } from 'src/app/adf-home/df-home-health/df-api-health.service';
import { DfLiveDataComponent } from 'src/app/shared/live/df-live-data.component';
import { DfSetupService } from 'src/app/shared/setup/df-setup.service';
import { Service } from 'src/app/shared/types/service';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { DfServiceHealthService } from '../df-manage-services/df-service-health.service';
import { DfServiceProbeService } from '../df-manage-services/df-service-probe.service';
import { DfPersonalColumnsService } from 'src/app/shared/access/df-personal-columns.service';
import { HandoverData } from './df-handover-dialog.component';
import { DfApiHubComponent } from './df-api-hub.component';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const servicesEn = require('src/assets/i18n/services/en.json');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const rootEn = require('src/assets/i18n/en.json');

const SERVICE = {
  id: 10,
  name: 'claims',
  label: 'Health claims',
  type: 'pgsql',
  isActive: true,
} as Service;

const caller = (extra: Partial<Caller> = {}): Caller => ({
  keyId: 4,
  name: 'Claims dashboard',
  apiKey: 'abc123',
  active: true,
  roleId: 1,
  roleName: 'Claims analyst',
  roleActive: true,
  rows: [
    {
      service: 'claims',
      component: '_table/*',
      verbMask: 1,
      requestorMask: 1,
    },
  ],
  calls: 0,
  lastUsedAt: null,
  lastDeniedAt: null,
  lastService: null,
  neverUsed: true,
  topServices: [],
  usageKnown: true,
  ...extra,
});

describe('DfApiHubComponent', () => {
  let fixture: ComponentFixture<DfApiHubComponent>;
  let http: HttpTestingController;
  let forService: jest.Mock;
  let watch: jest.Mock;
  let made: Subject<object>;
  let patch: jest.Mock;
  let refresh: jest.Mock;
  let probe: jest.Mock;

  let verdict: Observable<object> = NEVER;
  beforeEach(() => (verdict = NEVER));

  const create = (callers: Observable<Caller[]>, isDatabase = true) => {
    forService = jest.fn(() => callers);
    watch = jest.fn(() => NEVER);
    made = new Subject();
    patch = jest.fn(() => of({}));
    refresh = jest.fn();
    probe = jest.fn(() => verdict);
    TestBed.configureTestingModule({
      imports: [
        DfApiHubComponent,
        HttpClientTestingModule,
        MatSnackBarModule,
        NoopAnimationsModule,
        RouterTestingModule,
        TranslocoTestingModule.forRoot({
          langs: { en: { ...rootEn, services: servicesEn } },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        {
          provide: DfCallersService,
          useValue: { forService, watch, all: () => of([]) },
        },
        { provide: DfGiveAccessDialog, useValue: { open: () => made } },
        { provide: DfSetupService, useValue: { state: signal(null) } },
        { provide: APP_SERVICE_TOKEN, useValue: { patch } },
        {
          provide: SemanticAvailabilityService,
          useValue: { available$: of(false) },
        },
        {
          provide: DfServiceHealthService,
          useValue: { getContext: () => NEVER },
        },
        { provide: DfServiceProbeService, useValue: { probe, refresh } },
      ],
    }).overrideComponent(DfApiHubComponent, {
      remove: { imports: [DfLiveDataComponent] },
      add: { schemas: [NO_ERRORS_SCHEMA] },
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(DfApiHubComponent);
    fixture.componentInstance.service = SERVICE;
    fixture.componentInstance.isDatabase = isDatabase;
    fixture.detectChanges();
  };
  const answer = (url: string, resource: unknown[] | null) => {
    http
      .match(req => req.urlWithParams.includes(url))
      .forEach(req =>
        resource
          ? req.flush({ resource })
          : req.flush({}, { status: 404, statusText: 'Not found' })
      );
    fixture.detectChanges();
  };
  const find = (testId: string) =>
    (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      `[data-testid="${testId}"]`
    );
  /** The parts of the page tell it what they found a moment later. */
  const later = async () => {
    await new Promise(done => setTimeout(done));
    fixture.detectChanges();
  };
  const words = (testId: string) =>
    find(testId)?.textContent?.replace(/\s+/g, ' ').trim();

  it('says what a key may do, its limit and its last call', () => {
    create(of([caller()]));
    answer('/_table', ['claims', 'members']);
    answer('/system/limit', [
      {
        id: 1,
        type: 'instance.service',
        serviceId: 10,
        rate: 60,
        period: 'minute',
        isActive: true,
      },
    ]);
    expect(words('caller-4')).toContain('60 a minute');
    expect(words('caller-4')).toContain('Waiting for the first call');
    expect(find('caller-4')?.dataset['state']).toBe('warn');
    expect(words('guard-limit')).toContain('60 a minute');
  });

  it('does not take keys it could not read for no keys', () => {
    create(throwError(() => normalizeError(new Error('Forbidden'))));
    expect(words('hub-callers')).toContain('The keys could not be read.');
    expect(find('callers-none')).toBeNull();
  });

  it('says nothing about limits where there are none to set', () => {
    create(of([caller()]));
    answer('/system/limit', null);
    expect(words('caller-4')).not.toContain('No limit');
    expect(find('guard-limit')).toBeNull();
  });

  it('shows the agents that reach the API', () => {
    create(of([]));
    answer('type=mcp', [
      { id: 1, name: 'one', config: { exposedServices: ['claims'] } },
      { id: 2, name: 'two', config: { exposedServices: ['lending'] } },
      { id: 3, name: 'three', config: { exposedServices: [] } },
      {
        id: 4,
        name: 'four',
        config: { exposedServices: [], scopeTools: null },
      },
    ]);
    expect(find('caller-agent-1')).not.toBeNull();
    expect(find('caller-agent-2')).toBeNull();
    expect(find('caller-agent-3')).not.toBeNull();
    expect(find('caller-agent-4')).toBeNull();
  });

  it('waits for the first call of a key made here', () => {
    create(of([]));
    expect(find('callers-none')).not.toBeNull();
    const calls = new Subject<Caller>();
    watch.mockReturnValue(calls);
    forService.mockReturnValue(of([caller({ keyId: 9 })]));
    find('hub-give-access')?.click();
    made.next({ keyId: 9 });
    fixture.detectChanges();
    expect(forService).toHaveBeenLastCalledWith('claims', true);
    expect(watch).toHaveBeenCalledWith(9);
    expect(find('caller-9')?.dataset['state']).toBe('warn');
    calls.next(
      caller({
        keyId: 9,
        neverUsed: false,
        calls: 1,
        lastUsedAt: new Date(),
        lastService: 'claims',
        topServices: [{ service: 'claims', requests: 1 }],
      })
    );
    fixture.detectChanges();
    expect(find('caller-9')?.dataset['state']).toBe('ok');
    expect(words('caller-9')).toContain('1 call, today');
  });

  it('stops a key after the question of its page', async () => {
    const stop = jest.fn(() => of(undefined));
    TestBed.overrideProvider(DfKeyControlService, { useValue: { stop } });
    create(of([caller()]));
    find('caller-4')?.querySelector<HTMLElement>('button')?.click();
    fixture.detectChanges();
    document.querySelector<HTMLElement>('[data-testid="caller-stop"]')?.click();
    await new Promise(done => setTimeout(done, 50));
    expect(stop).toHaveBeenCalledWith(expect.objectContaining({ id: 4 }));
    expect(patch).not.toHaveBeenCalled();
    expect(forService).toHaveBeenLastCalledWith('claims', true);
  });

  it('deletes a key after the question of its page', async () => {
    const remove = jest.fn(() => of('deleted'));
    TestBed.overrideProvider(DfKeyControlService, {
      useValue: { delete: remove },
    });
    create(of([caller()]));
    find('caller-4')?.querySelector<HTMLElement>('button')?.click();
    fixture.detectChanges();
    document
      .querySelector<HTMLElement>('[data-testid="caller-delete"]')
      ?.click();
    await new Promise(done => setTimeout(done, 50));
    expect(remove).toHaveBeenCalledWith(
      expect.objectContaining({ id: 4, active: true })
    );
    expect(forService).toHaveBeenLastCalledWith('claims', true);
  });

  it('shows the text for a developer with the chosen key', () => {
    create(of([caller()]));
    const column = (name: string) => ({ table: 'members', name, format: null });
    const given = jest
      .spyOn(TestBed.inject(DfPersonalColumnsService), 'given')
      .mockReturnValue(
        of(
          new Map([
            [
              'claims',
              { masked: [column('ssn')], real: [column('full_name')] },
            ],
          ])
        )
      );
    answer('/_table', ['claims']);
    const dialog = fixture.debugElement.injector.get(MatDialog);
    const open = jest.spyOn(dialog, 'open').mockReturnValue({} as never);
    fixture.componentInstance.copyForDeveloper();
    const data = open.mock.calls[0][1]?.data as HandoverData;
    expect(data).toMatchObject({
      serviceName: 'claims',
      tables: ['claims'],
      callers: [{ keyId: 4 }],
    });
    const masked = jest.fn();
    data.valuesFor(caller()).subscribe(masked);
    expect(masked).toHaveBeenCalledWith({
      masked: [{ place: 'members.ssn' }],
      real: ['members.full_name'],
    });
    expect(given).toHaveBeenCalledWith({ key: 4 }, caller().rows, false);
  });

  const used = {
    neverUsed: false,
    lastUsedAt: new Date(),
    lastService: 'claims',
    topServices: [{ service: 'claims', requests: 3 }],
  };

  it('asks the API again on every visit, and no light is green while it fails', async () => {
    verdict = of({ state: 'failed', error: null });
    create(of([caller(used)]));
    answer('type=mcp', [{ id: 1, name: 'one', config: {} }]);
    expect(refresh).toHaveBeenCalledWith('claims');
    await later();
    const lights = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>(
        '.port, [data-state]'
      )
    ).map(({ dataset }) => dataset['st'] ?? dataset['state']);
    expect(lights).toContain('open');
    expect(lights).not.toContain('ok');
    expect(words('caller-4')).toContain('3 calls, today');
  });

  it('calls an API that Home has not called, and says what came back', async () => {
    create(of([]), false);
    const home = TestBed.inject(DfApiHealthService);
    const setup = TestBed.inject(DfSetupService) as unknown as {
      state: WritableSignal<object | null>;
    };
    const again = jest.spyOn(home, 'again');
    expect(again).not.toHaveBeenCalled();
    setup.state.set({
      items: [],
      rows: [{ id: 10, name: 'claims', link: '/x/api-types/network/10' }],
    });
    fixture.detectChanges();
    await later();
    expect(again).toHaveBeenCalledTimes(1);
    http
      .expectOne(r => r.url.endsWith('/claims/'))
      .flush('{"error":{"message":"No such host"}}', {
        status: 500,
        statusText: 'Error',
      });
    await later();
    expect(words('api-problem')).toContain('No such host');
    expect(words('hub-problem-settings')).toBe('Open settings');
    expect(again).toHaveBeenCalledTimes(1);
  });

  it('says that the last call of a key failed', () => {
    create(of([caller({ ...used, lastStatus: 500 })]));
    expect(find('caller-4')?.dataset['state']).toBe('open');
    expect(words('caller-4')).toContain('the last one failed, 500');
  });

  const sum = {
    service: 'claims',
    verb: 'GET',
    ok: 0,
    refused: 0,
    limited: 0,
    failed: 0,
  };

  it('lists the calls where the server keeps them', async () => {
    create(of([caller({ ...used, lastDeniedAt: new Date(Date.now() + 1) })]));
    expect(find('caller-4')?.dataset['state']).toBe('open');
    http
      .match(r => r.url.endsWith('/request_log'))
      .forEach(read =>
        read.flush({
          resource:
            read.request.params.get('view') === 'summary'
              ? [{ ...sum, appId: 4, ok: 7, refused: 2 }]
              : [],
          meta: { since: '2026-12-01 08:00:00' },
        })
      );
    await later();
    expect(find('hub-calls')?.hidden).toBe(false);
    expect(words('hub-calls')).toContain('No calls since');
    // The number of the log, which opens exactly those calls.
    expect(find('caller-4')?.dataset['state']).toBe('ok');
    expect(words('caller-4')).toContain('9 calls, 2 refused');
    expect(find('caller-calls-4')?.getAttribute('href')).toBe(
      '/activity?key=4&api=claims&tests=0'
    );
  });

  it('asks for the calls without what these pages sent', () => {
    create(of([]));
    const list = http.expectOne(
      r => r.url.endsWith('/request_log') && !r.params.has('view')
    );
    expect(list.request.params.get('console')).toBe('false');
    expect(list.request.params.has('since')).toBe(true);
  });

  it('has no list of calls where the server keeps none', async () => {
    create(of([caller()]));
    answer('/request_log', null);
    await later();
    expect(find('hub-calls')?.hidden).toBe(true);
  });

  it('opens on the comparison of a table that a link names', async () => {
    create(of([]));
    await fixture.ngZone?.run(() =>
      TestBed.inject(Router).navigate([], {
        queryParams: { compare: 'members' },
      })
    );
    await later();
    expect(fixture.componentInstance.compare()).toBe('members');
    expect(TestBed.inject(Router).url).not.toContain('compare');
  });

  it('says what Home says of an API that fails, and tells Home', () => {
    create(of([]));
    const home = TestBed.inject(DfApiHealthService);
    const again = jest.spyOn(home, 'again').mockImplementation();
    const last = signal<object | null>(null);
    jest.spyOn(home, 'of').mockImplementation(() => last() as never);
    const api = { id: SERVICE.id };
    const setup = TestBed.inject(DfSetupService) as unknown as {
      state: WritableSignal<object | null>;
    };
    fixture.componentInstance.probed('failed');
    fixture.detectChanges();
    expect(again).not.toHaveBeenCalled();
    setup.state.set({ items: [], rows: [api] });
    fixture.detectChanges();
    expect(again).toHaveBeenCalledTimes(1);
  });

  it('has no tables for an API that is not a database', () => {
    create(of([]), false);
    http.expectNone(req => req.url.includes('/_table'));
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('df-live-data')
    ).toBeNull();
    expect(find('hub-give-access')).not.toBeNull();
  });
});
