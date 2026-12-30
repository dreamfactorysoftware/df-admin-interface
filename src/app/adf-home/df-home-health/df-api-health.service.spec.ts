import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { ApiRow } from 'src/app/shared/setup/setup.types';
import { DfApiHealthService } from './df-api-health.service';

const api = (id: number, name: string, part: string) =>
  ({
    id,
    name,
    label: name,
    link: `/api-connections/api-types/${part}/${id}`,
  }) as ApiRow;

describe('DfApiHealthService', () => {
  const user = new BehaviorSubject<unknown>({ id: 1 });
  let health: DfApiHealthService;
  let http: HttpTestingController;
  beforeEach(() => {
    sessionStorage.clear();
    user.next({ id: 1 });
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        { provide: DfUserDataService, useValue: { userData$: user } },
      ],
    });
    health = TestBed.inject(DfApiHealthService);
    http = TestBed.inject(HttpTestingController);
  });
  const server = () => http.expectOne('/api/v2/system/health');
  const next = (name: string) =>
    http.expectOne(req => req.url.includes(`/${name}/`));

  const failing = (resource: object[]) =>
    http.expectOne(r => r.params.get('view') === 'failing').flush({ resource });
  /** When the APIs were created. */
  const made = (resource: object[]) =>
    http
      .expectOne(r => r.params.get('fields') === 'name,created_date')
      .flush({ resource });

  it('never calls by itself what costs money for each call', () => {
    health.start([
      { ...api(1, 'warehouse', 'database'), charged: true },
      api(2, 'lending', 'database'),
    ]);
    http.expectNone(req => req.url.includes('/warehouse/'));
    next('lending').flush('{}');
    server().flush({ status: 'x', checks: [] });
    expect(health.check()).toMatchObject({
      answered: 1,
      skipped: [{ label: 'warehouse', charged: true }],
    });
  });

  it('calls one that was left out only once somebody agreed', () => {
    const score = api(4, 'score', 'scripting');
    health.start([score, api(2, 'lending', 'database')]);
    next('lending').flush('{}');
    server().flush({ status: 'x', checks: [] });
    health.again(score);
    http.expectNone('/api/v2/score');
    health.again(score, true);
    // It has no start page, and said so itself.
    http.expectOne('/api/v2/score').flush('', { status: 404, statusText: 'x' });
    expect(health.of(4)?.error).toBe('');
    expect(health.check()).toMatchObject({
      total: 2,
      answered: 2,
      skipped: [],
    });
  });

  it('asks the server alone, and calls no API for it', () => {
    health.askServer();
    const parts = [{ name: 'disk', ok: true, code: 'enough' }];
    server().flush({ status: 'x', checks: parts });
    expect(health.server()).toMatchObject({ parts });
    expect(health.check()).toBeNull();
    health.askServer();
    http.verify();
  });

  it('calls each API and says which ones answered', () => {
    health.start([
      api(1, 'claims', 'database'),
      api(2, 'lending', 'database'),
      api(3, 'rates', 'network'),
      api(4, 'score', 'scripting'),
    ]);
    const claims = next('claims');
    // Not a remembered list. A page's own read is no test of a person.
    expect(claims.request.params.get('refresh')).toBe('true');
    expect(claims.request.headers.has('X-DreamFactory-Console')).toBe(false);
    claims.flush('{}');
    expect(health.check()).toMatchObject({ back: 1, total: 3, at: null });
    next('lending').flush(
      '{"error":{"message":"SQLSTATE[HY000] [2002] Connection refused"}}',
      { status: 500, statusText: 'x' }
    );
    // A remote service without a start page did answer.
    next('rates').flush('', { status: 404, statusText: 'x' });
    const parts = [
      { name: 'database', ok: true, code: 'answers' },
      { name: 'scheduler', ok: false, code: 'never' },
    ];
    server().flush({ status: 'x', checks: parts });
    const check = health.check()!;
    expect(check.parts).toEqual(parts);
    expect(check).toMatchObject({ answered: 2, total: 3 });
    expect(check.at).toBeInstanceOf(Date);
    expect(check.failed.map(f => [f.label, f.error])).toEqual([
      ['lending', 'errors.dbUnreachable'],
    ]);
    expect(health.of(2)?.detail).toBe(
      'SQLSTATE[HY000] [2002] Connection refused'
    );
    // A script could do anything, so it is only named.
    expect(check.skipped.map(s => s.label)).toEqual(['score']);
    failing([{ service: 'lending', since: '2026-12-26 00:27:04' }]);
    made([{ name: 'Lending', createdDate: '2026-12-25T20:31:14.000000Z' }]);
    expect(health.failingSince()['lending']).toBeInstanceOf(Date);
    http.verify();
  });

  it('calls one API again and corrects what Home says of it', () => {
    const rates = api(3, 'rates', 'network');
    health.start([rates, api(4, 'score', 'scripting')]);
    const failed = { status: 500, statusText: 'x' };
    next('rates').flush(
      '{"error":{"message":"No such &quot;host&quot;"}}',
      failed
    );
    server().flush({ checks: [] });
    // An older server lists calls there, without a beginning.
    failing([{ service: 'rates' }]);
    expect(health.failingSince()).toEqual({});
    expect(health.of(3)?.error).toBe('No such "host"');
    // It was not called, so nothing is known.
    expect(health.of(4)).toBeNull();
    health.again(rates);
    // The message stays while it is called.
    expect(health.of(3)).toEqual({ at: null, error: 'No such "host"' });
    next('rates').flush('{}');
    expect(health.of(3)?.error).toBe('');
    expect(health.check()).toMatchObject({ failed: [], answered: 1 });
    http.verify();
  });

  it('says since when only of failures of the API there is now', () => {
    const fails = (createdDate: string | null) => {
      health.start([api(1, 'claims', 'database')]);
      next('claims').flush('{}', { status: 500, statusText: 'x' });
      server().flush({ checks: [] });
      failing([{ service: 'claims', since: '2026-12-21 08:00:00' }]);
      made([{ name: 'claims', createdDate }]);
      return health.failingSince();
    };
    expect(fails('2026-12-20T10:00:00.000000Z')).toEqual({
      claims: new Date('2026-12-21T08:00:00Z'),
    });
    // An earlier one of this name failed on that day.
    expect(fails('2026-12-24T10:00:00.000000Z')).toEqual({});
    expect(health.of(1)?.error).toBeTruthy();
    // A server that does not say when it was created.
    expect(Object.keys(fails(null))).toEqual(['claims']);
  });

  it('says nothing of the beginning while the APIs cannot be read', () => {
    health.start([api(1, 'claims', 'database')]);
    next('claims').flush('{}', { status: 500, statusText: 'x' });
    server().flush({ checks: [] });
    failing([{ service: 'claims', since: '2026-12-21 08:00:00' }]);
    http
      .expectOne(r => r.params.get('fields') === 'name,created_date')
      .flush({}, { status: 403, statusText: 'x' });
    expect(health.failingSince()).toEqual({});
  });

  it('says what had a problem in the check before', () => {
    const rates = api(3, 'rates', 'network');
    const check = (rates: number, cache: boolean) => {
      next('rates').flush('{}', { status: rates, statusText: 'x' });
      const parts = [{ name: 'cache', ok: cache, code: '' }];
      server().flush({ checks: parts });
    };
    health.start([rates]);
    check(500, false);
    expect(health.check()?.over).toEqual([]);
    health.start([rates]);
    check(200, true);
    expect(health.check()?.over).toEqual([
      { part: 'cache' },
      { label: 'rates' },
    ]);
    health.start([rates]);
    check(200, true);
    expect(health.check()?.over).toEqual([]);
  });

  it('checks the APIs where the server does not check itself', () => {
    health.start([api(1, 'claims', 'database')]);
    server().flush({}, { status: 404, statusText: 'x' });
    next('claims').flush('{}');
    expect(health.check()).toMatchObject({ answered: 1, parts: [] });
  });

  it('does not check again by itself within five minutes', () => {
    const apis = [api(1, 'claims', 'database')];
    health.refresh(apis);
    // Nor while the first check runs.
    health.refresh(apis);
    server().flush({ checks: [] });
    next('claims').flush('{}');
    health.refresh(apis);
    http.verify();
    const later = Date.now() + 5 * 60_000;
    jest.spyOn(Date, 'now').mockReturnValue(later);
    health.refresh(apis);
    jest.restoreAllMocks();
    server();
    next('claims');
  });

  describe('how the server is set up', () => {
    const setup = [{ name: 'mail', ok: false, code: 'not_set_up', detail: '' }];

    it('is null where the server does not say', () => {
      health.askNow().subscribe();
      server().flush({ checks: [] });
      expect(health.setup()).toBeNull();
    });

    it('is asked again at once, and stays when nothing comes back', () => {
      const said: boolean[] = [];
      health.askNow().subscribe(one => said.push(one));
      server().flush({ checks: [], setup });
      expect(health.setup()).toEqual(setup);
      health.askNow().subscribe(one => said.push(one));
      server().flush('', { status: 502, statusText: 'x' });
      expect(said).toEqual([true, false]);
      expect(health.setup()).toEqual(setup);
    });

    it('comes with a whole check, and goes with whoever asked', () => {
      health.start([]);
      server().flush({ checks: [], setup });
      expect(health.setup()).toEqual(setup);
      health.askNow().subscribe();
      user.next({ id: 2 });
      server().flush({ checks: [], setup });
      expect(health.setup()).toBeNull();
    });

    it('chooses the email service for forgotten passwords', () => {
      const said: boolean[] = [];
      health.useForPasswords(12).subscribe(one => said.push(one));
      http
        .expectOne(r => r.params.get('filter') === 'type="system"')
        .flush({ resource: [{ id: 3 }] });
      const change = http.expectOne('/api/v2/system/service/3');
      expect(change.request.body).toEqual({
        config: { password_email_service_id: 12 },
      });
      change.flush({ id: 3 });
      server().flush({ checks: [], setup: [] });
      expect(said).toEqual([true]);
    });

    it('takes the word of somebody that the key is saved, not the key', () => {
      health.confirmKeySaved().subscribe();
      const call = server();
      expect(call.request.method).toBe('POST');
      expect(call.request.body).toEqual({ confirm: 'app_key_saved' });
      call.flush({ checks: [], setup: [] });
      expect(health.setup()).toEqual([]);
    });
  });

  it('keeps the check when the page is loaded again', () => {
    health.start([api(1, 'claims', 'database')]);
    server().flush({ checks: [] });
    next('claims').flush('{}');
    const { answered, at } = health.check()!;
    user.next({ id: 2 });
    expect(health.check()).toBeNull();
    user.next({ id: 1 });
    expect(health.check()).toMatchObject({ answered, at });
  });

  it('forgets the answers when somebody else signs in', () => {
    health.start([api(1, 'claims', 'database')]);
    user.next({ id: 2 });
    server().flush({ checks: [] });
    next('claims').flush('{}');
    expect(health.check()).toBeNull();
  });
});
