import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { ActivatedRoute } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { EMPTY, of } from 'rxjs';
import { Caller } from 'src/app/shared/access/access.types';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { DfApiLookupService } from 'src/app/shared/components/df-scope-map/api-lookup.service';
import { ROLE_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { DfKeyControlService } from '../key-control/df-key-control.service';
import { DfKeyRefusalComponent } from './df-key-refusal.component';
import { DfKeyStateComponent } from './df-key-state.component';

const app = {
  id: 4,
  name: 'Dashboard',
  apiKey: 'abc',
  isActive: true,
  roleId: 1,
  roleByRoleId: { name: 'Reader', isActive: true },
} as any;
const caller = {
  keyId: 4,
  name: 'Dashboard',
  roleId: 1,
  roleName: 'Reader',
  roleActive: true,
  active: true,
  rows: [
    {
      service: 'claims',
      component: '_table/claims/*',
      verbMask: 1,
      requestorMask: 1,
    },
  ],
  calls: 7,
  lastUsedAt: new Date(),
  lastDeniedAt: null,
  lastService: 'claims',
  topServices: [],
  usageKnown: true,
} as unknown as Caller;

describe('the state of a key', () => {
  const control = { stop: jest.fn(), start: jest.fn(), call: jest.fn() };
  const role = { get: jest.fn(), patch: jest.fn() };
  let shown: Caller;
  let fixture: ComponentFixture<DfKeyStateComponent>;

  beforeEach(() => {
    [...Object.values(control), ...Object.values(role)].forEach(mock =>
      mock.mockReset()
    );
    shown = caller;
    TestBed.configureTestingModule({
      imports: [
        DfKeyStateComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        { provide: ActivatedRoute, useValue: {} },
        { provide: DfKeyControlService, useValue: control },
        { provide: ROLE_SERVICE_TOKEN, useValue: role },
        {
          provide: DfCallersService,
          useValue: { all: () => of([shown]), watch: () => of(shown) },
        },
        {
          provide: DfApiLookupService,
          useValue: {
            apis: () =>
              of([{ id: 10, name: 'claims', label: 'Claims', isActive: true }]),
            paths: () => of(['_table/claims/*', '_table/members/*']),
          },
        },
      ],
    });
  });

  const open = (more = {}) => {
    fixture = TestBed.createComponent(DfKeyStateComponent);
    fixture.componentInstance.app = { ...app, ...more };
    fixture.componentInstance.sample = 'claims/_table/claims';
    fixture.componentInstance.ngOnChanges({
      app: { firstChange: true } as any,
    });
    fixture.detectChanges();
    return fixture.componentInstance;
  };

  it('stops the key and shows what a call gets then', async () => {
    control.stop.mockReturnValue(of(undefined));
    control.call.mockResolvedValue(403);
    const page = open();
    const changed = jest.fn();
    page.changed.subscribe(changed);
    expect(page.state()?.word).toBe('working');
    page.toggle();
    await Promise.resolve();
    expect(control.call).toHaveBeenCalledWith(
      expect.objectContaining({ id: 4 }),
      'claims/_table/claims'
    );
    expect(page.state()?.word).toBe('stopped');
    expect(page.checkLine()).toMatchObject({ key: 'refused', light: 'idle' });
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('shows a test call of a stopped key that was answered', async () => {
    control.call.mockResolvedValue(200);
    const page = open({ isActive: false });
    await page.send(null);
    expect(page.checkLine()).toMatchObject({
      key: 'stillWorks',
      light: 'open',
    });
  });

  it('changes nothing when the answer is no', () => {
    control.stop.mockReturnValue(EMPTY);
    const page = open();
    page.toggle();
    expect(control.call).not.toHaveBeenCalled();
    expect(page.busy()).toBe(false);
    expect(page.state()?.word).toBe('working');
  });

  it('adds the chosen table to the role, and only when asked', () => {
    shown = { ...caller, lastDeniedAt: new Date() };
    role.get.mockReturnValue(
      of({
        roleServiceAccessByRoleId: [
          {
            id: 5,
            serviceId: 10,
            component: '_table/claims/*',
            verbMask: 1,
            requestorMask: 1,
          },
        ],
      })
    );
    role.patch.mockReturnValue(of({}));
    const refusal = TestBed.createComponent(DfKeyRefusalComponent);
    const block = refusal.componentInstance;
    block.caller = shown;
    refusal.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne(req => req.url.endsWith('/system/statistics/daily'))
      .flush({
        resource: [{ serviceName: 'claims', status: 401, value: 2 }],
      });
    expect(block.refusedAt()).toBe('Claims');
    const fixed = jest.fn();
    block.fixed.subscribe(fixed);
    expect(block.missing()).toEqual(['members']);
    block.add();
    expect(role.patch).not.toHaveBeenCalled();
    block.table.set('members');
    block.add();
    expect(role.patch).toHaveBeenCalledWith(
      1,
      {
        roleServiceAccessByRoleId: [
          {
            serviceId: 10,
            requestorMask: 1,
            component: '_table/members/*',
            verbMask: 1,
          },
        ],
      },
      expect.anything()
    );
    expect(fixed).toHaveBeenCalledWith('claims/_table/members?limit=1');
  });
});
