import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { NEVER, of } from 'rxjs';
import { caseInterceptor } from '../interceptors/case.interceptor';
import { DfPaywallService } from '../services/df-paywall.service';
import { DfCallersService } from './df-callers.service';
import { DfGiveAccessComponent } from './df-give-access.component';

const JSON_TYPE = { headers: { 'Content-Type': 'application/json' } };

describe('DfGiveAccessComponent', () => {
  let fixture: ComponentFixture<DfGiveAccessComponent>;
  let dialog: DfGiveAccessComponent;
  let http: HttpTestingController;
  let locked: boolean;
  const ref = {
    close: jest.fn(),
    keydownEvents: () => NEVER,
    backdropClick: () => NEVER,
  };

  beforeEach(() => {
    locked = false;
    ref.close.mockClear();
    TestBed.configureTestingModule({
      imports: [
        DfGiveAccessComponent,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        provideHttpClient(withInterceptors([caseInterceptor])),
        provideHttpClientTesting(),
        {
          provide: MAT_DIALOG_DATA,
          useValue: {
            serviceId: 7,
            serviceName: 'claims',
            serviceLabel: 'Health claims',
            serviceType: 'pgsql',
            table: 'claims',
          },
        },
        { provide: MatDialogRef, useValue: ref },
        {
          provide: DfPaywallService,
          useValue: { activatePaywall: () => of(locked) },
        },
        {
          provide: DfCallersService,
          useValue: { all: () => of([]), watch: () => NEVER },
        },
      ],
    });
  });

  const at = (url: string) => http.expectOne(r => r.url === `/api/v2/${url}`);
  const json = (request: TestRequest, body: object) =>
    request.flush(body, JSON_TYPE);
  const fail = (request: TestRequest, status: number) =>
    status
      ? request.flush(null, { status, statusText: 'Error' })
      : request.error(new ProgressEvent('error'));
  const names = () => {
    json(at('system/role'), { resource: [{ name: 'Reader' }] });
    json(at('system/app'), { resource: [{ name: 'Portal' }] });
  };
  const post = () =>
    http.expectOne(
      r => r.method === 'POST' && r.url.startsWith('/api/v2/system/role')
    );
  const el = (id: string) =>
    fixture.nativeElement.querySelector(`[data-testid="${id}"]`);
  const created = {
    resource: [{ id: 30, app_by_role_id: [{ id: 40, name: 'Dashboard' }] }],
  };

  function open(
    group = 'Database',
    scan: object | null = null,
    schemaFails = 0
  ) {
    fixture = TestBed.createComponent(DfGiveAccessComponent);
    dialog = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    names();
    json(at('system/service_type/pgsql'), { name: 'pgsql', group });
    if (group !== 'Database') return fixture.detectChanges();
    json(at('claims/_table'), { resource: ['claims', 'members', 'ssn_vault'] });
    const columns = at('system/data_masking/column');
    if (scan) json(columns, scan);
    else {
      fail(columns, 404);
      if (schemaFails) fail(at('claims/_schema'), schemaFails);
      else
        json(at('claims/_schema'), {
          resource: [
            { name: 'claims', field: [{ name: 'claim_id' }] },
            { name: 'members', field: [{ name: 'full_name' }] },
            { name: 'ssn_vault', field: [{ name: 'value' }] },
          ],
        });
    }
    fixture.detectChanges();
  }

  function send(name = 'Dashboard') {
    dialog.name.setValue(name);
    dialog.submit();
    names();
  }

  it('ticks the table somebody was looking at, and names personal columns', () => {
    open();
    expect([...dialog.chosen()]).toEqual(['claims']);
    expect(dialog.tables()?.map(t => t.personal)).toEqual([
      [],
      ['full_name'],
      ['ssn_vault'],
    ]);
    expect(dialog.columnsUnknown()).toBe(false);
  });

  it('trusts a scan over the names', () => {
    open('Database', {
      resource: [
        { table: 'claims', column: 'note', verdict: 'review' },
        { table: 'members', column: 'full_name', verdict: 'clear' },
        { table: 'ssn_vault', column: 'value', verdict: 'masked' },
      ],
    });
    expect(dialog.tables()?.map(t => t.personal.length)).toEqual([1, 0, 1]);
  });

  it('says when the columns could not be looked at', () => {
    open('Database', null, 500);
    expect(dialog.columnsUnknown()).toBe(true);
  });

  it('makes role, access and key in one request, then the limit', () => {
    open();
    send();
    const request = post();
    const [role] = request.request.body.resource;
    expect(role.name).toBe('Dashboard');
    expect(
      role.role_service_access_by_role_id.map((r: any) => r.component)
    ).toEqual(['_table/', '_table/claims/*']);
    expect(role.app_by_role_id[0].api_key).toMatch(/^[0-9a-f]{64}$/);
    json(request, created);
    fixture.detectChanges();
    expect(at('system/limit').request.body.resource[0]).toMatchObject({
      type: 'instance.role',
      role_id: 30,
      rate: 60,
      period: 'minute',
    });
    dialog.close();
    expect(ref.close).toHaveBeenCalledWith({
      keyId: 40,
      roleId: 30,
      keyName: 'Dashboard',
      apiKey: role.app_by_role_id[0].api_key,
    });
  });

  it('says when the limit was not set, and tries only that again', () => {
    open();
    send();
    json(post(), created);
    fixture.detectChanges();
    fail(at('system/limit'), 500);
    fixture.detectChanges();
    el('give-access-limit-failed').querySelector('button').click();
    at('system/limit');
    http.expectNone(r => r.url.startsWith('/api/v2/system/role?'));
  });

  it('offers no limit when the license has none', () => {
    locked = true;
    open();
    expect(el('give-access-limit')).toBeNull();
    send();
    json(post(), created);
    fixture.detectChanges();
    http.expectNone('/api/v2/system/limit');
  });

  it('asks for a free name before anything is sent', () => {
    open();
    dialog.name.setValue('portal');
    dialog.submit();
    expect(dialog.suggestion).toBe('portal 2');
    http.expectNone(r => r.method === 'POST');
  });

  it('notices a name that was taken in the meantime', () => {
    open();
    dialog.name.setValue('Dashboard');
    dialog.submit();
    json(at('system/role'), { resource: [{ name: 'dashboard' }] });
    json(at('system/app'), { resource: [] });
    http.expectNone(r => r.method === 'POST');
    expect(dialog.name.hasError('taken')).toBe(true);
    expect(dialog.saving()).toBe(false);
  });

  it('reads one table and changes another', () => {
    open();
    dialog.toggle('members', true);
    dialog.setChanging(['members'], true);
    send();
    const [role] = post().request.body.resource;
    expect(
      role.role_service_access_by_role_id.map((r: any) => [
        r.component,
        r.verb_mask,
      ])
    ).toEqual([
      ['_table/', 1],
      ['_table/claims/*', 1],
      ['_table/members/*', 15],
    ]);
  });

  it('calls a column masked only when the scan has decided so', () => {
    open('Database', {
      resource: [
        { table: 'claims', column: 'note', verdict: 'review' },
        { table: 'claims', column: 'ssn', verdict: 'masked' },
        { table: 'members', column: 'email', verdict: 'masked' },
        { table: 'ssn_vault', column: 'value', verdict: 'clear' },
      ],
    });
    json(at('system/data_masking'), { mode: 'on' });
    expect(dialog.bare().get('claims')).toEqual(['note']);
    expect(dialog.bare().get('members')).toEqual([]);
  });

  it('does not say "only read" when other parts are open', () => {
    open();
    dialog.setPart('proc', 'change');
    send();
    json(post(), created);
    fixture.detectChanges();
    expect(dialog.can()).toBe('giveAccess.can.readMore');
    expect(el('give-access-also')).not.toBeNull();
  });

  it('asks for a table', () => {
    open();
    dialog.toggleMatching(false);
    dialog.name.setValue('Dashboard');
    dialog.submit();
    expect(dialog.nothingChosen()).toBe(true);
    http.expectNone(r => r.method === 'POST');
  });

  it('finds the key when only the answer was lost', () => {
    open();
    send();
    fail(post(), 0);
    json(at('system/app'), { resource: [{ id: 40, role_id: 30 }] });
    expect(dialog.made()).toMatchObject({ keyId: 40, roleId: 30 });
  });

  it('looks for the key before it tries again', () => {
    open();
    send();
    const first = post();
    const key = first.request.body.resource[0].app_by_role_id[0].api_key;
    fail(first, 0);
    fail(at('system/app'), 0);
    // Its own name must not stand in the way.
    http.expectNone('/api/v2/system/role');
    expect(dialog.unsure()).toBe(true);
    expect(dialog.made()).toBeNull();

    dialog.submit();
    const look = at('system/app');
    expect(look.request.params.get('filter')).toBe(`api_key='${key}'`);
    json(look, { resource: [] });
    names();
    const again = post();
    expect(again.request.body.resource[0].app_by_role_id[0].api_key).toBe(key);
    json(again, created);
    expect(dialog.made()?.keyId).toBe(40);
  });

  it('keeps the form after a refusal', () => {
    open();
    send();
    fail(post(), 403);
    names();
    expect(dialog.error()?.status).toBe(403);
    expect(dialog.unsure()).toBe(false);
    expect(dialog.name.value).toBe('Dashboard');
  });

  it('gives an API without tables as a whole', () => {
    open('Script');
    send();
    expect(
      post().request.body.resource[0].role_service_access_by_role_id
    ).toEqual([expect.objectContaining({ component: '*', verb_mask: 1 })]);
  });
});
