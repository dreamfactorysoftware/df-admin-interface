import {
  provideRealValues,
  realValues,
  valuesCaller,
} from '../access/real-values.fixture';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import type { Caller } from '../access/access.types';
import { DfAllowTableService } from '../access/df-allow-table.service';
import { DfCallersService } from '../access/df-callers.service';
import { caseInterceptor } from '../interceptors/case.interceptor';
import { DfSnackbarService } from '../services/df-snackbar.service';
import { DfUserDataService } from '../services/df-user-data.service';
import { countedParams } from './activity-params';
import { aCall, aCaller } from './calls-testing';
import { DfCallsComponent, activityParams, given } from './df-calls.component';

const JSON_TYPE = { headers: { 'Content-Type': 'application/json' } };
const row = (id: number, extra: object = {}) => ({
  id,
  at: '2026-12-25 19:59:34',
  trace_id: `t${id}`,
  app_id: 4,
  caller: 'Claims dashboard',
  user_id: null,
  user: null,
  agent_id: null,
  agent: null,
  role_id: 7,
  role: 'Claims analyst',
  service: 'claims',
  resource: '_table/ssn_vault',
  table: 'ssn_vault',
  verb: 'GET',
  status: 401,
  outcome: 'refused',
  reason: 'not_allowed',
  error: null,
  rows: null,
  duration_ms: 12,
  query: 'fields=ssn',
  client_ip: '10.0.0.4',
  console: false,
  tool: null,
  ...extra,
});

