import { TestBed } from '@angular/core/testing';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import {
  DfComplianceApiService,
  SECURITY_BASELINE_URL,
  readsOf,
} from './compliance-api.service';
import { ERROR_HANDLING } from 'src/app/shared/utilities/http-contexts';

describe('DfComplianceApiService', () => {
  let api: DfComplianceApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    api = TestBed.inject(DfComplianceApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('lists baselines from the system resource and unwraps resource', done => {
    expect(SECURITY_BASELINE_URL).toBe('/api/v2/system/security_baseline');
    api.list().subscribe(list => {
      expect(list.map(b => b.id)).toEqual(['hipaa']);
      done();
    });
    const req = http.expectOne(SECURITY_BASELINE_URL);
    expect(req.request.method).toBe('GET');
    req.flush({ resource: [{ id: 'hipaa' }] });
  });

  it('reads one baseline by (encoded) id', () => {
    api.get('pci_dss').subscribe();
    http.expectOne(`${SECURITY_BASELINE_URL}/pci_dss`).flush({});
    api.get('a b').subscribe();
    http.expectOne(`${SECURITY_BASELINE_URL}/a%20b`).flush({});
  });

  it('applies with an empty body; toast-off', () => {
    api.apply('hipaa').subscribe();
    const req = http.expectOne(`${SECURITY_BASELINE_URL}/hipaa/apply`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({});
    expect(req.request.context.get(ERROR_HANDLING)).toBe('toast-off');
    req.flush({});
  });

  it('stops tracking with DELETE', () => {
    api.stopTracking('gdpr').subscribe();
    const req = http.expectOne(`${SECURITY_BASELINE_URL}/gdpr`);
    expect(req.request.method).toBe('DELETE');
    expect(req.request.context.get(ERROR_HANDLING)).toBe('toast-off');
    req.flush({});
  });

  it.each([
    ['json', 'application/json', '{"baseline":{"id":"soc2"}}'],
    ['csv', 'text/csv', 'control,status\nmasking.mode,pass\n'],
  ] as const)(
    'downloads the %s report verbatim as text',
    (format, accept, body) => {
      let got: string | undefined;
      api.report('soc2', format).subscribe(text => (got = text));
      const req = http.expectOne(
        r => r.url === `${SECURITY_BASELINE_URL}/soc2/report`
      );
      expect(req.request.params.get('format')).toBe(format);
      expect(req.request.responseType).toBe('text');
      expect(req.request.headers.get('Accept')).toBe(accept);
      expect(req.request.context.get(ERROR_HANDLING)).toBe('toast-off');
      req.flush(body);
      // Never camelCased or parsed: what the server sent is what is saved.
      expect(got).toBe(body);
    }
  );

  it('reads since when single calls are written down, or null', () => {
    const got: unknown[] = [];
    const log = () =>
      http.expectOne(r => r.url === '/api/v2/system/request_log');
    api.requestLog().subscribe(v => got.push(v));
    log().flush({
      resource: [],
      meta: { since: '2026-12-25 20:00:00', retentionDays: 90 },
    });
    // Refused calls came later: only then it has every call.
    api.requestLog().subscribe(v => got.push(v));
    log().flush({
      resource: [],
      meta: {
        since: '2026-12-24 20:00:00',
        refusedSince: '2026-12-25 20:00:00',
        retentionDays: 90,
      },
    });
    api.requestLog().subscribe(v => got.push(v));
    log().flush(null, { status: 404, statusText: 'Not Found' });
    const since = new Date('2026-12-25T20:00:00Z');
    const read = { since, days: 90, real: null };
    expect(got).toEqual([
      { ...read, recorded: { since, refusedSince: null } },
      {
        ...read,
        recorded: {
          since: new Date('2026-12-24T20:00:00Z'),
          refusedSince: since,
        },
      },
      null,
    ]);
  });

  it('counts answers with real values where they are noted', () => {
    const got: unknown[] = [];
    const log = () =>
      http.expectOne(r => r.url === '/api/v2/system/request_log');
    const meta = { since: '2026-12-25 20:00:00', retentionDays: 90 };
    api.requestLog(true).subscribe(v => got.push(v));
    log().flush({ resource: [{ id: 9, realFields: null }], meta });
    const count = log();
    expect(count.request.params.get('personal')).toBe('real');
    // Admins read here too: the same calls as under Activity.
    expect(count.request.params.has('console')).toBe(false);
    count.flush({ resource: [{ id: 9 }, { id: 8 }], meta });
    expect(got).toEqual([
      expect.objectContaining({ real: { count: 2, atLeast: false } }),
    ]);
  });

  it('takes the reads from the report of the server', () => {
    const reads = {
      real: 5,
      masked: 3,
      by_admins: 4,
      not_known: 6,
      not_known_reasons: [{ reason: 'before_recording', count: 6 }],
      since: '2026-12-26T01:22:00Z',
      days: 30,
    };
    expect(readsOf(JSON.stringify({ reads }))).toEqual({
      real: 5,
      masked: 3,
      byAdmins: 4,
      tests: null,
      notKnown: 6,
      notKnownTests: null,
      reasons: [{ reason: 'before_recording', count: 6 }],
      notKnownBy: [],
      counted: null,
      byCaller: [],
      byCallerMore: 0,
      starts: {},
      since: '2026-12-26T01:22:00Z',
      days: 30,
    });
    const tests = { real: 1, masked: 0 };
    expect(
      readsOf(JSON.stringify({ reads: { ...reads, tests } }))?.tests
    ).toEqual(tests);
    const by = [
      {
        service: 'crm',
        table: 'people',
        reason: 'before_recording',
        count: 6,
      },
    ];
    const rows = [{ code: 'not_known', count: 6, tests: 2 }];
    expect(
      readsOf(JSON.stringify({ reads: { ...reads, rows, not_known_by: by } }))
    ).toMatchObject({ notKnownTests: 2, notKnownBy: by });
    expect(readsOf('{"controls":[]}')).toBeNull();
  });

  it('remembers the baseline the instance goes by', () => {
    api.choose('hipaa', true).subscribe();
    const call = http.expectOne('/api/v2/system/security_baseline/hipaa');
    expect(call.request.method).toBe('PATCH');
    expect(call.request.body).toEqual({ chosen: true });
    call.flush({});
  });

  it('adds a note to those that other admins saved', () => {
    const note = (check: string) => ({
      check,
      title: check,
      who: '',
      at: '',
      by: '',
    });
    let got: unknown;
    api.keepAsked(list => [...list, note('b')]).subscribe(v => (got = v));
    const url = '/api/v2/system/custom';
    http.expectOne({ method: 'GET', url }).flush({
      resource: [
        { name: 'other', value: 1 },
        { name: 'ui_compliance_asked', value: { asked: [note('a')] } },
      ],
    });
    const put = http.expectOne({ method: 'PUT', url });
    expect(put.request.body.resource[0].value.asked).toEqual([
      note('a'),
      note('b'),
    ]);
    put.flush({});
    expect(got).toEqual([note('a'), note('b')]);

    api.keepAsked(() => [note('a')]).subscribe();
    http.expectOne({ method: 'GET', url }).flush({ resource: [] });
    http.expectOne({ method: 'POST', url }).flush({});
  });
});
