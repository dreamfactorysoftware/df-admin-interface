import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MatDialogModule } from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { ActivatedRoute, Params, Router, provideRouter } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { BehaviorSubject, of } from 'rxjs';
import { DfCallersService } from '../shared/access/df-callers.service';
import {
  provideRealValues,
  realValues,
} from '../shared/access/real-values.fixture';
import { aCaller } from '../shared/calls/calls-testing';
import { DfSystemConfigDataService } from '../shared/services/df-system-config-data.service';
import { caseInterceptor } from '../shared/interceptors/case.interceptor';
import { DfSnackbarService } from '../shared/services/df-snackbar.service';
import { DfUserDataService } from '../shared/services/df-user-data.service';
import { DfActivityComponent } from './df-activity.component';

const JSON_TYPE = { headers: { 'Content-Type': 'application/json' } };
const DANA = { id: 1, name: 'Dora Hale', email: 'dora@example.org' };
const row = (id: number, extra: object = {}) => ({
  id,
  at: '2026-12-25 19:59:34',
  trace_id: `t${id}`,
  app_id: 4,
  caller: 'Claims dashboard',
  user_id: null,
  user: null,
  agent: null,
  role_id: 7,
  role: 'Claims analyst',
  service: 'claims',
  resource: '_table/members',
  table: 'members',
  verb: 'GET',
  status: 200,
  outcome: 'ok',
  reason: null,
  error: null,
  rows: 1,
  query: '',
  client_ip: '10.0.0.4',
  console: false,
  lookup: false,
  masked_fields: [],
  real_fields: [],
  tool: null,
  ...extra,
});

