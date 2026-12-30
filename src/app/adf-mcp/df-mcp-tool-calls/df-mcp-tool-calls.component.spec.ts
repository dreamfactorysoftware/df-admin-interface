import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { provideRouter } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { DfAllowTableService } from 'src/app/shared/access/df-allow-table.service';
import { ownToolCall } from '../own-tool-calls';
import { DfMcpToolCallsComponent } from './df-mcp-tool-calls.component';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { foundNothing } = require('../../../assets/i18n/en.json');

const made = (extra: object = {}) => ({
  service: 'lending',
  table: 'loans',
  verb: 'GET',
  status: 200,
  outcome: 'ok',
  rows: 10,
  query: 'fields=loan_id,amount; filter=state = ?; limit=10',
  ...extra,
});
const tool = (extra: object = {}) => ({
  id: 5,
  at: '2026-12-20 10:00:00',
  traceId: 't-5',
  tool: 'get_table_data',
  server: 'agent',
  appId: 9,
  caller: 'Loan agent',
  client: 'Claude',
  outcome: 'ok',
  error: null,
  durationMs: 40,
  calls: [made()],
  ...extra,
});

describe('DfMcpToolCallsComponent', () => {
  let fixture: ComponentFixture<DfMcpToolCallsComponent>;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [
        DfMcpToolCallsComponent,
        HttpClientTestingModule,
        MatSnackBarModule,
        TranslocoTestingModule.forRoot({
          langs: { en: { foundNothing } },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        provideRouter([]),
        { provide: DfAllowTableService, useValue: {} },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(DfMcpToolCallsComponent);
    fixture.componentRef.setInput('server', 'agent');
    fixture.detectChanges();
  });
  afterEach(() => http.verify());

  const ask = () =>
    http.expectOne(
      r =>
        r.url === '/api/v2/system/request_log' &&
        r.params.get('view') === 'tools' &&
        r.params.get('server') === 'agent'
    );
  const totals = (test: number) => ({ real: { all: 9 }, test: { all: test } });
  const answer = (
    resource: object[],
    nextBefore: number | null = null,
    tests = 0
  ) => {
    ask().flush({
      resource,
      meta: {
        nextBefore,
        since: '2026-12-01 08:00:00',
        totals: totals(tests),
      },
    });
    fixture.detectChanges();
  };
  const root = () => fixture.nativeElement as HTMLElement;
  const text = () => root().textContent?.replace(/\s+/g, ' ') ?? '';
  const press = (label: string) => {
    Array.from(root().querySelectorAll('button'))
      .find(b => b.textContent?.includes(label))
      ?.click();
    fixture.detectChanges();
  };

  it('names tool, client and key, and what was asked for below', () => {
    answer([tool()]);
    expect(text()).toContain('get_table_data');
    expect(text()).toContain('Claude, with Loan agent');
    expect(text()).toContain('GET lending/loans');
    expect(text()).toContain('loan_id, amount where state = ?, limit 10');
    expect(text()).toContain('Answered 200, 10 rows');
    expect(text().match(/values are not/g)).toHaveLength(1);
    expect(text()).toContain('recorded in full since Dec 1');
  });

  it('says why a call failed that led to no data call', () => {
    answer([tool({ outcome: 'failed', error: 'No such tool', calls: [] })]);
    expect(text()).toContain('Failed');
    expect(text()).toContain('No such tool');
    expect(text()).not.toContain('recorded no data call');
  });

  it('says of an answered one without a data call that nobody knows what it read', () => {
    const at = '2026-11-20 10:00:00';
    answer([
      tool({ calls: [] }),
      // The foot has the date for those from before.
      tool({ id: 4, traceId: 't-4', at, calls: [] }),
    ]);
    expect(text().match(/recorded no data call for it/g)).toHaveLength(1);
  });

  it('counts tool calls and the calls to APIs apart', () => {
    answer([tool(), tool({ id: 6, calls: [made(), made()] })]);
    // The server knows how many there are, the list has the calls behind.
    expect(root().querySelector('h2')?.textContent).toBe(
      '9 tool calls, 3 API calls'
    );
  });

  it('reads further to count what the first page does not have', () => {
    answer([tool()], 5);
    const more = ask();
    expect(more.request.params.get('limit')).toBe('200');
    more.flush({
      resource: [tool(), tool({ id: 6, calls: [made(), made()] })],
      meta: { nextBefore: 5, totals: totals(0) },
    });
    fixture.detectChanges();
    expect(root().querySelector('h2')?.textContent).toBe(
      '9 tool calls, 3+ API calls'
    );
  });

  it('opens a failed one to the text the model got, and says what it asked', () => {
    const error =
      "Permission Error: the session's role may not get_table_data. " +
      'DreamFactory said: Access Forbidden.';
    answer([
      tool({
        outcome: 'failed',
        error,
        asked: 'filter=member_id = ?; limit=5',
        calls: [],
      }),
    ]);
    expect(text()).toContain(
      'Asked for all fields where member_id = ?, limit 5'
    );
    expect(text()).not.toContain('Access Forbidden');
    press('Details');
    expect(text()).toContain(`The model got: ${error}`);
  });

  it('calls it refused when the role was the reason, in plain words', () => {
    const error =
      "Permission Error: the session's role may not get_table_data. DreamFactory said: {…:{…:401}}";
    answer([tool({ outcome: 'failed', error, calls: [] })]);
    const line = root().querySelector('li.tool')?.textContent;
    expect(line).toContain('Refused');
    expect(text()).toContain('The role may not do this.');
    expect(line).not.toContain('Failed');
    expect(text()).not.toContain('{');
  });

  it('shows only the refused ones, those the role turned down as well', () => {
    answer([tool()]);
    const which = (id: string) =>
      root().querySelector<HTMLButtonElement>(
        `[data-testid="mcp-tool-calls-${id}"]`
      );
    which('refused')?.click();
    fixture.detectChanges();
    const asked = ask();
    expect(asked.request.params.get('outcome')).toBe('refused,limited,failed');
    asked.flush({
      resource: [
        tool({ tool: 'aggregate_data', outcome: 'refused', calls: [] }),
        tool({
          id: 4,
          tool: 'delete_records',
          outcome: 'failed',
          error: 'Permission Error: no',
          calls: [],
        }),
        tool({ id: 3, tool: 'get_tables', outcome: 'failed', calls: [] }),
      ],
      meta: { nextBefore: null, totals: totals(0) },
    });
    fixture.detectChanges();
    expect(which('refused')?.getAttribute('aria-pressed')).toBe('true');
    expect(text()).toContain('aggregate_data');
    expect(text()).toContain('delete_records');
    expect(text()).not.toContain('get_tables');
    which('failed')?.click();
    answer([]);
    expect(text()).toContain('No tool call failed.');
    // The way back stays.
    expect(which('all')).not.toBeNull();
  });

  it('has a reason on every call that got no answer', () => {
    const lines = (error: string | null, outcome = 'failed') =>
      tool({ id: Math.random(), outcome, error, calls: [] });
    answer([
      lines(null),
      lines('', 'refused'),
      lines(null, 'limited'),
      lines('request_access failed: {"message":"Nobody may be asked"}'),
    ]);
    const said = Array.from(root().querySelectorAll('li.tool')).map(li =>
      li.querySelector('.error')?.textContent?.trim()
    );
    expect(said).toEqual([
      'The server did not record what went wrong.',
      'The server did not record why it was refused.',
      'More calls than its limit allows.',
      'Nobody may be asked',
    ]);
  });

  it('names the refused table first, and the arguments', () => {
    answer([
      tool({
        outcome: 'refused',
        arguments: ['table_name', 'related'],
        calls: [
          made({
            status: 403,
            outcome: 'refused',
            refusedService: 'lending',
            refusedTable: 'credit_bureau',
          }),
        ],
      }),
    ]);
    expect(text()).toContain('Not allowed for the role: lending/credit_bureau');
    expect(text()).toContain('Arguments: table_name, related');
  });

  it('keeps tests apart, with a number of their own', () => {
    const request = ask();
    expect(request.request.params.get('console')).toBe('false');
    expect(request.request.params.get('counts')).toBe('true');
    request.flush({ resource: [tool()], meta: { totals: totals(2) } });
    fixture.detectChanges();
    expect(text()).toContain('2 tests');

    press('2 tests');
    expect(ask().request.params.get('console')).toBe('true');
    expect(
      root()
        .querySelector('[data-testid="mcp-tool-calls-tests"]')
        ?.getAttribute('aria-expanded')
    ).toBe('true');
    expect(localStorage.getItem('callsTestsShown')).toBe('1');
  });

  it('says in one line that there were only tests', () => {
    fixture.componentRef.setInput('quietWhenNone', true);
    answer([], null, 8);
    expect(text()).toMatch(/No tool calls\. .*\. 8 tests/);
  });

  it('counts the tests itself where the server does not', () => {
    const rows = [tool({ traceId: ownToolCall() }), tool({ id: 4 })];
    ask().flush({ resource: rows, meta: {} });
    ask().flush({ resource: rows, meta: {} });
    fixture.detectChanges();
    expect(root().querySelectorAll('.tool')).toHaveLength(1);
    expect(text()).toContain('1 test');
  });

  it('marks a read that the tool made to calculate', () => {
    answer([tool({ calls: [made({ byTool: true, realFields: ['ssn'] })] })]);
    expect(text()).toContain('made by the tool');
    expect(text()).not.toContain('ssn');
  });

  it('says which values were masked', () => {
    answer([tool({ calls: [made({ maskedFields: ['ssn', 'email'] })] })]);
    expect(text()).toContain('2 columns covered');
  });

  it('says which covered column is why a data call gave no rows', () => {
    const noRows = { filter: ['ssn'], compared: [], link: [] };
    answer([tool({ calls: [made({ rows: 0, noRows }), made()] })]);
    const why = () =>
      Array.from(root().querySelectorAll('.made li')).map(
        li => li.querySelector('df-found-nothing')?.textContent?.trim() ?? ''
      );
    const said = [expect.stringContaining('The filter uses ssn'), ''];
    expect(why()).toEqual(said);
    press('Details');
    expect(text()).toContain('Close');
    expect(why()).toEqual(said);
    http.match(r => r.params.get('trace_id') === 't-5');
  });

  it('gives no reason where the server has none for no rows', () => {
    answer([tool({ calls: [made({ rows: 0, noRows: null })] })]);
    expect(root().querySelector('df-found-nothing')).toBeNull();
  });

  it('tells the sample rows of the Connect tab from a test', () => {
    fixture.componentRef.setInput('tests', true);
    fixture.detectChanges();
    const id = ownToolCall(true);
    expect(id.length).toBeLessThanOrEqual(36);
    answer([tool({ console: true, traceId: id })]);
    expect(text()).toContain('preview on the Connect tab');
  });

  it('leaves out the call to the server itself', () => {
    const itself = made({ service: 'agent', table: null, verb: 'POST' });
    answer([tool({ calls: [made(), itself] })]);
    expect(text()).not.toContain('POST agent');
  });

  it('reads once while the page around it finds out the rest', () => {
    answer([tool()]);
    fixture.componentRef.setInput('quietWhenNone', true);
    fixture.detectChanges();
    http.expectNone(r => r.url.endsWith('/request_log'));
    fixture.componentRef.setInput('version', 1);
    fixture.detectChanges();
    answer([tool()]);
  });

  it('has no reason to show when all data calls were answered', () => {
    answer([tool({ outcome: 'failed', error: 'Too large' })]);
    expect(text()).toContain('Too large');
    expect(text()).not.toContain('Reason');
  });

  it('opens an answered call like the list of all calls does', () => {
    answer([tool()]);
    press('Details');
    const [asked] = http.match(r => r.params.get('trace_id') === 't-5');
    expect(asked.request.params.get('outcome')).toBeNull();
    expect(text()).toContain('Close');
  });

  it('shows a few of many data calls until somebody asks', () => {
    answer([tool({ calls: Array.from({ length: 12 }, () => made()) })]);
    expect(root().querySelectorAll('.made li')).toHaveLength(5);
    press('7 more data calls');
    expect(root().querySelectorAll('.made li')).toHaveLength(12);
    expect(document.activeElement).toBe(root().querySelector('.made'));
  });

  it('leads to the reason of a refused call, by its request number', () => {
    answer([
      tool({
        outcome: 'refused',
        calls: [made({ status: 401, outcome: 'refused' })],
      }),
    ]);
    press('Reason');
    const [asked] = http.match(r => r.params.get('trace_id') === 't-5');
    expect(asked.request.params.get('view')).toBeNull();
    expect(asked.request.params.get('outcome')).toBe('refused,limited,failed');
    expect(text()).toContain('Close');
  });

  it('adds older ones below', () => {
    answer([tool()], 5);
    // What counts them all, beside the list.
    ask().flush({
      resource: [],
      meta: { nextBefore: null, totals: totals(0) },
    });
    press('Older');
    answer([tool({ id: 4, tool: 'get_tables' })]);
    expect(
      root().querySelectorAll('[data-testid="mcp-tool-call"]')
    ).toHaveLength(2);
    expect(
      root().querySelector('[data-testid="mcp-tool-calls-older"]')
    ).toBeNull();
  });

  it('says how far back it goes, not what is recorded of all calls', () => {
    answer([tool()]);
    expect(text()).toContain('recorded in full since Dec 1');
    expect(text()).not.toContain('recorded since');
  });

  it('gives the date with an empty list', () => {
    answer([]);
    expect(text()).toContain('Calls are recorded since Dec 1');
  });

  it('takes no room where nothing is recorded', () => {
    ask().flush({}, { status: 404, statusText: 'Not found' });
    fixture.detectChanges();
    expect(text()).toBe('');
  });
});
