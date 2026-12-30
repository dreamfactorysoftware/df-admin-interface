import { provideRealValues } from '../access/real-values.fixture';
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
import { DfDecisionsService } from '../decisions/df-decisions.service';
import { DfSetupService } from './df-setup.service';
import { keyUsage$, savesUnderWay$ } from './setup.interceptor';

type Env = { platform?: { license: string } };
type User = { id: number; isSysAdmin: boolean } | null;

describe('DfSetupService', () => {
  const user$ = new BehaviorSubject<User>(null);
  let service: DfSetupService;
  let http: HttpTestingController;
  let limits: unknown[];
  let baselines: unknown[];
  /** What the server keeps about alerts, by the end of the address. */
  let alerts: Record<string, unknown[]>;
  let environment$: BehaviorSubject<Env>;
  /** Answers for some reads that differ from the usual ones. */
  let failing: Array<[RegExp, number]>;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    limits = [];
    baselines = [];
    alerts = {};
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
        provideRealValues(),
        DfDecisionsService,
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
      .filter(({ cancelled }) => !cancelled)
      .map(request => {
        const url = request.request.url;
        const status = failing.find(([path]) => path.test(url))?.[1];
        if (status) {
          request.flush(null, { status, statusText: 'x' });
        } else if (/system\/service\?fields/.test(url)) {
          request.flush({
            resource: [
              { id: 11, name: 'claims', type: 'pgsql', createdById: 1 },
              { id: 7, name: 'db', type: 'pgsql', createdById: null },
              { id: 1, name: 'pgsql', type: 'pgsql', createdById: null },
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
        } else if (/security_baseline$/.test(url)) {
          request.flush({ resource: baselines });
        } else if (/security_baseline\//.test(url)) {
          const check = { detail: null, refs: [], fix: { kind: 'none' } };
          request.flush({
            id: 'hipaa',
            controls: [
              { ...check, id: 'masking.review', status: 'pass', title: 'a' },
              { ...check, id: 'platform.https', status: 'fail', title: 'b' },
              { ...check, id: 'manual.x', status: 'manual', title: 'c' },
            ],
          });
        } else if (/data_masking$/.test(url)) {
          request.flush({ mode: 'on', scan: { columns: 9 }, counts: null });
        } else if (/_internal\/alerts/.test(url)) {
          request.flush({ resource: alerts[url.split('/').pop() ?? ''] ?? [] });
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
    expect(service.state()?.rows).toHaveLength(1);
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

  it('re-reads only what a write changed, and counts it', fakeAsync(() => {
    signIn({ id: 1, isSysAdmin: true });
    const limit = () =>
      service.state()?.items.find(item => item.id === 'limit')?.state;
    expect(limit()).toBe('open');
    limits = [{ type: 'instance', isActive: true }];
    service.noteWrite('/api/v2/system/limit');
    tick(500);
    expect(answer()).toEqual(['/api/v2/system/limit']);
    expect(limit()).toBe('ok');
    service.noteWrite('/api/v2/user/session');
    tick(500);
    expect(answer()).toEqual([]);
  }));

  it('looks at who gets what again when a role or a key changed', fakeAsync(() => {
    signIn({ id: 1, isSysAdmin: true });
    for (const url of ['role/5', 'app/9']) {
      systemWrites$.next(`/api/v2/system/${url}`);
      tick(500);
      expect(answer()).toContain('/api/v2/system/data_masking');
    }
  }));

  it('waits for the rest of an action before it counts again', fakeAsync(() => {
    signIn({ id: 1, isSysAdmin: true });
    savesUnderWay$.next(1);
    service.noteWrite('/api/v2/system/limit');
    tick(1000);
    expect(answer()).toEqual([]);
    savesUnderWay$.next(0);
    expect(answer()).toEqual(['/api/v2/system/limit']);
    // One that takes too long does not hold up the counts.
    savesUnderWay$.next(1);
    service.noteWrite('/api/v2/system/limit');
    tick(6000);
    expect(answer()).toEqual(['/api/v2/system/limit']);
    savesUnderWay$.next(0);
  }));

  it('hears of a first call from whoever asked, without a log of calls', fakeAsync(() => {
    failing = [[/request_log/, 404]];
    signIn({ id: 1, isSysAdmin: true });
    const row = { subject_id: 9, name: 'web', requests_30d: 1 };
    const called = () =>
      service.state()?.items.find(item => item.id === 'call')?.state;
    keyUsage$.next({ resource: [{ ...row, top_services: [] }] });
    expect(called()).toBe('open');
    keyUsage$.next({
      resource: [
        { ...row, top_services: [{ service: 'claims', requests: 1 }] },
      ],
    });
    expect(called()).toBe('ok');
  }));

  it('counts the checks of the baseline that is followed', fakeAsync(() => {
    baselines = [{ id: 'hipaa', name: 'HIPAA', adopted: true }];
    const first = signIn({ id: 1, isSysAdmin: true });
    const urls = answer();
    expect(urls).toContain('/api/v2/system/security_baseline/hipaa');
    // Masking and the baseline both need it.
    const asked = [...first, ...urls].filter(url => /data_masking/.test(url));
    expect(asked.sort()).toEqual([
      '/api/v2/system/data_masking',
      '/api/v2/system/data_masking/table',
    ]);
    expect(service.followed()).toMatchObject({
      name: 'HIPAA',
      checks: [
        { id: 'platform.https', state: 'fail' },
        { id: 'masking.review', state: 'pass' },
      ],
    });
    // Any setting can be behind a check.
    service.noteWrite('/api/v2/system/cors/3');
    tick(500);
    expect(answer()).toEqual(['/api/v2/system/security_baseline']);
    answer();
  }));

  it('honors what was marked as not needed, for every administrator', fakeAsync(() => {
    user$.next({ id: 1, isSysAdmin: true });
    tick(2000);
    http.expectOne('/api/v2/system/custom').flush({
      resource: [{ name: 'ui_setup', value: { dismissed: ['limit:claims'] } }],
    });
    answer();
    expect(service.state()?.rows[0].ports.limit.idle).toBe('dismissed');
  }));

  it('names the type of an API for people', fakeAsync(() => {
    signIn({ id: 1, isSysAdmin: true });
    expect(service.state()?.rows[0].typeLabel).toBe('PostgreSQL');
    expect(service.countIn(['Database'])).toBe(1);
    expect(service.countIn(['File'])).toBe(0);
    // The list has it as well.
    expect(service.builtInOf(['Database'])).toBe(1);
  }));

  it('knows nothing, and says why, when the APIs cannot be read', fakeAsync(() => {
    failing = [[/system\/service(\?fields|_type)/, 500]];
    signIn({ id: 1, isSysAdmin: true });
    expect(service.state()).toBeNull();
    expect(service.countIn(['Database'])).toBeUndefined();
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

  it('counts alerts once a failing API and a refused key are reported', fakeAsync(() => {
    const state = () => {
      signIn({ id: 1, isSysAdmin: true });
      answer();
      const alert = service.state()?.items.find(i => i.id === 'alert')?.state;
      user$.next(null);
      return alert;
    };
    const rule = (event_pattern: string, conditions: object | null = null) => ({
      event_pattern,
      channel_id: 3,
      is_active: true,
      conditions,
    });
    const both = ['api.failing', 'key.refused_repeatedly'];
    alerts = {
      channels: [{ id: 3, is_active: true, target: 'not configured' }],
      events: [...both, 'key.changed'].map(pattern => ({ pattern })),
      rules: both.map(event => rule(event)),
    };
    expect(state()).toBe('open');
    alerts['channels'] = [{ id: 3, is_active: true, target: 'a@example.com' }];
    expect(state()).toBe('ok');
    // Set up is not enough where the server knows whether messages arrive.
    const email = { id: 3, is_active: true, target: 'a@example.com' };
    alerts['channels'] = [{ ...email, state: 'untried' }];
    expect(state()).toBe('open');
    alerts['channels'] = [{ ...email, state: 'delivers' }];
    expect(state()).toBe('ok');
    alerts['rules'] = [rule(both[0]), rule(both[1], { app_id: 4 })];
    expect(state()).toBe('open');
    // A server without such conditions has nothing more to offer.
    alerts['events'] = [{ pattern: 'system.role.*' }];
    expect(state()).toBe('ok');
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
