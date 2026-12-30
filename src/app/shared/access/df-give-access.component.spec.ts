import { DfPaidReadsService } from 'src/app/shared/live/paid-reads.service';
import type { RecordRow } from '../rehearsal/record-rows';
import type { Values } from './real-values';
import {
  provideRealValues,
  reads,
  realValues,
  valuesCaller,
} from './real-values.fixture';
import { NOTHING_MASKS, RealValues, ValuesChanged } from './real-values';
import { Caller } from './access.types';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { ActivatedRoute } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { NEVER, Subject, of, take } from 'rxjs';
import { caseInterceptor } from '../interceptors/case.interceptor';
import { DfSnackbarService } from '../services/df-snackbar.service';
import { DfPaywallService } from '../services/df-paywall.service';
import { DfCallersService } from './df-callers.service';
import { DfGiveAccessComponent } from './df-give-access.component';

const JSON_TYPE = { headers: { 'Content-Type': 'application/json' } };

describe('DfGiveAccessComponent', () => {
  let fixture: ComponentFixture<DfGiveAccessComponent>;
  let dialog: DfGiveAccessComponent;
  let http: HttpTestingController;
  let locked: boolean;
  let keys: object[];
  let service: string;
  const toast = jest.fn();
  /** What the server says of all callers, once it has answered. */
  let known$: Subject<RealValues>;
  /** The answer to the last change of values. */
  let saved$: Subject<Partial<ValuesChanged>>;
  const answered = () => (saved$ = new Subject()).pipe(take(1));
  const set = jest.fn(answered);
  const takeBack = jest.fn(answered);
  const ref = {
    close: jest.fn(),
    keydownEvents: () => NEVER,
    backdropClick: () => NEVER,
  };

  beforeEach(() => {
    locked = false;
    keys = [];
    service = 'claims';
    ref.close.mockClear();
    set.mockClear();
    takeBack.mockClear();
    known$ = new Subject();
    TestBed.configureTestingModule({
      imports: [
        DfGiveAccessComponent,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        provideHttpClient(withInterceptors([caseInterceptor])),
        provideHttpClientTesting(),
        provideRealValues(null, {
          read: () => known$.pipe(take(1)),
          set,
          takeBack,
        }),
        {
          provide: MAT_DIALOG_DATA,
          useFactory: () => ({
            serviceId: 7,
            serviceName: service,
            serviceLabel: 'Health claims',
            serviceType: 'pgsql',
            table: 'claims',
          }),
        },
        { provide: MatDialogRef, useValue: ref },
        { provide: ActivatedRoute, useValue: {} },
        { provide: DfSnackbarService, useValue: { openSnackBar: toast } },
        {
          provide: DfPaywallService,
          useValue: { activatePaywall: () => of(locked) },
        },
        {
          provide: DfCallersService,
          useValue: { all: () => of(keys), watch: () => NEVER },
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
  /** A server that cannot mask. */
  const maskless = () => known$.next(NOTHING_MASKS);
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
    TestBed.inject(DfPaidReadsService).agree(service);
    fixture.detectChanges();
    names();
    json(at('system/service_type/pgsql'), { name: 'pgsql', group });
    if (group !== 'Database') return fixture.detectChanges();
    json(at(`${service}/_table`), {
      resource: ['claims', 'members', 'ssn_vault'],
    });
    const columns = at('system/data_masking/column');
    if (scan) json(columns, scan);
    else {
      fail(columns, 404);
      if (schemaFails) fail(at(`${service}/_schema`), schemaFails);
      else
        json(at(`${service}/_schema`), {
          resource: [
            { name: 'claims', field: [{ name: 'claim_id' }] },
            { name: 'members', field: [{ name: 'full_name' }] },
            { name: 'ssn_vault', field: [{ name: 'value' }] },
          ],
        });
    }
    fixture.detectChanges();
  }

  it('ticks the table somebody was looking at in the sample', () => {
    service = 'sample_claims';
    open();
    expect([...dialog.chosen()]).toEqual(['claims']);
  });

  function send(name = 'Dashboard') {
    if (dialog.hasTables() && !dialog.chosen().size) {
      dialog.toggle('claims', true);
    }
    dialog.name.setValue(name);
    dialog.submit();
    names();
  }

  it('ticks nothing beforehand, and names personal columns', () => {
    open();
    expect([...dialog.chosen()]).toEqual([]);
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
    dialog.toggle('claims', true);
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
    maskless();
    dialog.toggle('claims', true);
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

  it('counts a column that waits for a decision as masked, like the server', () => {
    open('Database', {
      resource: [
        { table: 'claims', column: 'note', verdict: 'review' },
        { table: 'claims', column: 'ssn', verdict: 'masked' },
        { table: 'members', column: 'email', verdict: 'masked' },
        { table: 'ssn_vault', column: 'value', verdict: 'clear' },
      ],
    });
    // Until it is known who gets real values, nothing is called masked.
    expect(dialog.bare().get('members')).toEqual(['email']);
    known$.next(realValues([valuesCaller('key', 7)], { newKeys: 'masked' }));
    expect(dialog.bare().get('claims')).toEqual([]);
    expect(dialog.bare().get('members')).toEqual([]);
    // Unlike a new one, this key was given the values.
    dialog.setTarget({ keyId: 7, roleId: 7, rows: [] } as unknown as Caller);
    expect(dialog.bare().get('members')).toEqual(['email']);
  });

  it('lets whoever may write read as well', () => {
    open();
    dialog.setChanging(['members'], true);
    expect(dialog.reads('members')).toBe(true);
    dialog.toggle('members', false);
    expect(dialog.writes('members')).toBe(false);
    dialog.toggle('members', true);
    expect(dialog.writes('members')).toBe(false);
  });

  describe('with a key that exists', () => {
    const row = {
      service: 'claims',
      component: '_table/claims/*',
      verbMask: 1,
      requestorMask: 1,
    };
    const key = {
      keyId: 4,
      name: 'Portal',
      apiKey: 'k'.repeat(64),
      active: true,
      roleActive: true,
      roleId: 2,
      roleName: 'Reader',
      rows: [row],
    };
    beforeEach(() => {
      keys = [
        key,
        { ...key, keyId: 5, name: 'Batch job' },
        { ...key, keyId: 6, name: 'Stopped', active: false },
        { ...key, keyId: 1, name: 'admin', roleId: null },
      ];
      open();
      dialog.setTarget(dialog.keys()[0]);
    });
    const role = (filters: unknown[] = []) =>
      json(at('system/role/2'), {
        role_service_access_by_role_id: [
          {
            id: 9,
            service_id: 7,
            component: '_table/claims/*',
            verb_mask: 1,
            requestor_mask: 1,
            filters,
          },
        ],
      });

    it('offers those that work, and names who shares the role', () => {
      expect(dialog.keys().map(({ name }) => name)).toEqual([
        'Portal',
        'Batch job',
      ]);
      expect(dialog.targetShared()).toBe('Batch job');
    });

    it('shows what it has, and asks for something new', () => {
      expect(dialog.reads('claims')).toBe(true);
      expect(dialog.chosen().size).toBe(0);
      dialog.submit();
      expect(dialog.nothingChosen()).toBe(true);
    });

    it('adds to its role and sets no limit', () => {
      maskless();
      dialog.toggle('members', true);
      dialog.setChanging(['claims'], true);
      dialog.submit();
      role();
      const patch = http.expectOne(r => r.method === 'PATCH');
      expect(patch.request.body.role_service_access_by_role_id).toEqual([
        { id: 9, verb_mask: 15 },
        // The list of tables, which this role could not read.
        expect.objectContaining({ component: '_table/', verb_mask: 1 }),
        expect.objectContaining({
          component: '_table/members/*',
          verb_mask: 1,
          service_id: 7,
        }),
      ]);
      json(patch, { id: 2 });
      fixture.detectChanges();
      expect(dialog.made()).toMatchObject({ keyId: 4, apiKey: key.apiKey });
      expect(dialog.can()).toBe('giveAccess.can.now.somechange');
      http.expectNone('/api/v2/system/limit');
      expect(el('give-access-live')).toBeNull();
    });

    it('leaves a role with a filter to its page', () => {
      maskless();
      dialog.toggle('members', true);
      dialog.submit();
      role([{ name: 'state' }]);
      http.expectNone(r => r.method === 'PATCH');
      expect(dialog.error()?.message).toBe('liveData.allow.byHand');
      expect(dialog.saving()).toBe(false);
    });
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

  describe('with personal data', () => {
    const scan = {
      resource: [
        {
          table: 'members',
          column: 'full_name',
          verdict: 'masked',
          class: 'person_name',
          tier: 'identity',
          example: 'NAME_3fa94c1d',
          format: 'token',
        },
        { table: 'members', column: 'plan', verdict: 'clear' },
        { table: 'claims', column: 'amount', verdict: 'clear' },
        { table: 'ssn_vault', column: 'value', verdict: 'clear' },
      ],
    };
    let features = ['reason', 'undecide'];
    const mask = (values = realValues()) => {
      known$.next(values);
      // What it can do with a single column is asked for apart.
      http
        .match(r => r.url === '/api/v2/system/data_masking')
        .forEach(asked => json(asked, { features }));
      fixture.detectChanges();
    };
    const masked = realValues([valuesCaller('key', 40, { values: 'masked' })]);
    /** The server has saved it. */
    const saved = (previous = {}) =>
      saved$.next({ now: masked, alsoChanged: [], previous });
    const app = () =>
      http.expectOne(
        r => r.method === 'PATCH' && r.url.endsWith('/system/app/40')
      );
    const tick = () => {
      dialog.toggle('members', true);
      fixture.detectChanges();
    };

    it('asks nothing until a table with personal data is ticked', () => {
      open('Database', scan);
      mask();
      dialog.toggle('claims', true);
      fixture.detectChanges();
      expect(el('give-access-values')).toBeNull();
      tick();
      expect(el('give-access-values')).not.toBeNull();
      expect(dialog.values()).toBe('masked');
      // Only what a mask makes of it is on screen, so nothing is read.
      http.expectNone('/api/v2/claims/_table/members');
      // The tables stay in view: their columns open on request.
      expect(el('personal-column')).toBeNull();
      expect(el('give-access-columns-members').textContent).toContain(
        'come.covered'
      );
      el('give-access-columns-members').click();
      fixture.detectChanges();
      expect(el('personal-column').textContent).toContain('full_name');
    });

    it('offers no choice where the server cannot mask one role', () => {
      open('Database', scan);
      mask(realValues([], { canSet: false }));
      tick();
      expect(el('give-access-values')).toBeNull();
      send();
      expect(post().request.body.resource[0].app_by_role_id[0].is_active).toBe(
        true
      );
    });

    it('starts the key only after the server masked it', () => {
      open('Database', scan);
      mask();
      tick();
      send();
      const request = post();
      expect(request.request.body.resource[0].app_by_role_id[0].is_active).toBe(
        false
      );
      json(request, created);
      expect(set).toHaveBeenCalledWith([
        { kind: 'key', id: '40', values: 'masked' },
      ]);
      expect(dialog.made()).toBeNull();
      http.expectNone(r => r.url.endsWith('/system/app/40'));
      saved();
      const start = app();
      expect(start.request.body).toEqual({ is_active: true });
      json(start, { id: 40 });
      // Only now does the server name single columns.
      known$.next(realValues([valuesCaller('key', 40, { values: 'masked' })]));
      expect(dialog.made()).toMatchObject({ keyId: 40, exposed: [] });
    });

    it('says which columns are real by what the server says once the key is on', () => {
      open('Database', scan);
      mask();
      tick();
      send();
      json(post(), created);
      saved();
      json(app(), { id: 40 });
      known$.next(
        realValues([
          valuesCaller('key', 40, {
            values: 'masked',
            reads: [reads('claims', 'members', { full_name: 'real' })],
          }),
        ])
      );
      expect(dialog.made()?.exposed).toEqual(['members.full_name']);
    });

    it('does not start a key that was not masked', () => {
      open('Database', scan);
      mask();
      tick();
      send();
      json(post(), created);
      saved$.error(new Error('giveAccess.values.notSet'));
      http.expectNone(r => r.url.endsWith('/system/app/40'));
      expect(dialog.halfway()).toBe(true);
      expect(dialog.made()).toBeNull();

      // The next try goes on with the same key.
      dialog.submit();
      json(at('system/app'), { resource: [{ id: 40, role_id: 30 }] });
      saved();
      json(app(), { id: 40 });
      known$.next(realValues());
      expect(dialog.made()?.keyId).toBe(40);
    });

    it('cannot be cancelled between the key and its mask', () => {
      open('Database', scan);
      mask();
      tick();
      send();
      json(post(), created);
      dialog.close();
      expect(ref.close).not.toHaveBeenCalled();
      saved();
      dialog.close();
      expect(ref.close).not.toHaveBeenCalled();
      json(app(), { id: 40 });
      known$.next(realValues());
      expect(dialog.sending()).toBe(false);
    });

    it('sends nothing before it is known whether a key can be masked', () => {
      open('Database', scan);
      tick();
      expect(el('give-access-values-pending')).not.toBeNull();
      dialog.name.setValue('Dashboard');
      dialog.submit();
      http.expectNone(r => r.method === 'POST');
      mask();
      expect(el('give-access-values-pending')).toBeNull();
      expect(el('give-access-values')).not.toBeNull();
    });

    it('leaves no stopped key behind', () => {
      open('Database', scan);
      mask();
      tick();
      send();
      json(post(), created);
      saved$.error(new Error('down'));
      dialog.close();
      json(
        http.expectOne(
          r => r.method === 'DELETE' && r.url.endsWith('/system/app/40')
        ),
        { id: 40 }
      );
      http.expectOne(
        r => r.method === 'DELETE' && r.url.endsWith('/system/role/30')
      );
      expect(ref.close).toHaveBeenCalledWith(undefined);
    });

    it('gives real values without touching the masking', () => {
      open('Database', scan);
      mask();
      tick();
      dialog.setValues('real');
      expect(dialog.bare().get('members')).toEqual(['full_name']);
      send();
      json(post(), created);
      known$.next(realValues([valuesCaller('key', 40)]));
      expect(set).not.toHaveBeenCalled();
      expect(dialog.made()?.exposed).toEqual(['members.full_name']);
    });

    it('looks at a table when it is ticked, so the button does what it says', () => {
      features = ['reason', 'undecide', 'scan_tables'];
      open();
      mask(realValues([], { byColumn: true }));
      features = ['reason', 'undecide'];
      dialog.name.setValue('Dashboard');
      tick();
      const look = at('system/data_masking/scan');
      expect(look.request.body).toEqual({
        service: 'claims',
        tables: ['members'],
      });
      // Nothing goes out before the list is whole.
      dialog.submit();
      http.expectNone(r => r.url.startsWith('/api/v2/system/role'));
      json(look, {
        tables: [{ table: 'members', status: 'scanned' }],
        resource: [
          {
            id: 'claims.members.plan',
            table: 'members',
            column: 'plan',
            verdict: 'review',
            why: { code: 'health_code', text: 'looks like a code', by: 'name' },
          },
          { table: 'members', column: 'full_name', verdict: 'clear' },
        ],
      });
      fixture.detectChanges();
      expect(dialog.needsScan()).toBe(false);
      expect(dialog.submitKey()).toBe('giveAccess.submitMasked');
      const pick = (values: Values) =>
        dialog.setPick('members', {
          row: { name: 'plan' } as RecordRow,
          values,
        });
      el('give-access-columns-members').click();
      fixture.detectChanges();
      const column = el('personal-column');
      expect(column.textContent).toContain('looks like a code');
      pick('real');
      expect(dialog.submitKey()).toBe('giveAccess.submitReal');
      expect(dialog.allValues()).toBe('real');
      // Ticked again, it is not looked at again.
      dialog.toggle('members', false);
      dialog.toggle('members', true);
      http.expectNone('/api/v2/system/data_masking/scan');
      pick('masked');
      dialog.submit();
      names();
      expect(post().request.body.resource[0].name).toBe('Dashboard');
    });

    it('scans first where no scan has seen the table', () => {
      jest.useFakeTimers();
      open();
      mask();
      tick();
      expect(dialog.needsScan()).toBe(true);
      dialog.name.setValue('Dashboard');
      dialog.submit();
      http.expectNone(r => r.url.startsWith('/api/v2/system/role?'));
      json(at('system/data_masking/scan'), {});
      jest.advanceTimersByTime(1000);
      json(at('system/data_masking'), { scan: { status: 'idle' } });
      json(at('system/data_masking/table'), {
        resource: [{ service: 'claims', scanned_at: '2026-12-26T01:00:00Z' }],
      });
      json(at('system/data_masking/column'), {
        resource: [
          { table: 'members', column: 'full_name', verdict: 'clear' },
          { table: 'claims', column: 'amount', verdict: 'clear' },
          { table: 'ssn_vault', column: 'value', verdict: 'masked' },
        ],
      });
      mask();
      jest.advanceTimersByTime(0);
      // It found none, so the values would go out: that is asked again.
      expect(dialog.notFound()).toBe('members.full_name');
      expect(dialog.made()).toBeNull();
      http.expectNone(r => r.url.startsWith('/api/v2/system/role?'));
      jest.useRealTimers();
    });

    it('shows what the scan found besides, before there is a key', () => {
      jest.useFakeTimers();
      open();
      mask();
      tick();
      expect(dialog.needsScan()).toBe(true);
      dialog.name.setValue('Dashboard');
      dialog.submit();
      http.expectNone(r => r.url.startsWith('/api/v2/system/role?'));
      json(at('system/data_masking/scan'), {});
      jest.advanceTimersByTime(1000);
      json(at('system/data_masking'), { scan: { status: 'idle' } });
      json(at('system/data_masking/table'), {
        resource: [{ service: 'claims', scanned_at: '2026-12-26T01:00:00Z' }],
      });
      json(at('system/data_masking/column'), {
        resource: [
          { table: 'members', column: 'full_name', verdict: 'masked' },
          { table: 'members', column: 'plan', verdict: 'review' },
          { table: 'claims', column: 'amount', verdict: 'clear' },
          { table: 'ssn_vault', column: 'value', verdict: 'masked' },
        ],
      });
      mask();
      jest.advanceTimersByTime(0);
      fixture.detectChanges();
      expect([...dialog.alsoFound()]).toEqual(['members.plan']);
      expect(el('give-access-also-found')).not.toBeNull();
      http.expectNone(r => r.url.startsWith('/api/v2/system/role?'));
      dialog.noteDecision({
        table: 'members',
        column: { name: 'plan' },
        at: 1,
        personal: false,
      });
      expect(dialog.personalChosen()[0].columns.map(c => c.name)).toEqual([
        'full_name',
      ]);
      jest.useRealTimers();
    });

    describe('for a key that exists', () => {
      const key = {
        keyId: 4,
        name: 'Portal',
        apiKey: 'k'.repeat(64),
        active: true,
        roleActive: true,
        roleId: 2,
        roleName: 'Reader',
        rows: [
          {
            service: 'claims',
            component: '_table/ssn_vault/*',
            verbMask: 1,
            requestorMask: 1,
          },
        ],
      };
      const role = () =>
        http.expectOne(
          r => r.method === 'GET' && r.url.endsWith('/system/role/2')
        );
      const portal = valuesCaller('key', 4, {
        name: 'Portal',
        reads: [reads('claims', 'ssn_vault', { value: 'real' })],
      });

      it('names who changes with it, once something changes', () => {
        keys = [key];
        open('Database', scan);
        const batch = valuesCaller('key', 5, { name: 'Batch job' });
        mask(realValues([{ ...portal, sharedWith: ['Batch job'] }, batch]));
        dialog.setTarget(dialog.keys()[0]);
        tick();
        // It starts from what the others get now.
        expect(dialog.values()).toBe('real');
        expect(el('give-access-shared')).toBeNull();
        dialog.setValues('masked');
        fixture.detectChanges();
        expect(dialog.sharedValues()).toBe('Batch job');
        expect(el('give-access-shared')).not.toBeNull();
      });

      it('names what a masked key gets as stored until somebody decides', () => {
        keys = [key];
        open('Database', scan);
        const wait = { service: 'claims', table: 'members', column: 'id' };
        const admins = valuesCaller('admins', 'admins', {});
        const elsewhere = { ...wait, table: 'not_ticked', column: 'other' };
        mask(realValues([portal, { ...admins, waiting: [wait, elsewhere] }]));
        dialog.setTarget(dialog.keys()[0]);
        tick();
        dialog.setValues('real');
        fixture.detectChanges();
        expect(el('give-access-undecided')).toBeNull();
        dialog.setValues('masked');
        fixture.detectChanges();
        expect(dialog.undecided().map(c => c.column)).toEqual(['id']);
        expect(el('give-access-undecided')).not.toBeNull();
      });

      it('masks before the table is added, and names what else changes', () => {
        keys = [key];
        open('Database', scan);
        mask(realValues([portal]));
        dialog.setTarget(dialog.keys()[0]);
        tick();
        expect(dialog.alsoMasked()).toBe('ssn_vault');
        dialog.submit();
        json(role(), { role_service_access_by_role_id: [] });
        http.expectNone(
          r => r.method === 'PATCH' && r.url.endsWith('/system/role/2')
        );
        const previous = { version: 'before' };
        saved(previous);
        const add = http.expectOne(
          r => r.method === 'PATCH' && r.url.endsWith('/system/role/2')
        );
        // The table was refused: the key has again what it had.
        fail(add, 403);
        expect(takeBack).toHaveBeenCalledWith(previous);
        saved();
        expect(dialog.error()?.status).toBe(403);
      });
    });
  });
});
