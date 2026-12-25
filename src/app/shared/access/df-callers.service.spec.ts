import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { caseInterceptor } from '../interceptors/case.interceptor';
import { Caller } from './access.types';
import { DfCallersService } from './df-callers.service';

const JSON_TYPE = { headers: { 'Content-Type': 'application/json' } };
const usage = (change = {}) => ({
  resource: [
    {
      subject_id: 4,
      never_used: false,
      last_used_at: '2026-12-24 23:14:52',
      last_denied_at: null,
      last_service: 'claims',
      last_status: 200,
      requests_30d: 60,
      top_services: [{ service: 'claims', requests: 59 }],
      ...change,
    },
  ],
});

describe('DfCallersService', () => {
  let service: DfCallersService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([caseInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    service = TestBed.inject(DfCallersService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    http.verify();
    jest.useRealTimers();
  });

  const read = (name: string) =>
    http.expectOne(r => r.url === `/api/v2/system/${name}`);

  function answer(without: string[] = []) {
    const app = (id: number, name: string, role_id: number | null) => ({
      id,
      name,
      api_key: `key-${id}`,
      is_active: true,
      role_id,
    });
    const access = (service_id: number | null, component: string) => ({
      service_id,
      component,
      verb_mask: 1,
      requestor_mask: 1,
    });
    const bodies: Record<string, unknown> = {
      app: {
        resource: [
          app(1, 'admin', null),
          app(4, 'Dashboard', 2),
          app(5, 'Portal', 3),
        ],
      },
      role: {
        resource: [
          {
            id: 2,
            name: 'Reader',
            is_active: true,
            role_service_access_by_role_id: [access(10, '_table/claims/*')],
          },
          {
            id: 3,
            name: 'Other',
            is_active: false,
            role_service_access_by_role_id: [access(99, '*')],
          },
        ],
      },
      service: { resource: [{ id: 10, name: 'claims' }] },
      access_usage: usage(),
    };
    for (const [name, body] of Object.entries(bodies)) {
      const request = read(name);
      if (without.includes(name)) {
        request.flush(null, { status: 403, statusText: 'Forbidden' });
      } else {
        request.flush(body as object, JSON_TYPE);
      }
    }
  }

  it('joins keys, roles and use', () => {
    let callers: Caller[] = [];
    service.all().subscribe(all => (callers = all));
    answer();
    expect(callers[1]).toMatchObject({
      keyId: 4,
      name: 'Dashboard',
      apiKey: 'key-4',
      roleName: 'Reader',
      roleActive: true,
      rows: [{ service: 'claims', component: '_table/claims/*' }],
      calls: 60,
      lastUsedAt: new Date('2026-12-24T23:14:52Z'),
      topServices: [{ service: 'claims', requests: 59 }],
      usageKnown: true,
    });
    // No record of its use is not the same as never used.
    expect(callers[0]).toMatchObject({
      rows: [],
      calls: null,
      neverUsed: false,
      usageKnown: false,
    });
  });

  it('never takes an unknown service for every service', () => {
    let callers: Caller[] = [];
    service.all().subscribe(all => (callers = all));
    answer();
    expect(callers[2].rows[0].service).toBe('#99');
  });

  it('reads once for several pages, and again when asked to', () => {
    service.all().subscribe();
    service.all().subscribe();
    answer();
    service.all().subscribe();
    http.expectNone('/api/v2/system/app');
    service.all(true).subscribe();
    answer();
  });

  it('finds the keys that reach a service', () => {
    let names: string[] = [];
    service
      .forService('claims')
      .subscribe(all => (names = all.map(({ name }) => name)));
    answer();
    expect(names).toEqual(['Dashboard']);
  });

  it('works without the usage report', () => {
    let callers: Caller[] = [];
    service.all().subscribe(all => (callers = all));
    answer(['access_usage']);
    expect(callers[1]).toMatchObject({ calls: null, usageKnown: false });
  });

  it('fails rather than say that nobody has access', () => {
    const failed = jest.fn();
    service.forService('claims').subscribe({ error: failed });
    answer(['role']);
    expect(failed).toHaveBeenCalled();
  });

  it('reports a key again only when a call moved it', () => {
    jest.useFakeTimers();
    const calls: Array<number | null> = [];
    const sub = service.watch(4).subscribe(caller => calls.push(caller.calls));
    answer();
    expect(calls).toEqual([60]);
    jest.advanceTimersByTime(2000);
    read('access_usage').flush(usage(), JSON_TYPE);
    expect(calls).toEqual([60]);
    jest.advanceTimersByTime(2000);
    read('access_usage').flush(usage({ requests_30d: 61 }), JSON_TYPE);
    expect(calls).toEqual([60, 61]);
    // One failed read is no news.
    jest.advanceTimersByTime(2000);
    read('access_usage').flush(null, { status: 500, statusText: 'Error' });
    expect(calls).toEqual([60, 61]);
    sub.unsubscribe();
    jest.advanceTimersByTime(4000);
  });
});