describe('DfCallsComponent', () => {
  let http: HttpTestingController;
  let keys: Caller[];
  const allow = jest.fn();
  const choice = jest.fn();
  const undo = jest.fn();

  function create(inputs: Partial<DfCallsComponent> = {}) {
    keys = [aCaller(), aCaller({ keyId: 5, name: 'Batch' })];
    choice.mockReset().mockReturnValue(of(null));
    undo.mockReset().mockReturnValue(of(null));
    allow.mockReset().mockReturnValue(of(undo));
    TestBed.configureTestingModule({
      imports: [
        DfCallsComponent,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([caseInterceptor])),
        provideHttpClientTesting(),
        provideRealValues(realValues([valuesCaller('key', 4)])),
        { provide: DfCallersService, useValue: { all: () => of(keys) } },
        { provide: DfAllowTableService, useValue: { allow, choice } },
        { provide: DfSnackbarService, useValue: { openSnackBar: jest.fn() } },
        {
          provide: DfUserDataService,
          useValue: { userData$: of(null), userData: { name: 'Dora Hale' } },
        },
      ],
    });
    const fixture = TestBed.createComponent(DfCallsComponent);
    Object.assign(fixture.componentInstance, inputs);
    const available: boolean[] = [];
    fixture.componentInstance.available.subscribe(v => available.push(v));
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    const find = (id: string) =>
      Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>(
          `[data-testid="${id}"]`
        )
      );
    return { fixture, find, available, component: fixture.componentInstance };
  }

  const answer = (part: string, body: object) =>
    http
      .match(r => r.urlWithParams.includes(part) || r.url.includes(part))
      .forEach(r => r.flush(body, JSON_TYPE));
  const calls = (rows: object[], meta: object = {}) =>
    http
      .match(r => r.url.endsWith('request_log') && !r.params.has('view'))
      .filter(r => !r.cancelled)
      .forEach(r =>
        r.flush(
          {
            resource: rows,
            meta: { next_before: null, since: '2026-12-20 08:00:00', ...meta },
          },
          JSON_TYPE
        )
      );

  /** Everything around the calls: choices, tables, scan. */
  function surroundings(tables: string[]) {
    for (let i = 0; i < 4; i++) {
      answer('system/custom', { resource: [] });
      http
        .match(r => r.params.get('view') === 'summary')
        .forEach(r => r.flush({ resource: [], meta: {} }, JSON_TYPE));
      answer('claims/_table', { resource: tables });
      answer('data_masking/column', {
        resource: [
          {
            service: 'claims',
            table: 'ssn_vault',
            column: 'ssn',
            verdict: 'masked',
            tier: 'restricted',
          },
        ],
      });
      answer('data_masking/access', { roles: [] });
      answer('system/data_masking', { mode: 'preview' });
    }
  }

  it('draws nothing where the server keeps no such log', fakeAsync(() => {
    const { fixture, available } = create();
    http
      .expectOne(r => r.url.endsWith('request_log'))
      .flush('', { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();
    tick();
    expect(available).toEqual([false]);
    expect(fixture.nativeElement.textContent.trim()).toBe('');
  }));

  it('joins equal calls and shows them one by one when asked', () => {
    const { fixture, find } = create({ named: ['key'] });
    calls([row(3), row(2), row(1, { console: true })]);
    surroundings(['ssn_vault']);
    fixture.detectChanges();
    const lines = find('call').map(l => l.textContent);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('2 refused');
    expect(lines[0]).not.toContain('Claims dashboard');
    expect(lines[1]).toContain('test');
    find('calls-single')[0].click();
    fixture.detectChanges();
    expect(find('call')).toHaveLength(3);
  });

  it('quotes the log of a failed call and leads to its lines', () => {
    const { fixture, find, component } = create({ single: true });
    const failed = {
      status: 500,
      outcome: 'failed',
      reason: null,
      error: 'No connection.',
    };
    calls([row(3, failed), row(2, failed), row(1)]);
    surroundings(['ssn_vault']);
    fixture.detectChanges();
    const open = (i: number, message: string) => {
      component.toggle(component.lines[i]);
      fixture.detectChanges();
      const asked = http.match(r => r.params.get('view') === 'log');
      asked.forEach(r =>
        r.flush(
          {
            resource: [{ at: '2026-12-25 19:59:34', level: 'error', message }],
            meta: {
              state: 'found',
              first_error: 0,
              more: false,
              file: 'dreamfactory.log',
            },
          },
          JSON_TYPE
        )
      );
      fixture.detectChanges();
      return asked.map(r => r.request.params.get('id'));
    };
    expect(open(0, 'Connection refused')).toEqual(['3']);
    expect(find('call-log-line')[0].textContent).toContain(
      'Connection refused'
    );
    expect(find('call-log-open')[0].getAttribute('href')).toBe(
      '/admin-settings/logs/view/dreamfactory.log?call=3'
    );
    // The same sentence is not said twice.
    expect(open(1, 'No connection')).toEqual(['2']);
    expect(find('call-log-line')).toHaveLength(0);
    expect(find('call-log-open')).toHaveLength(1);
    component.toggle(component.lines[1]);
    fixture.detectChanges();
    open(1, 'GET crm failed with 500: No connection.');
    expect(find('call-log-line')).toHaveLength(0);
    // A refusal has its reason and no lines.
    expect(open(2, '')).toEqual([]);
  });

  it('says of a number that is not in the list what is known', () => {
    const { fixture, find } = create({ filter: { traceId: 'abc' } });
    calls([]);
    surroundings([]);
    fixture.detectChanges();
    http
      .expectOne(r => r.params.get('view') === 'log')
      .flush({ resource: [], meta: { state: 'not_recorded' } }, JSON_TYPE);
    fixture.detectChanges();
    expect(find('call-log-none')[0].textContent).toContain('not_recorded');
  });

  it('says which covered column kept a result empty', () => {
    const { fixture, find, component } = create();
    calls([
      row(3, {
        status: 200,
        outcome: 'ok',
        reason: null,
        rows: 0,
        query: 'filter=score > ?',
        no_rows: { filter: ['score'], compared: [], link: [] },
      }),
      row(2, {
        status: 200,
        outcome: 'ok',
        reason: null,
        rows: 0,
        no_rows: null,
      }),
    ]);
    surroundings(['ssn_vault']);
    fixture.detectChanges();
    const [covered, plain] = component.lines;
    expect(covered.note).toContain('foundNothing.note');
    expect(plain.note).not.toContain('foundNothing.note');

    component.toggle(covered);
    surroundings(['ssn_vault']);
    fixture.detectChanges();
    expect(find('found-nothing-filter')).toHaveLength(1);
    expect(find('call-columns')[0].getAttribute('href')).toContain(
      'caller=key:4&api=claims&columns=ssn_vault'
    );
    component.toggle(component.lines[1]);
    surroundings(['ssn_vault']);
    fixture.detectChanges();
    expect(find('found-nothing-filter')).toHaveLength(0);
    expect(find('call-columns')).toHaveLength(0);
  });

  it('begins with the person in a list of one key, not with an address', () => {
    const { fixture, find, component } = create({ filter: { appId: 4 } });
    const signedIn = { user_id: 9, user: 'Noor Aziz' };
    calls([row(3, signedIn), row(2)]);
    surroundings(['ssn_vault']);
    expect(component.lines.map(({ who }) => who)).toEqual([
      'Noor Aziz',
      '10.0.0.4',
    ]);
    component.toggle(component.lines[0]);
    surroundings(['ssn_vault']);
    fixture.detectChanges();
    expect(find('call-person')).toHaveLength(1);
  });

  it('names the person beside the key in a list of all calls', () => {
    const { component } = create();
    calls([row(3, { user_id: 9, user: 'Noor Aziz' }), row(2)]);
    surroundings(['ssn_vault']);
    const [first, second] = component.lines;
    expect([first.who, second.who]).toEqual([
      'Claims dashboard',
      'Claims dashboard',
    ]);
    expect(first.note).toContain('callPerson.note');
    expect(second.note).not.toContain('callPerson.note');
  });

  it('keeps slow calls in the order of their length', () => {
    const { fixture, find, component } = create({
      filter: { slow: true },
      named: ['key'],
    });
    calls([
      row(1, { duration_ms: 9120, outcome: 'ok', status: 200 }),
      row(3, { duration_ms: 5000, outcome: 'ok', status: 200 }),
    ]);
    surroundings([]);
    fixture.detectChanges();
    const lines = find('call').map(l => l.textContent);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('9.1 s');
    expect(lines[1]).toContain('5 s');
    expect(component.canGroup).toBe(false);
  });

  it('does not take a deleted key for the one that has its number', () => {
    const { fixture, component } = create({ single: true });
    calls([row(2, { key_deleted: true }), row(1)]);
    surroundings(['ssn_vault']);
    fixture.detectChanges();
    const linkOf = (i: number) => {
      component.toggle(component.lines[i]);
      surroundings(['ssn_vault']);
      fixture.detectChanges();
      return component.opened?.keyLink;
    };
    expect(linkOf(0)).toBeNull();
    expect(http.match(r => r.params.get('view') === 'addresses')).toHaveLength(
      0
    );
    expect(linkOf(1)).toEqual(['/api-connections/api-keys', 4]);
  });

  it('asks nothing about the address of the first call of a key', () => {
    const asked = (max: number) => {
      const { fixture, component } = create({ single: true, max });
      calls([row(1)]);
      surroundings(['ssn_vault']);
      fixture.detectChanges();
      if (!component.opened) component.toggle(component.lines[0]);
      return http.match(r => r.params.get('view') === 'addresses').length;
    };
    expect(asked(1)).toBe(0);
    TestBed.resetTestingModule();
    expect(asked(2)).toBeGreaterThan(0);
  });

  it('names a stopped key as the reason only where it was one', () => {
    const { fixture, find } = create({ single: true });
    keys[0].active = false;
    calls([row(2, { status: 403, reason: 'key_off' }), row(1)]);
    surroundings(['ssn_vault']);
    fixture.detectChanges();
    const [after, before] = find('call').map(l => l.textContent);
    expect(after).toContain('key is stopped');
    expect(before).toContain('stopped since');
  });

  it('offers the tests where there is no call, and remembers the choice', () => {
    localStorage.clear();
    const filter = { service: 'claims', console: false };
    const { fixture, find } = create({ filter, max: 8 });
    // The list, then what there is instead: calls of before and tests.
    const some = () => {
      http
        .match(r => r.url.endsWith('request_log') && !r.params.has('view'))
        .forEach(r =>
          r.flush(
            {
              resource:
                r.request.params.get('console') === 'true'
                  ? [row(5, { console: true }), row(4, { console: true })]
                  : [],
              meta: { next_before: null, since: '2026-12-20 08:00:00' },
            },
            JSON_TYPE
          )
        );
      fixture.detectChanges();
    };
    some();
    some();
    const [show] = find('nearest-tests');
    expect(show.textContent?.trim()).toBe('2 tests, show');
    expect(find('call')).toHaveLength(0);
    show.click();
    fixture.detectChanges();
    some();
    expect(show.textContent?.trim()).toBe('2 tests, hide');
    expect(find('call')).toHaveLength(1);
    // The line above says that they are.
    expect(find('call')[0].textContent).not.toMatch(/\btest\b/);
    TestBed.resetTestingModule();
    expect(create({ filter, max: 8 }).component.testsShown).toBe(true);
    localStorage.clear();
  });

  it('says once from where on the list is complete', () => {
    const { fixture, find, component } = create({ single: true });
    calls([row(3), row(2, { at: '2026-12-19 08:00:00' })]);
    fixture.detectChanges();
    expect(find('calls-before')).toHaveLength(1);
    expect(find('call')[1].textContent).toMatch(
      /Before .* only some calls were recorded/
    );
    expect(component.note).toBe(
      'Of calls without a known key, one a minute per address is noted.'
    );
  });

  it('names a test of a tool as one, without an agent to stop', () => {
    const { fixture, component } = create({ single: true });
    calls([
      row(5, {
        console: true,
        agent: 'data_agent',
        tool: { name: 'get_tables', server: 'data_agent', client: 'admin' },
      }),
    ]);
    fixture.detectChanges();
    const [line] = component.lines;
    component.toggle(line);
    expect(component.opened?.agent).toMatch(/^Tried on these pages/);
    expect(component.opened?.agent).toContain('with get_tables of data_agent.');
    expect(component.agentIn(line)).toBeNull();
  });

  it('names the agent on the line, also of a refused call', () => {
    const { fixture, component } = create();
    const tool = { name: 'get_data', server: 'data_agent', client: null };
    calls([row(5, { byAgent: 'Data agent', tool }), row(4)]);
    fixture.detectChanges();
    expect(component.lines.map(({ note }) => note.split(', ')[0])).toEqual([
      'by Data agent',
      '',
    ]);
    component.toggle(component.lines[0]);
    expect(component.opened?.agent).toMatch(
      /^By the AI agent Data agent, with get_data of data_agent/
    );
  });

  it('names the agent beside what else is to be said of the call', () => {
    const { fixture, component } = create();
    const tool = { name: 'get_data', server: 'data_agent', client: null };
    const used = { appId: 4, service: 'claims', table: 'ssn_vault', ok: 1 };
    const facts = { now: 'refused', kept: false, used: [used], exists: true };
    (component as unknown as { factsOf: () => object }).factsOf = () => ({
      ...facts,
      today: new Date(),
    });
    calls([row(5, { byAgent: 'Data agent', tool })]);
    fixture.detectChanges();
    expect(component.lines[0].note).toBe(
      'by Data agent, got answers there too'
    );
  });

  it('says what the status means where others send another', () => {
    const { fixture, find } = create();
    calls([row(2)]);
    fixture.detectChanges();
    find('call')[0].querySelector('button')?.click();
    fixture.detectChanges();
    expect(find('call-reason')[0].textContent).toContain(
      'DreamFactory sends 401 here, other APIs 403.'
    );
  });

  it('opens the calls behind a number of the server', () => {
    const params = countedParams({
      personal: 'any',
      column: 'ssn',
      appId: 0,
      admins: false,
      outcome: 'ok',
      console: false,
      since: '2026-11-26 16:04:10',
      until: '2026-12-26 16:04:10',
    });
    expect(params).toMatchObject({
      personal: 'any',
      column: 'ssn',
      key: 0,
      admins: 0,
      outcome: 'ok',
      tests: 0,
      since: '2026-11-26T16:04:10.000Z',
      until: '2026-12-26T16:04:10.000Z',
    });
  });

  it('says what allowing would mean, then waits for the next call', fakeAsync(() => {
    const { fixture, find, component } = create();
    const changed = jest.fn();
    component.changed.subscribe(changed);
    calls([row(2)]);
    surroundings(['ssn_vault']);
    fixture.detectChanges();
    find('call')[0].querySelector('button')?.click();
    surroundings(['ssn_vault']);
    fixture.detectChanges();
    const text = find('call')[0].textContent;
    expect(text).toContain('did not cover reading ssn_vault');
    expect(text).toContain('ssn would go out as stored.');
    expect(text).toContain('Batch would get it too: same role.');

    find('call-allow')[0].click();
    expect(allow).toHaveBeenCalledWith(
      7,
      'claims',
      'ssn_vault',
      'GET',
      undefined
    );
    expect(changed).toHaveBeenCalled();
    tick(0);
    // Refused before the change arrived: that is not the answer to it.
    calls([row(3), row(2)]);
    fixture.detectChanges();
    expect(find('call-waiting')[0].textContent).toContain(
      'Waiting for Claims dashboard'
    );
    tick(3000);
    calls([row(4, { outcome: 'ok', status: 200, rows: 5 }), row(3), row(2)]);
    fixture.detectChanges();
    expect(find('call-waiting')[0].textContent).toContain(
      'Answered 200, 5 rows'
    );

    find('call-undo')[0].click();
    surroundings(['ssn_vault']);
    fixture.detectChanges();
    expect(undo).toHaveBeenCalledTimes(1);
    expect(find('call-waiting')).toHaveLength(0);
    // No new yes in the place of the Undo.
    expect(find('call-allow')).toHaveLength(0);
    expect(find('call')[0].textContent).toContain(
      'Undone. Claims dashboard is refused here again.'
    );
    find('call')[0].querySelector('button')?.click();
    find('call')[0].querySelector('button')?.click();
    surroundings(['ssn_vault']);
    fixture.detectChanges();
    expect(find('call-allow')).toHaveLength(1);
    fixture.destroy();
  }));

  it('leads to the role before anything may write to personal data', () => {
    const { fixture, find } = create();
    calls([row(2, { verb: 'DELETE' })]);
    surroundings(['ssn_vault']);
    fixture.detectChanges();
    find('call')[0].querySelector('button')?.click();
    surroundings(['ssn_vault']);
    fixture.detectChanges();
    expect(find('call')[0].textContent).toContain(
      'If you allow this, Claims dashboard can delete every row of ssn_vault.'
    );
    expect(find('call-allow')).toHaveLength(0);
    expect(find('call-keep')).toHaveLength(1);
    expect(find('call-change-role')).toHaveLength(1);
    fixture.destroy();
  });

  it('can read older calls again after a filter came in between', () => {
    const { fixture, component, find } = create({ filter: { limit: 1 } });
    calls([row(5)], { next_before: 5 });
    fixture.detectChanges();
    component.readOlder();
    expect(component.reading).toBe(true);
    fixture.componentRef.setInput('filter', { service: 'claims', limit: 1 });
    fixture.detectChanges();
    calls([row(4)], { next_before: 4 });
    fixture.detectChanges();
    expect(component.reading).toBe(false);
    find('calls-older')[0].click();
    calls([row(3)]);
    expect(component.lines[0].group.calls).toHaveLength(2);
  });

  it('keeps the list when a read in the background fails', () => {
    const { fixture, find } = create();
    calls([row(5)]);
    fixture.componentRef.setInput('version', 1);
    http
      .match(r => r.url.endsWith('request_log') && !r.params.has('view'))
      .forEach(r => r.flush('', { status: 500, statusText: 'Error' }));
    fixture.detectChanges();
    expect(find('call')).toHaveLength(1);
  });

  it('offers nothing for a table that does not exist', () => {
    const { fixture, find } = create();
    calls([row(2, { table: 'claimz', resource: '_table/claimz' })]);
    surroundings(['claims']);
    fixture.detectChanges();
    find('call')[0].querySelector('button')?.click();
    surroundings(['claims']);
    fixture.detectChanges();
    expect(find('call')[0].textContent).toContain(
      'claims has no table claimz.'
    );
    expect(find('call-allow')).toHaveLength(0);
  });

  it('saves the choice to keep refusing for everybody', () => {
    const { fixture, find } = create();
    calls([row(2)]);
    surroundings(['ssn_vault']);
    fixture.detectChanges();
    find('call')[0].querySelector('button')?.click();
    surroundings(['ssn_vault']);
    fixture.detectChanges();
    find('call-keep')[0].click();
    answer('system/custom', { resource: [] });
    const saved = http.expectOne(
      r => r.method === 'POST' && r.url.endsWith('system/custom')
    );
    expect(saved.request.body.resource[0].value.kept[0]).toMatchObject({
      app: 4,
      service: 'claims',
      table: 'ssn_vault',
      verb: 'GET',
      by: 'Dora Hale',
    });
    saved.flush({ resource: [{ name: 'ui_kept_refused' }] }, JSON_TYPE);
    fixture.detectChanges();
    expect(find('call')[0].textContent).toContain('kept refused');
  });

  it('reads on for a test of its own, and goes on where it stopped', () => {
    const only = (call: { table: string | null }) => call.table === 'members';
    const { fixture, find } = create({ only });
    const log = () =>
      http.expectOne(
        r => r.url.endsWith('request_log') && !r.params.has('view')
      );
    log().flush(
      {
        resource: [row(9), row(8, { table: 'members' })],
        meta: { next_before: 8 },
      },
      JSON_TYPE
    );
    const second = log();
    expect(second.request.params.get('before')).toBe('8');
    second.flush(
      { resource: [row(7)], meta: { next_before: null } },
      JSON_TYPE
    );
    fixture.detectChanges();
    expect(find('call')).toHaveLength(1);
    expect(find('calls-older')).toHaveLength(0);
  });

  it('never says "none" without a date', () => {
    const { fixture, find } = create();
    calls([]);
    fixture.detectChanges();
    expect(find('calls-none')[0].textContent).toContain(
      'No calls. Calls are recorded since Dec 20'
    );
  });

  it('does not say that there were none where some are not shown', () => {
    const { fixture, find, component } = create({ only: () => false, max: 8 });
    calls([row(9)]);
    fixture.detectChanges();
    expect(find('calls-none')[0].textContent).toContain('No matching calls');
    // It gives up after so many pages.
    component.load();
    for (let i = 0; i < 5; i++) calls([row(9 - i)], { next_before: 8 - i });
    fixture.detectChanges();
    expect(find('calls-none')[0].textContent).toContain('read so far');
    expect(find('calls-all')).toHaveLength(1);
  });

  it('leads to the same calls in Activity', () => {
    const since = new Date(Date.now() - 20 * 86_400_000);
    expect(
      activityParams({ appId: 4, outcome: ['refused'], since })
    ).toMatchObject({ key: 4, outcome: 'refused', since: since.toISOString() });
    // Read a moment ago, and still the last seven days.
    const week = new Date(Date.now() - 7 * 86_400_000 - 60_000);
    expect(activityParams({ since: week })['days']).toBeNull();
    expect(activityParams({ console: true })['tests']).toBe(1);
    const pages = activityParams({ console: true, lookup: true });
    expect([pages['tests'], pages['pages']]).toEqual([undefined, 1]);
  });

  it('passes on how personal data goes out', () => {
    const { fixture, find } = create();
    const offered = {
      keyId: 4,
      canGrant: true,
      columns: ['ssn'],
      needsScan: false,
      alsoMasked: [],
      masked: false,
      others: [],
      start: 'masked',
    };
    choice.mockReturnValue(of(offered));
    calls([row(2)]);
    surroundings(['ssn_vault']);
    fixture.detectChanges();
    find('call')[0].querySelector('button')?.click();
    surroundings(['ssn_vault']);
    fixture.detectChanges();
    expect(find('values-masked')[0].getAttribute('aria-pressed')).toBe('true');
    expect(find('call')[0].textContent).not.toContain('would go out as stored');
    find('values-real')[0].click();
    fixture.detectChanges();
    find('call-allow')[0].click();
    expect(allow).toHaveBeenCalledWith(7, 'claims', 'ssn_vault', 'GET', {
      values: 'real',
      picks: new Map(),
      choice: offered,
    });
    fixture.destroy();
  });

  it('says how personal fields went out, and where that is not known', () => {
    const answered = (
      maskedFields: string[] | null,
      realFields: string[] | null
    ) => aCall({ outcome: 'ok', status: 200, maskedFields, realFields });
    expect(given([answered(['ssn'], ['email'])])).toBe(
      'Real values given: email. Covered: ssn.'
    );
    expect(given([answered([], [])])).toBe('');
    expect(given([answered(null, null)])).toBeNull();
    expect(
      given([
        answered([], ['ssn']),
        answered(['ssn'], []),
        answered(null, null),
      ])
    ).toBe(
      'Real values given in 1 of 3: ssn. Covered in 1 of 3: ssn. Personal data not recorded for 1 of 3.'
    );
  });

  it('begins with the agent, and with the address of a single key', () => {
    const one = (filter: object, line: object) => {
      TestBed.resetTestingModule();
      const { fixture, component } = create({ filter, single: true });
      calls([line]);
      fixture.detectChanges();
      return component.lines[0];
    };
    expect(one({ appId: 4 }, row(1)).who).toBe('10.0.0.4');
    expect(one({ appId: 4 }, row(1, { client_ip: null })).who).toBe(
      'No address'
    );
  });
});