describe('DfActivityComponent', () => {
  let http: HttpTestingController;

  function create(
    query: Params,
    createdAt: Date | null = null,
    from: string | null = null
  ) {
    const params = new BehaviorSubject<Params>(query);
    TestBed.configureTestingModule({
      imports: [
        DfActivityComponent,
        NoopAnimationsModule,
        MatDialogModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([caseInterceptor])),
        provideHttpClientTesting(),
        provideRealValues(realValues([])),
        {
          provide: DfCallersService,
          useValue: { all: () => of([aCaller({ createdAt })]) },
        },
        {
          provide: DfSnackbarService,
          useValue: { openSnackBar: jest.fn(), setPageLabel: jest.fn() },
        },
        {
          provide: DfUserDataService,
          useValue: { userData$: of(null), userData: DANA },
        },
        {
          provide: DfSystemConfigDataService,
          useValue: { environment: {}, system: {}, system$: of({}) },
        },
        {
          provide: ActivatedRoute,
          useValue: { queryParams: params, snapshot: { queryParams: query } },
        },
      ],
    });
    const router = TestBed.inject(Router);
    if (from) {
      jest.spyOn(router, 'getCurrentNavigation').mockReturnValue({
        previousNavigation: { finalUrl: router.parseUrl(from) },
      } as never);
    }
    const navigate = jest
      .spyOn(router, 'navigate')
      .mockImplementation((_, extras) => {
        params.next({ ...params.value, ...extras?.queryParams });
        return Promise.resolve(true);
      });
    const fixture = TestBed.createComponent(DfActivityComponent);
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    const text = (id: string) =>
      (fixture.nativeElement as HTMLElement)
        .querySelector(`[data-testid="${id}"]`)
        ?.textContent?.replace(/\s+/g, ' ')
        .trim();
    return { fixture, text, navigate, component: fixture.componentInstance };
  }

  /** What was asked of the log so far, answered. */
  function log(rows: object[], meta: object = {}) {
    const asked: string[] = [];
    http
      .match(r => r.url.endsWith('request_log'))
      .filter(r => !r.cancelled)
      .forEach(r => {
        asked.push(r.request.params.toString());
        const { params } = r.request;
        const summary = params.get('view') === 'summary';
        const wanted = params.get('console');
        r.flush(
          {
            resource: summary
              ? [
                  {
                    ...row(0),
                    ok: 3,
                    refused: 0,
                    limited: 0,
                    failed: 0,
                    tests: 2,
                  },
                ]
              : rows.filter(
                  one =>
                    wanted === null ||
                    `${(one as { console: boolean }).console}` === wanted
                ),
            meta: { next_before: null, since: '2026-12-20 08:00:00', ...meta },
          },
          JSON_TYPE
        );
      });
    return asked;
  }

  /** Answers until nothing is asked any more. */
  async function settle(
    fixture: { detectChanges: () => void },
    rows: object[],
    meta: object = {}
  ): Promise<void> {
    for (let i = 0; i < 6; i++) {
      log(rows, meta);
      fixture.detectChanges();
      // A list says on the next turn whether there is a log.
      await new Promise(done => setTimeout(done));
      fixture.detectChanges();
    }
  }

  it('counts real calls, and tests apart from them', async () => {
    const { fixture, text, component } = create({});
    const rows = [
      row(5, { console: true }),
      row(4, {
        console: true,
        verb: 'POST',
        status: 400,
        outcome: 'failed',
        write_check: 'allowed',
      }),
      row(3),
    ];
    await settle(fixture, rows, { fields_since: '2026-12-21 08:00:00' });
    expect(component.callFilter()).toMatchObject({ console: false });
    expect(text('outcome-all')).toBe('Calls 3');
    expect(text('outcome-failed')).toBe('Failed 0');
    expect(text('outcome-tests')).toBe('Tests 2');
  });

  it('asks for slow calls only where the server knows them', async () => {
    const { fixture, text, component } = create({ slow: '1' });
    await settle(fixture, [row(1, { duration_ms: 7000 })], {
      views: ['calls', 'log'],
    });
    expect(component.callFilter()).toMatchObject({ slow: true });
    expect(component.callFilter().since).toBeTruthy();
    expect(text('slow-note')).toBeTruthy();

    TestBed.resetTestingModule();
    const older = create({ slow: '1' });
    await settle(older.fixture, [row(1)], { views: ['calls'] });
    expect(older.component.callFilter().slow).toBeUndefined();
    expect(older.text('slow-note')).toBeUndefined();
  });

  it('adds up only the calls that ended as asked for', async () => {
    const { fixture, component } = create({ outcome: 'ok' });
    await settle(fixture, [row(1)]);
    expect(component.totalsNote()).toBe('3 answered, 1 caller');
    expect(component.totalRows()).toHaveLength(1);
    component.asked.set(['refused']);
    expect(component.totalRows()).toHaveLength(0);
  });

  it('opens a deleted key only where no other has its number', async () => {
    const { fixture, component } = create({});
    await settle(fixture, [row(1)]);
    const { counted } = component;
    const was = counted()!;
    const deleted = (appId: number) =>
      counted.set({
        ...was,
        rows: was.rows.map(r => ({ ...r, appId, keyDeleted: true })),
      });
    deleted(4);
    expect(component.totalRows()[0].opens).toBe(false);
    deleted(99);
    expect(component.totalRows()[0].opens).toBe(true);
  });

  it('has the numbers of the server, the same with every filter', async () => {
    const tally = (calls: number, tests = 0, sampled = false) => ({
      calls,
      tests,
      sampled,
    });
    const meta = {
      counts: {
        all: tally(13, 6, true),
        ok: tally(10, 3),
        refused: tally(3, 3),
        limited: tally(0),
        failed: tally(0),
      },
    };
    const views = [{}, { outcome: 'refused' }, { tests: '1' }, { pages: '1' }];
    for (const query of views) {
      TestBed.resetTestingModule();
      const { fixture, text, component } = create(query);
      await settle(fixture, [row(1)], meta);
      expect(text('outcome-all')).toBe('Calls 7+');
      expect(text('outcome-ok')).toBe('Answered 7');
      expect(text('outcome-refused')).toBe('Refused 0');
      expect(text('outcome-tests')).toBe('Tests 6');
      expect(component.callFilter().console).toBe(
        'tests' in query || 'pages' in query
      );
    }
  });

  it('shows the tests at the first visit where nobody else has called', async () => {
    const tally = (calls: number, tests = calls) => ({
      calls,
      tests,
      sampled: false,
    });
    const meta = (all: object) => ({
      counts: {
        all,
        ok: tally(2),
        refused: tally(0),
        limited: tally(0),
        failed: tally(0),
      },
    });
    const visit = async (query: Params, all: object) => {
      TestBed.resetTestingModule();
      const made = create(query);
      const go = jest.spyOn(made.component, 'go').mockImplementation();
      await settle(made.fixture, [row(1, { console: true })], meta(all));
      return { ...made, go };
    };
    const { go, component } = await visit({}, tally(2));
    expect(go.mock.calls).toEqual([[{ tests: 1 }]]);
    // Back at the calls, it stays there.
    component.refresh();
    expect(go).toHaveBeenCalledTimes(1);
    // Somebody called, a link asks for something, or nothing was tried.
    expect((await visit({}, tally(3, 2))).go).not.toHaveBeenCalled();
    expect((await visit({ tests: '0' }, tally(2))).go).not.toHaveBeenCalled();
    expect((await visit({ key: '4' }, tally(2))).go).not.toHaveBeenCalled();
    expect((await visit({}, tally(0))).go).not.toHaveBeenCalled();

    const { text } = await visit({ tests: '1' }, tally(2));
    expect(text('only-tests')).toContain('callsOnlyTests');
    expect(text('outcome-refused')).toBeUndefined();
    expect(text('outcome-all')).toBe('Calls 0');
  });

  it('counts a write check as a test, and says who saw real values', async () => {
    const tally = (calls: number, more = {}) => ({
      calls,
      tests: 0,
      sampled: false,
      sampled_calls: 0,
      write_checks: 0,
      ...more,
    });
    const meta = {
      fields_since: '2026-12-21 08:00:00',
      counts: {
        all: tally(14, {
          tests: 2,
          sampled: true,
          sampled_calls: 2,
          write_checks: 2,
        }),
        ok: tally(10, { tests: 1, write_checks: 1 }),
        refused: tally(3, { sampled: true, sampled_calls: 2 }),
        limited: tally(0),
        failed: tally(1, { tests: 1, write_checks: 1 }),
      },
    };
    const { fixture, text, component } = create({});
    await settle(fixture, [row(1)], meta);
    // 9 answered, 3 refused, none failed.
    expect(text('outcome-all')).toBe('Calls 12');
    expect(text('outcome-ok')).toBe('Answered 9');
    expect(text('outcome-refused')).toBe('Refused 3');
    expect(text('outcome-failed')).toBe('Failed 0');
    expect(text('outcome-tests')).toBe('Tests 2');
    // A number of other calls than these is not beside them.
    expect(text('outcome-real')).toBe('Real values given');
    TestBed.resetTestingModule();
    const real = create({ personal: 'real' });
    await settle(real.fixture, [row(1)], meta);
    // Whoever it was: also what an administrator read on these pages.
    expect(real.component.callFilter()).not.toHaveProperty('console');
    expect(real.component.realCount()).toBe('14');
    expect(real.component.totalsNote()).toContain(
      'without tests and page reads'
    );
    expect(component.callFilter().console).toBe(false);
    expect(real.text('calls-pages')).toBeUndefined();
  });

  it('asks for exactly the calls that a number stands for', async () => {
    const { fixture, component, text } = create({
      personal: 'any',
      column: 'ssn',
      admins: '0',
      api: 'claims',
      table: 'members',
      outcome: 'ok',
      tests: '0',
      since: '2026-12-01T10:00:00.000Z',
      until: '2026-12-20T10:00:00.000Z',
    });
    // Whether this server can is asked before the list is drawn.
    expect(log([row(1)], { fields_since: '2026-12-10 08:00:00' })).toEqual([
      'limit=1',
    ]);
    await settle(fixture, [row(1)], { fields_since: '2026-12-10 08:00:00' });
    expect(component.callFilter()).toMatchObject({
      personal: 'any',
      column: 'ssn',
      admins: false,
      console: false,
      since: new Date('2026-12-01T10:00:00Z'),
      until: new Date('2026-12-20T10:00:00Z'),
    });
    expect(text('link-note')).toBe(
      'Only answers with the column ssn, without those to administrators.'
    );
    expect(text('outcome-ok')).toBe('Answered 3');
  });

  it('begins with the key, not with a deleted one that had its number', async () => {
    const made = new Date(Date.now() - 3_600_000);
    const { fixture, component } = create({ key: '4' }, made);
    await settle(fixture, []);
    expect(component.callFilter().since).toEqual(made);
  });

  it('begins with the key somebody has just made and comes from', async () => {
    const { fixture, component, navigate } = create(
      {},
      new Date(),
      '/home/live/4?change=ab'
    );
    await settle(fixture, [row(1)]);
    expect(navigate).toHaveBeenCalledWith(
      [],
      expect.objectContaining({ queryParams: { key: 4 }, replaceUrl: true })
    );
    expect(component.callFilter()).toMatchObject({ appId: 4 });
    expect(component.settling()).toBe(false);
    // The way to all of them is on the page.
    expect(component.filtered()).toBe(true);
  });

  it('shows all calls where the key is older, or something was asked', async () => {
    const old = create({}, new Date(2020, 1, 1), '/home/live/4');
    await settle(old.fixture, [row(1)]);
    expect(old.navigate).not.toHaveBeenCalled();
    expect(old.component.callFilter().appId).toBeUndefined();

    TestBed.resetTestingModule();
    const asked = create({ api: 'claims' }, new Date(), '/home/live/4');
    await settle(asked.fixture, [row(1)]);
    expect(asked.component.callFilter()).toMatchObject({ service: 'claims' });
    expect(asked.component.callFilter().appId).toBeUndefined();

    TestBed.resetTestingModule();
    const elsewhere = create({}, new Date(), '/home');
    await settle(elsewhere.fixture, [row(1)]);
    expect(elsewhere.component.callFilter().appId).toBeUndefined();
  });

  it('waits for the people before it looks for the changes of one', () => {
    const { fixture, component, text } = create({
      view: 'changes',
      by: DANA.email,
    });
    expect(http.match(r => r.url.endsWith('change_log')).length).toBe(0);
    expect(text('changes-none')).toBeUndefined();
    http
      .match(r => /system\/(admin|user)$/.test(r.url))
      .forEach(r => r.flush({ resource: [DANA] }, JSON_TYPE));
    fixture.detectChanges();
    const asked = http.expectOne(r => r.url.endsWith('change_log'));
    expect(asked.request.params.get('actor_id')).toBe('1');
    expect(component.authorChoices()).toEqual([
      [DANA.email, 'You'],
      ['ai', 'AI clients'],
    ]);
  });

  it('shows what AI clients did, for whom ever', () => {
    const { component } = create({ view: 'changes', by: 'ai' });
    const test = component.changeTest() as unknown as (one: object) => boolean;
    const one = { name: 'Loans', actor: 'Dana', client: 'Claude' };
    expect(test({ ...one, origin: 'ai_client' })).toBe(true);
    expect(test({ ...one, client: null, origin: 'interface' })).toBe(false);
  });
});
