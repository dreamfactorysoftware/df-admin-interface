import { SimpleChange } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { Caller } from 'src/app/shared/access/access.types';
import { DfCallsService } from 'src/app/shared/calls/df-calls.service';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { DfTryItComponent } from './df-try-it.component';

function caller(
  keyId: number,
  name: string,
  component: string,
  verbMask = 1
): Caller {
  return {
    keyId,
    name,
    apiKey: `key-${keyId}`,
    active: true,
    roleId: keyId,
    roleName: `${name} role`,
    roleActive: true,
    rows: [{ service: 'mysql', component, verbMask, requestorMask: 1 }],
    calls: 0,
    lastUsedAt: null,
    lastDeniedAt: null,
    lastService: null,
    neverUsed: true,
    topServices: [],
  };
}

// Logic-only suite: exercises the pure request/snippet/scope math without
// rendering (ngOnInit HTTP fires on detectChanges, which we deliberately skip).
// The template still instantiates the transloco pipe when the component is
// created, so an empty in-memory transloco is provided.
describe('DfTryItComponent', () => {
  let component: DfTryItComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        DfTryItComponent,
        HttpClientTestingModule,
        TranslocoTestingModule.forRoot({
          langs: { en: {} },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
    }).compileComponents();
    component = TestBed.createComponent(DfTryItComponent).componentInstance;
    component.baseUrl = 'http://localhost/api/v2/mysql';
    component.identities = [
      { id: 'key-abc', label: 'Demo key', type: 'key', apiKey: 'ABC123' },
    ];
    component.selectedIdentityId = 'key-abc';
  });

  it('creates', () => {
    expect(component).toBeTruthy();
  });

  it('builds the request URL from base + path + enabled params', () => {
    component.path = '/_table/employees';
    component.params = [
      { key: 'limit', value: '5', enabled: true },
      { key: 'skip', value: '1', enabled: false },
    ];
    expect(component.requestUrl).toBe(
      'http://localhost/api/v2/mysql/_table/employees?limit=5'
    );
  });

  it('sends documented rows only once they have a value', () => {
    component.path = '/_table/users';
    component.method = 'GET';
    component.parameters = ['limit', 'offset', 'filter'].map(name => ({
      name,
      location: 'query',
      type: 'string',
      required: false,
      description: '',
    }));
    component.ngOnChanges({
      parameters: new SimpleChange([], component.parameters, false),
    });
    expect(component.requestUrl).toMatch(/users\?limit=10$/);
    component.params[2].value = '(a = 1)';
    expect(component.requestUrl).toContain('filter=(a%20%3D%201)');
  });

  it('does not send a path that still has placeholders', () => {
    component.path = '/_table/{table_name}';
    component.send();
    expect(component.loading).toBe(false);
    expect(component.errorKey).toBe('missing');
    expect(component.missing).toBe('table name');
  });

  it('says what a key may not do before a table is chosen', () => {
    const row = {
      service: 'mysql',
      component: '_table/employees',
      verbMask: 3,
      requestorMask: 1,
    };
    const caller = { active: true, roleActive: true, rows: [row] };
    const key = component.identities.find(i => i.type === 'key')!;
    component.selectedIdentityId = key.id;
    Object.assign(component.selectedIdentity, { caller });
    component.serviceName = 'mysql';
    component.path = '/_table/{table_name}';
    component.method = 'POST';
    // There is a table it may add to, so nothing is said.
    expect(component.mayNot).toBe(false);
    component.method = 'DELETE';
    expect(component.mayNot).toBe(true);
    expect(component.refusal).toMatchObject({ some: 'anyTable' });
    component.path = '/_proc/{procedure_name}';
    expect(component.refusal).toMatchObject({ some: 'anything' });
    component.path = '/_table/employees/{id}';
    expect(component.refusal.some).toBeUndefined();
    expect(component.refusal.what).toBe('employees');
  });

  it('injects the API-key header for a key identity', () => {
    const headers = component.requestHeaders;
    expect(headers['X-DreamFactory-API-Key']).toBe('ABC123');
  });

  it('generates a curl snippet from the actual request', () => {
    component.method = 'GET';
    component.path = '/_table/employees';
    component.snippetLang = 'curl';
    const snippet = component.snippet;
    expect(snippet).toContain(
      "curl -X GET 'http://localhost/api/v2/mysql/_table/employees'"
    );
    expect(snippet).toContain("-H 'X-DreamFactory-API-Key: ABC123'");
  });

  it('includes the body in POST snippets only', () => {
    component.method = 'POST';
    component.path = '/_table/employees';
    component.body = { resource: [{ name: 'ada' }] };
    component.snippetLang = 'js';
    expect(component.snippet).toContain('JSON.stringify');
    expect(component.snippet).toContain('body:');
  });

  it('maps status codes to the badge variant', () => {
    (component as any).response = { status: 200 };
    expect(component.statusVariant).toBe('success');
    (component as any).response = { status: 403 };
    expect(component.statusVariant).toBe('danger');
    (component as any).response = { status: 404 };
    expect(component.statusVariant).toBe('warning');
  });

  describe('columns a key did not get', () => {
    const answer = (as: string, body: object, ok = true) => {
      component.selectedIdentityId = as;
      (component as any).applyResult(
        ok ? 200 : 401,
        '',
        ok,
        JSON.stringify(body),
        0,
        (component as any).call
      );
    };
    const row = (record: object) => ({ resource: [record] });

    beforeEach(() => {
      component.identities.unshift({
        id: 'session',
        label: '',
        type: 'session',
      });
      component.path = '/_table/users';
      answer('session', row({ id: 1, name: 'ada', ssn: '123' }));
    });

    it('are named for the same call', () => {
      answer('key-abc', row({ id: 1, name: 'ada' }));
      expect(component.deniedFields).toEqual(['ssn']);
    });

    it('are not guessed from another table', () => {
      component.path = '/_table/orders';
      answer('key-abc', row({ order: 1 }));
      expect(component.deniedFields).toEqual([]);
    });

    it('are not listed for a refusal or an empty answer', () => {
      answer('key-abc', { error: { code: 401 } }, false);
      expect(component.deniedFields).toEqual([]);
      answer('key-abc', { resource: [] });
      expect(component.deniedFields).toEqual([]);
    });
  });

  describe('a result that a covered column kept empty', () => {
    const ask = (query: string, body: object, headers = {}) => {
      jest
        .spyOn(component, 'requestUrl', 'get')
        .mockReturnValue(`/api/v2/mysql/_table/users?${query}`);
      (component as any).askWhy(
        new Headers({ 'X-DreamFactory-Trace-Id': 't-1', ...headers }),
        JSON.stringify(body)
      );
    };
    const none = { resource: [] };
    let calls: jest.SpyInstance;

    beforeEach(() => {
      jest.useFakeTimers();
      component.method = 'GET';
      calls = jest.spyOn(TestBed.inject(DfCallsService), 'calls');
    });
    afterEach(() => jest.useRealTimers());

    it('says so from the answer, without another request', () => {
      ask('filter=ssn%3D1', none, {
        'X-DreamFactory-Masking-Rewrites': 'filter:ssn',
      });
      jest.runAllTimers();
      expect(component.noRows).toEqual({ filter: ['ssn'] });
      expect(calls).not.toHaveBeenCalled();
    });

    it('looks into the list of calls for what the answer does not say', () => {
      const noRows = { filter: [], compared: ['ssn'], link: [] };
      calls
        .mockReturnValueOnce(of({ rows: [] }))
        .mockReturnValueOnce(of({ rows: [{ noRows }] }));
      ask('filter=ssn%3D1', none);
      jest.runAllTimers();
      expect(calls).toHaveBeenCalledTimes(2);
      expect(calls).toHaveBeenLastCalledWith({ traceId: 't-1', limit: 1 });
      expect(component.noRows).toEqual(noRows);
    });

    it('asks nothing where no filter and no linked records were asked for', () => {
      ask('limit=5', none);
      ask('filter=id%3D1', { resource: [{ id: 1 }] });
      jest.runAllTimers();
      expect(calls).not.toHaveBeenCalled();
    });

    it('says nothing on a server without such a list, or for a later answer', () => {
      calls.mockReturnValue(of(null));
      ask('filter=ssn%3D1', none);
      jest.runAllTimers();
      expect(component.noRows).toBeNull();

      calls.mockClear();
      ask('filter=ssn%3D1', none);
      (component as any).forgetWhy();
      jest.runAllTimers();
      expect(calls).not.toHaveBeenCalled();
    });
  });

  it('clears the response as soon as the request is another one', () => {
    const c = component as any;
    const answered = () => {
      c.sentCall = c.callAs;
      c.response = { status: 401 };
      component.ngDoCheck();
      expect(component.response).not.toBeNull();
    };
    component.path = '/_table/users';
    answered();
    component.path = '/_table/orders';
    component.ngDoCheck();
    expect(component.response).toBeNull();
    answered();
    component.params = [{ key: 'limit', value: '5', enabled: true }];
    component.ngDoCheck();
    expect(component.response).toBeNull();
    answered();
    component.selectedIdentityId = 'session';
    component.ngDoCheck();
    expect(component.response).toBeNull();
  });

  describe('first identity', () => {
    const start = (callers: Caller[], path: string) => {
      jest
        .spyOn(TestBed.inject(DfCallersService), 'all')
        .mockReturnValue(of(callers));
      component.serviceName = 'mysql';
      component.selectedIdentityId = 'session';
      component.path = path;
      component.ngOnInit();
    };
    const goTo = (path: string) => {
      component.path = path;
      component.ngOnChanges({ path: new SimpleChange('', path, false) });
    };
    const callers = [
      caller(1, 'Orders app', '_table/orders/*'),
      caller(2, 'Users app', '_table/users/*'),
    ];

    it('is a key that may make the call', () => {
      start(callers, '/_table/users');
      expect(component.selectedIdentity.label).toBe('Users app');
    });

    it('is never a key that may write', () => {
      start([caller(1, 'Writer', '_table/users/*', 3)], '/_table/users');
      expect(component.selectedIdentityId).toBe('session');
      start(
        [caller(1, 'Writer', '_table/users/*', 3), ...callers],
        '/_table/users'
      );
      expect(component.selectedIdentity.label).toBe('Users app');
    });

    it('is the session when no key may', () => {
      start(callers, '/_table/salaries');
      expect(component.selectedIdentityId).toBe('session');
      goTo('/_table/orders');
      expect(component.selectedIdentity.label).toBe('Orders app');
    });

    it('does not change to the session by itself', () => {
      start(callers, '/_table/users');
      goTo('/_table/salaries');
      expect(component.selectedIdentity.label).toBe('Users app');
    });

    it('stays once chosen, also for a call it may not make', () => {
      start(callers, '/_table/users');
      component.selectedIdentityId = 'key-1';
      component.onIdentityChange();
      goTo('/_table/users/7');
      expect(component.selectedIdentityId).toBe('key-1');
      expect(component.mayCall(component.selectedIdentity)).toBe(false);
    });
  });

  it('takes any key, covers it and copies it whole', () => {
    component.identities = [{ id: 'other', label: '', type: 'other' }];
    component.selectedIdentityId = 'other';
    component.path = '/_table/users';
    component.send();
    expect(component.errorKey).toBe('missingKey');
    component.otherKey = ' 0123456789abcdef ';
    expect(component.requestHeaders['X-DreamFactory-API-Key']).toBe(
      '0123456789abcdef'
    );
    expect(component.snippet).toContain('0123456789abcdef');
    expect(component.displaySnippet).not.toContain('0123456789abcdef');
  });

  it('writes a placeholder instead of the session into every snippet', () => {
    const user = TestBed.inject(DfUserDataService);
    jest.spyOn(user, 'token', 'get').mockReturnValue('live-token');
    component.identities = [{ id: 'session', label: '', type: 'session' }];
    component.selectedIdentityId = 'session';
    expect(component.requestHeaders['X-DreamFactory-Session-Token']).toBe(
      'live-token'
    );
    (['curl', 'python', 'js', 'mcp'] as const).forEach(lang => {
      component.snippetLang = lang;
      expect(component.snippet).not.toContain('live-token');
    });
    component.snippetLang = 'curl';
    expect(component.snippet).toContain('YOUR_SESSION_TOKEN');
  });

  it('flags a scoped key 403 as denied, but not a session 403', () => {
    const c = component as any;
    c.response = { status: 403 };
    // Active identity is the key from beforeEach.
    expect(component.isDenied).toBe(true);
    // A 200 under the same key is not a denial.
    c.response = { status: 200 };
    expect(component.isDenied).toBe(false);
    // The admin session is never "denied" in this sense.
    component.identities.unshift({
      id: 'session',
      label: 'Session',
      type: 'session',
    });
    component.selectedIdentityId = 'session';
    c.response = { status: 403 };
    expect(component.isDenied).toBe(false);
  });

  it('says what the key may not do, and to which table', () => {
    component.path = '/_table/Appeal%20Letters/7';
    component.method = 'PATCH';
    expect(component.refusal).toMatchObject({
      deed: 'change',
      key: 'Demo key',
      what: 'Appeal Letters',
    });
    component.path = '/_schema';
    component.method = 'GET';
    expect(component.refusal).toMatchObject({ deed: 'read', what: '_schema' });
  });

  it('formats byte sizes', () => {
    expect(component.formatSize(512)).toBe('512 B');
    expect(component.formatSize(2048)).toBe('2.0 KB');
  });

  it('offers the relations of the table, and all of them', () => {
    component.relations = ['orders_by_id', 'plans_by_id'];
    expect(component.relationOptions).toEqual([
      'orders_by_id',
      'plans_by_id',
      '*',
    ]);
    component.relations = ['orders_by_id'];
    expect(component.relationOptions).toEqual(['orders_by_id']);
    component.relations = [];
    expect([component.relationOptions, component.noRelations]).toEqual([
      null,
      true,
    ]);
    component.relations = null;
    expect(component.noRelations).toBe(false);
  });
});
