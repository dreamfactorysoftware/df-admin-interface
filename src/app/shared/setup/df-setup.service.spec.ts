import { NgZone } from '@angular/core';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { BehaviorSubject, of } from 'rxjs';
import { DfPaywallService } from '../services/df-paywall.service';
import { DfSystemConfigDataService } from '../services/df-system-config-data.service';
import { DfUserDataService } from '../services/df-user-data.service';
import { systemWrites$ } from '../utilities/system-writes';
import { DfSetupService } from './df-setup.service';

type Env = { platform?: { license: string } };
type User = { id: number; isSysAdmin: boolean } | null;

describe('DfSetupService', () => {
  const user$ = new BehaviorSubject<User>(null);
  let service: DfSetupService;
  let http: HttpTestingController;
  let limits: unknown[];
  let environment$: BehaviorSubject<Env>;
  /** Answers for some reads that differ from the usual ones. */
  let failing: Array<[RegExp, number]>;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    limits = [];
    failing = [];
    user$.next(null);
    environment$ = new BehaviorSubject<Env>({ platform: { license: 'GOLD' } });
    const system = {
      resource: [
        'limit',
        'data_masking',
        'security_baseline',
        'semantic',
        'event_script',
        'scheduler',
        'aauth',
      ].map(name => ({ name })),
    };
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        { provide: DfUserDataService, useValue: { userData$: user$ } },
        {
          provide: DfPaywallService,
          useValue: {
            isFeatureLocked: (_: string, license: string) => license !== 'GOLD',
          },
        },
        {
          provide: DfSystemConfigDataService,
          useValue: {
            environment$,
            system,
            fetchSystemData: () => of(system),
          },
        },
      ],
    });
    service = TestBed.inject(DfSetupService);
    http = TestBed.inject(HttpTestingController);
    service.start();
  });

  const answer = () =>
    http
      .match(() => true)
      .map(request => {
        const url = request.request.url;
        const status = failing.find(([path]) => path.test(url))?.[1];
        if (status) {
          request.flush(null, { status, statusText: 'x' });
        } else if (/system\/service\?fields/.test(url)) {
          request.flush({
            resource: [
              { id: 11, name: 'claims', type: 'pgsql', createdById: 1 },
            ],
          });
        } else if (/service_type/.test(url)) {
          request.flush({
            resource: [
              { name: 'pgsql', group: 'Database', label: 'PostgreSQL' },
            ],
          });
        } else if (/system\/limit/.test(url)) {
          request.flush({ resource: limits });
        } else if (/scheduler/.test(url)) {
          request.flush(null, { status: 403, statusText: 'Forbidden' });
        } else {
          request.flush({ resource: [] });
        }
        return url;
      });
  const signIn = (user: User) => {
    user$.next(user);
    tick(2000);
    return answer();
  };

  it('reads nothing for people who are not admins', fakeAsync(() => {
    expect(signIn({ id: 2, isSysAdmin: false })).toEqual([]);
    expect(service.state()).toBeNull();
  }));

  it('reads once per sign-in and forgets on sign-out', fakeAsync(() => {
    expect(signIn({ id: 1, isSysAdmin: true }).length).toBeGreaterThan(5);
    expect(signIn({ id: 1, isSysAdmin: true })).toEqual([]);
    expect(service.navTodo().has('/api-security/rate-limiting')).toBe(true);
    user$.next(null);
    expect(service.state()).toBeNull();
  }));

  it('shows the last answer at once after a reload, for the same person only', fakeAsync(() => {
    signIn({ id: 1, isSysAdmin: true });
    const saved = sessionStorage.getItem('setupFacts') ?? '';
    user$.next(null);
    expect(sessionStorage.getItem('setupFacts')).toBeNull();
    sessionStorage.setItem('setupFacts', saved);
    user$.next({ id: 1, isSysAdmin: true });
    expect(service.state()?.rows).toHaveLength(1);
    user$.next({ id: 3, isSysAdmin: true });
    expect(service.state()).toBeNull();
    tick(2000);
  }));

  it('waits for the licence, which the login page does not read', fakeAsync(() => {
    environment$.next({});
    expect(signIn({ id: 1, isSysAdmin: true })).not.toContain(
      '/api/v2/system/limit'
    );
    environment$.next({ platform: { license: 'GOLD' } });
    answer();
    const limit = service.state()?.items.find(i => i.id === 'limit');
    expect(limit).toMatchObject({ locked: false, state: 'open' });
  }));

  it('leaves out what the server refuses', fakeAsync(() => {
    signIn({ id: 1, isSysAdmin: true });
    expect(service.state()?.items.map(i => i.id)).not.toContain('task');
  }));

  it('still reads what an earlier write changed when another one follows', fakeAsync(() => {
    signIn({ id: 1, isSysAdmin: true });
    systemWrites$.next('/api/v2/system/app');
    tick(500);
    const [ended] = http.match(r => /system\/app/.test(r.url));
    systemWrites$.next('/api/v2/system/limit');
    tick(500);
    expect(ended.cancelled).toBe(true);
    const urls = answer();
    expect(urls.some(url => /system\/app/.test(url))).toBe(true);
    expect(urls).toContain('/api/v2/system/limit');
  }));

  it('re-reads only what a write changed, and says what was finished', fakeAsync(() => {
    signIn({ id: 1, isSysAdmin: true });
    limits = [{ type: 'instance', isActive: true }];
    service.noteWrite('/api/v2/system/limit');
    tick(500);
    expect(answer()).toEqual(['/api/v2/system/limit']);
    expect(service.finished()?.id).toBe('limit');
    expect(service.navTodo().has('/api-security/rate-limiting')).toBe(false);
    service.noteWrite('/api/v2/user/session');
    tick(500);
    expect(answer()).toEqual([]);
  }));

  it('looks again when someone returns, in full only after a minute', fakeAsync(() => {
    signIn({ id: 1, isSysAdmin: true });
    service.revisit();
    tick(500);
    expect(answer()).toEqual([
      '/api/v2/system/access_usage',
      '/_internal/ai/mcp-usage?period=30d',
    ]);
    tick(61_000);
    service.revisit();
    tick(500);
    expect(answer().length).toBeGreaterThan(5);
  }));

  it('shares "not needed" with the other admins', fakeAsync(() => {
    signIn({ id: 1, isSysAdmin: true });
    service.setDismissed('limit', true, 'claims');
    const first = http.expectOne('/api/v2/system/custom');
    expect(first.request.method).toBe('POST');
    expect(first.request.body.resource[0].value).toEqual({
      dismissed: ['limit:claims'],
    });
    first.flush({ resource: [] });
    service.setDismissed('limit', false, 'claims');
    expect(http.expectOne('/api/v2/system/custom').request.method).toBe('PUT');
  }));

  it('puts a choice made before the shared record was read on top of it', fakeAsync(() => {
    signIn({ id: 1, isSysAdmin: true });
    const facts = sessionStorage.getItem('setupFacts') ?? '';
    user$.next(null);
    sessionStorage.setItem('setupFacts', facts);
    user$.next({ id: 1, isSysAdmin: true });
    // The page shows the last answer already, so it can be used.
    service.setDismissed('limit', true);
    http.expectNone('/api/v2/system/custom');
    tick(2000);
    http.expectOne('/api/v2/system/custom').flush({
      resource: [{ name: 'ui_setup', value: { dismissed: ['mcp'] } }],
    });
    const write = http.expectOne('/api/v2/system/custom');
    expect(write.request.method).toBe('PUT');
    expect(write.request.body.resource[0].value).toEqual({
      dismissed: ['mcp', 'limit'],
    });
    write.flush({ resource: [] });
    answer();
  }));

  it('creates the shared record once when two choices follow each other', fakeAsync(() => {
    signIn({ id: 1, isSysAdmin: true });
    service.setDismissed('limit', true);
    service.setDismissed('mcp', true);
    const first = http.expectOne('/api/v2/system/custom');
    expect(first.request.method).toBe('POST');
    first.flush({ resource: [] });
    const second = http.expectOne('/api/v2/system/custom');
    expect(second.request.method).toBe('PUT');
    expect(second.request.body.resource[0].value).toEqual({
      dismissed: ['limit', 'mcp'],
    });
    second.flush({ resource: [] });
  }));

  it('shows no dots while setup is hidden', fakeAsync(() => {
    signIn({ id: 1, isSysAdmin: true });
    service.setHidden(true);
    expect(service.navTodo().size).toBe(0);
    expect(service.navNew().size).toBe(0);
    expect(localStorage.getItem('setupHidden')).toBe('true');
  }));

  it('names the type of an API for people', fakeAsync(() => {
    signIn({ id: 1, isSysAdmin: true });
    expect(service.state()?.rows[0].typeLabel).toBe('PostgreSQL');
    expect(service.countIn(['Database'])).toBe(1);
    expect(service.countIn(['File'])).toBe(0);
  }));

  it('knows nothing, and says why, when the APIs cannot be read', fakeAsync(() => {
    failing = [[/system\/service(\?fields|_type)/, 500]];
    signIn({ id: 1, isSysAdmin: true });
    expect(service.state()).toBeNull();
    expect(service.countIn(['Database'])).toBeUndefined();
    expect(service.navTodo().size).toBe(0);
    expect(service.failure()?.status).toBe(500);
    failing = [];
    service.load();
    answer();
    expect(service.failure()).toBeNull();
    expect(service.state()?.rows).toHaveLength(1);
  }));

  it('tells a refusal from a failure', fakeAsync(() => {
    failing = [[/./, 403]];
    signIn({ id: 1, isSysAdmin: true });
    expect(service.failure()?.status).toBe(403);
    expect(service.state()).toBeNull();
  }));

  it('keeps the last answer when one read fails later', fakeAsync(() => {
    limits = [{ type: 'instance', isActive: true }];
    signIn({ id: 1, isSysAdmin: true });
    const before = service.state();
    failing = [[/system\/limit/, 502]];
    service.noteWrite('/api/v2/system/limit');
    tick(500);
    answer();
    expect(service.state()?.done).toBe(before?.done);
    expect(service.state()?.total).toBe(before?.total);
  }));

  it('goes on with the API someone just worked on', fakeAsync(() => {
    signIn({ id: 1, isSysAdmin: true });
    limits = [{ type: 'instance.service', serviceId: 11, isActive: true }];
    service.noteWrite('/api/v2/system/limit');
    tick(500);
    answer();
    expect(service.finished()).toMatchObject({ id: 'limit', apiId: 11 });
    expect(service.nextStep()).toMatchObject({ id: 'access', api: 'claims' });
  }));

  const isAway = (id: string) =>
    service.goals()?.away.some(step => step.id === id);

  it('puts a step away for this person, until its time has come', fakeAsync(() => {
    signIn({ id: 1, isSysAdmin: true });
    service.putAway('limit', Date.now() + 7 * 86_400_000);
    const write = http.expectOne('/api/v2/user/custom');
    expect(write.request.body.resource[0]).toMatchObject({
      name: 'ui_setup_later',
      value: { steps: [{ step: 'limit' }] },
    });
    write.flush({ resource: [] });
    expect(isAway('limit')).toBe(true);
    tick(8 * 86_400_000);
    service.revisit();
    tick(500);
    answer();
    expect(isAway('limit')).toBe(false);
  }));

  it('reads what this person put away in another browser', fakeAsync(() => {
    user$.next({ id: 1, isSysAdmin: true });
    tick(2000);
    http.expectOne('/api/v2/user/custom').flush({
      resource: [
        {
          name: 'ui_setup_later',
          value: { version: 1, steps: [{ step: 'limit', until: 'never' }] },
        },
      ],
    });
    answer();
    expect(isAway('limit')).toBe(true);
    service.putAway('limit', null);
    const write = http.expectOne('/api/v2/user/custom');
    expect(write.request.body.resource[0].value.version).toBe(1);
    expect(isAway('limit')).toBe(false);
  }));

  it('forgets the choices of one person when the next signs in', fakeAsync(() => {
    signIn({ id: 1, isSysAdmin: true });
    service.putAway('limit', 'never');
    answer();
    signIn({ id: 3, isSysAdmin: true });
    expect(isAway('limit')).toBe(false);
  }));

  it('reads inside the zone, also when the browser calls back outside it', fakeAsync(() => {
    const host = globalThis as { requestIdleCallback?: unknown };
    const before = host.requestIdleCallback;
    let run: () => void = jest.fn();
    host.requestIdleCallback = (callback: () => void) => (run = callback);
    let inZone: boolean | undefined;
    jest.spyOn(service, 'load').mockImplementation(() => {
      inZone = NgZone.isInAngularZone();
    });
    signIn({ id: 1, isSysAdmin: true });
    run();
    host.requestIdleCallback = before;
    expect(inZone).toBe(true);
  }));
});
