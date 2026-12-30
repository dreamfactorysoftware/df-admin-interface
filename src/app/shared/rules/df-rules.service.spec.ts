import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { Component } from '@angular/core';
import {
  TestBed,
  discardPeriodicTasks,
  fakeAsync,
  tick,
} from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { BehaviorSubject, NEVER, of } from 'rxjs';
import { DfDataMaskingApiService } from 'src/app/adf-data-masking/data-masking-api.service';
import { DfRealValuesService } from '../access/df-real-values.service';
import { DfSystemConfigDataService } from '../services/df-system-config-data.service';
import { DfUserDataService } from '../services/df-user-data.service';
import type { RuleParts } from '../types/system';
import { UserSession } from '../types/user';
import { DfRulesService } from './df-rules.service';
import { DfPeopleService } from './people.service';
import { RULE_FIXTURES } from './rules.fixture';

const { sheet, data, week, tries } = RULE_FIXTURES.small;

@Component({ standalone: true, template: '' })
class PageComponent {}

describe('DfRulesService', () => {
  let http: HttpTestingController;
  let rules: DfRulesService;

  function start(parts: Partial<RuleParts>, features: string[] = []) {
    const environment = { platform: { rules: parts } };
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, RouterTestingModule],
      providers: [
        {
          provide: DfSystemConfigDataService,
          useValue: {
            environment,
            environment$: new BehaviorSubject(environment),
          },
        },
        {
          provide: DfDataMaskingApiService,
          useValue: { overview: () => of({ features }) },
        },
        {
          provide: DfRealValuesService,
          useValue: { read: () => of(null), changes$: NEVER },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    TestBed.inject(DfUserDataService).userData = {
      id: 1,
      name: 'Admin',
      isSysAdmin: true,
      isRootAdmin: true,
      sessionToken: 'token',
    } as UserSession;
    rules = TestBed.inject(DfRulesService);
    // Signals tell what listens to them while a page is drawn.
    TestBed.createComponent(PageComponent).detectChanges();
    tick();
    tick(300);
  }
  const asked = (path: string) =>
    http.match(({ url }) => url.endsWith(`/system/${path}`));
  const answer = (path: string, body: object) =>
    asked(path).forEach(r => r.flush(body));
  const refuse = (path: string, status: number) =>
    asked(path).forEach(r => r.flush({}, { status, statusText: 'x' }));

  it('reads one sheet where the server makes one', fakeAsync(() => {
    start({ sheet: true, tries: true }, ['data_sheet']);
    expect(rules.state()).toBe('loading');
    answer('rule_sheet', sheet);
    expect(rules.book()).not.toBeNull();
    answer('data_sheet', data as object);
    answer('request_log', week as object);
    answer('rule_try', tries as object);
    answer('limit', { resource: [] });
    expect(asked('role')).toHaveLength(0);
    expect(rules.state()).toBe('ready');
    const api = rules.book()?.api('orders');
    expect(api && rules.tables(api).names).toContain('customer');
    const caller = rules
      .callers()
      .find(({ callers }) => callers[0]?.name === 'Order dashboard');
    expect(api && rules.rule(caller?.id ?? '', api, 'customer')?.verbs).toEqual(
      ['read']
    );
    discardPeriodicTasks();
  }));

  it('knows every limit of a role, the shortest period first', fakeAsync(() => {
    start({ sheet: true });
    answer('rule_sheet', sheet);
    const limit = (rate: number, period: string, more = {}) => ({
      type: 'instance.role',
      roleId: 4,
      rate,
      period,
      verb: null,
      isActive: true,
      ...more,
    });
    answer('limit', {
      resource: [
        limit(500, 'day'),
        limit(30, 'minute'),
        limit(5, 'day', { verb: 'POST' }),
        limit(1, 'hour', { isActive: false }),
        limit(2, 'hour', { type: 'instance.user', roleId: null }),
      ],
    });
    expect(rules.book()?.facts.limits?.get(4)).toEqual({
      rate: 30,
      period: 'minute',
      more: [
        { rate: 500, period: 'day' },
        { rate: 5, period: 'day', verb: 'POST' },
      ],
    });
    discardPeriodicTasks();
  }));

  it('counts the calls again for a page that is opened, and nothing else', fakeAsync(() => {
    start({ sheet: true }, ['data_sheet']);
    // The first read has them already.
    rules.countAgain();
    expect(asked('request_log').map(r => r.flush(week as object))).toHaveLength(
      1
    );
    answer('rule_sheet', sheet);
    answer('data_sheet', data as object);
    answer('limit', { resource: [] });
    const numbers = () => rules.book()?.facts.calls;
    const before = numbers();
    rules.countAgain();
    expect(asked('rule_sheet')).toHaveLength(0);
    answer('request_log', { ...(week as object), resource: [] });
    expect(numbers()).not.toEqual(before);
    // What was read stands while the new number is on its way or fails.
    rules.countAgain();
    const now = numbers();
    refuse('request_log', 500);
    asked('request_log').forEach(r =>
      r.flush({}, { status: 500, statusText: 'x' })
    );
    expect(numbers()).toBe(now);
    discardPeriodicTasks();
  }));

  it('has the database asked where the server has no list of tables', fakeAsync(() => {
    start({ sheet: true });
    const unread = (charged: boolean) => ({
      ...sheet,
      tables: [],
      apis: sheet.apis.map(api => ({
        ...api,
        tables: null,
        tablesKnown: false,
        charged,
      })),
    });
    for (const charged of [false, true]) {
      answer('rule_sheet', unread(charged));
      rules.readAgain();
      tick(300);
      answer('rule_sheet', unread(charged));
      const api = rules.book()?.api('orders');
      if (!api) throw new Error('no such API');
      rules.readTables(api);
      const params = () =>
        asked('rule_sheet').map(r => {
          const refresh = r.request.params.get('refresh');
          r.flush(refresh ? sheet : unread(charged));
          return refresh;
        });
      expect(params()).toEqual([null]);
      // Reading it can cost money: nobody does that by the way.
      expect(params()).toEqual(charged ? [] : ['1']);
      expect(rules.tables(api).state).toBe(charged ? 'unread' : 'ready');
    }
    discardPeriodicTasks();
  }));

  it('asks for nothing of the kind on a server that does not name it', fakeAsync(() => {
    start({});
    for (const path of ['rule_sheet', 'data_sheet', 'rule_try']) {
      expect(asked(path)).toHaveLength(0);
    }
    expect(asked('role').length).toBeGreaterThan(0);
    discardPeriodicTasks();
  }));

  it('goes on with the lists when the sheet is refused', fakeAsync(() => {
    start({ sheet: true });
    refuse('rule_sheet', 403);
    tick(300);
    expect(asked('role').length).toBeGreaterThan(0);
    discardPeriodicTasks();
  }));

  it('says so when nothing can be read, and tries again', fakeAsync(() => {
    start({ sheet: true });
    refuse('rule_sheet', 500);
    expect(rules.state()).toBe('failed');
    expect(rules.book()).toBeNull();
    rules.readAgain();
    tick(300);
    answer('rule_sheet', sheet);
    expect(rules.state()).not.toBe('failed');
    expect(rules.book()).not.toBeNull();
    discardPeriodicTasks();
  }));

  it('forgets everything with the session', fakeAsync(() => {
    start({ sheet: true });
    answer('rule_sheet', sheet);
    TestBed.inject(DfUserDataService).userData = null;
    tick(300);
    expect(rules.book()).toBeNull();
    discardPeriodicTasks();
  }));

  it('knows contacts only where the server keeps them', fakeAsync(() => {
    start({});
    const people = TestBed.inject(DfPeopleService);
    expect(people.available()).toBe(false);
    let all: unknown;
    people.all().subscribe(found => (all = found));
    expect(all).toEqual([]);
    expect(asked('contact')).toHaveLength(0);
    discardPeriodicTasks();
  }));
});
