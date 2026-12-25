import { NO_ERRORS_SCHEMA, signal } from '@angular/core';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Clipboard } from '@angular/cdk/clipboard';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { NEVER, Observable, Subject, of, throwError } from 'rxjs';
import { SemanticAvailabilityService } from 'src/app/adf-semantic-catalog/semantic-availability.service';
import { Caller } from 'src/app/shared/access/access.types';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { DfGiveAccessDialog } from 'src/app/shared/access/df-give-access.component';
import { APP_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { DfLiveDataComponent } from 'src/app/shared/live/df-live-data.component';
import { DfSetupService } from 'src/app/shared/setup/df-setup.service';
import { Service } from 'src/app/shared/types/service';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { DfServiceHealthService } from '../df-manage-services/df-service-health.service';
import { DfServiceProbeService } from '../df-manage-services/df-service-probe.service';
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

  const create = (callers: Observable<Caller[]>, isDatabase = true) => {
    forService = jest.fn(() => callers);
    watch = jest.fn(() => NEVER);
    made = new Subject();
    patch = jest.fn(() => of({}));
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
        { provide: DfCallersService, useValue: { forService, watch } },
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
        { provide: DfServiceProbeService, useValue: { probe: () => NEVER } },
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

  it('shows the agents that reach the API, all APIs without a list', () => {
    create(of([]));
    answer('type=mcp', [
      { id: 1, name: 'one', config: { exposedServices: ['claims'] } },
      { id: 2, name: 'two', config: { exposedServices: ['lending'] } },
      { id: 3, name: 'three', config: { exposedServices: [] } },
    ]);
    expect(find('caller-agent-1')).not.toBeNull();
    expect(find('caller-agent-2')).toBeNull();
    expect(find('caller-agent-3')).not.toBeNull();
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

  it('stops a key and reads the keys again', () => {
    create(of([caller()]));
    find('caller-4')?.querySelector<HTMLElement>('button')?.click();
    fixture.detectChanges();
    document.querySelector<HTMLElement>('[data-testid="caller-stop"]')?.click();
    expect(patch).toHaveBeenCalledWith(4, { isActive: false });
    expect(forService).toHaveBeenLastCalledWith('claims', true);
  });

  it('copies the text for a developer with the chosen key', () => {
    create(of([caller()]));
    const copy = jest
      .spyOn(TestBed.inject(Clipboard), 'copy')
      .mockReturnValue(true);
    fixture.componentInstance.copyForDeveloper(caller());
    expect(copy.mock.calls[0][0]).toContain('/api/v2/claims');
    expect(copy.mock.calls[0][0]).toContain('abc123');
    fixture.componentInstance.copyForDeveloper();
    expect(copy.mock.calls[1][0]).not.toContain('abc123');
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
