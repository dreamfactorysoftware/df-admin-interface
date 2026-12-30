import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { DfPaidReadsService } from 'src/app/shared/live/paid-reads.service';
import { DfServiceProbeService } from './df-service-probe.service';

describe('DfServiceProbeService', () => {
  let service: DfServiceProbeService;
  let http: HttpTestingController;
  let now = 0;

  beforeEach(() => {
    now = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    service = TestBed.inject(DfServiceProbeService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    http.verify();
    jest.restoreAllMocks();
  });

  const ask = (group = 'Database') => {
    let state = '';
    service.probe('claims', group).subscribe(result => (state = result.state));
    return () => state;
  };

  it('asks the database itself, not for the remembered list', () => {
    const state = ask();
    http.expectOne('/api/v2/claims/_schema?refresh=true').flush({});
    expect(state()).toBe('ok');
  });

  it('asks one that costs money only after somebody agreed', () => {
    const states: string[] = [];
    const paid = () =>
      service
        .probe('sales', 'Database', 'snowflake')
        .subscribe(({ state }) => states.push(state));
    paid();
    http.expectNone(() => true);
    expect(states).toEqual(['unsupported']);
    TestBed.inject(DfPaidReadsService).agree('sales');
    paid();
    http.expectOne('/api/v2/sales/_schema?refresh=true').flush({});
    expect(states.at(-1)).toBe('ok');
  });

  it('keeps an answer for a minute, then asks again', () => {
    ask();
    http.expectOne(r => r.url.endsWith('/_schema')).flush({});
    now += 59_000;
    expect(ask()()).toBe('ok');
    now += 2_000;
    const state = ask();
    http
      .expectOne(r => r.url.endsWith('/_schema'))
      .flush({}, { status: 500, statusText: 'x' });
    expect(state()).toBe('failed');
  });

  it('asks once for all MCP servers, and by their type', () => {
    const states: Record<string, string> = {};
    for (const type of ['mcp', 'system_mcp', 'other']) {
      service
        .probe(type, 'MCP', type)
        .subscribe(({ state }) => (states[type] = state));
    }
    expect(states['mcp']).toBe('checking');
    http.expectOne('/_internal/ai/mcp-health').flush({
      status: 'error',
      checks: [
        { id: 'daemon.mcp', status: 'ok', message: '' },
        { id: 'daemon.system_mcp', status: 'error', message: '' },
      ],
    });
    expect(states).toEqual({
      mcp: 'ok',
      system_mcp: 'failed',
      other: 'unsupported',
    });
  });

  it('calls nothing for a type that has no check', () => {
    expect(ask('Script')()).toBe('unsupported');
  });
});
