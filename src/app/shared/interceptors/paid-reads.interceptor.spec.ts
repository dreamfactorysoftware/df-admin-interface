import {
  HttpClient,
  HttpContext,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { DfPaidReadsService } from '../live/paid-reads.service';
import { BY_ITSELF, silent, toastOff } from '../utilities/http-contexts';
import {
  NOT_ASKED,
  asksDatabase,
  paidReadsInterceptor,
} from './paid-reads.interceptor';

const TABLE = '/api/v2/warehouse/_table/orders?limit=5';

describe('asksDatabase', () => {
  it.each([
    ['GET', TABLE, 'warehouse'],
    ['GET', '/api/v2/ware%20house/_schema', 'ware house'],
    ['GET', '/api/v2/warehouse?as_access_list=true', 'warehouse'],
    ['GET', '/api/v2/api_docs/warehouse?expand_schema=true', 'warehouse'],
    ['GET', '/api/v2/api_docs/warehouse', null],
    ['GET', '/api/v2/system/service', null],
    ['GET', '/api/v2/system/_schema', null],
    ['GET', '/api/v2/files/_tables/', null],
    ['GET', '/api/v2/system/event?as_list=true', 'all'],
    ['GET', '/api/v2/system/event?service=shop&scriptable=true', 'shop'],
    ['GET', '/api/v2/system/event?services_only=true', null],
    ['POST', TABLE, null],
    ['POST', '/api/v2/system/data_masking/scan', 'all'],
  ])('%s %s: %s', (method, url, name) => {
    expect(asksDatabase(method, url)).toBe(name);
  });

  it('knows the one API of a scan', () => {
    const url = '/api/v2/system/data_masking/scan';
    expect(asksDatabase('POST', url, { service: 'shop' })).toBe('shop');
  });
});

describe('paidReadsInterceptor', () => {
  let http: HttpClient;
  let server: HttpTestingController;
  let paid: { ask: jest.Mock; waiting: jest.Mock };
  beforeEach(() => {
    paid = { ask: jest.fn(), waiting: jest.fn() };
    TestBed.configureTestingModule({
      imports: [TranslocoTestingModule.forRoot({ langs: { en: {} } })],
      providers: [
        provideHttpClient(withInterceptors([paidReadsInterceptor])),
        provideHttpClientTesting(),
        { provide: DfPaidReadsService, useValue: paid },
      ],
    });
    http = TestBed.inject(HttpClient);
    server = TestBed.inject(HttpTestingController);
  });
  const get = (context?: HttpContext) => {
    const error = jest.fn();
    http.get(TABLE, { context }).subscribe({ error });
    return error;
  };

  it('asks before a read somebody pressed for', () => {
    paid.ask.mockReturnValue(of(true));
    get();
    expect(paid.ask).toHaveBeenCalledWith(['warehouse']);
    server.expectOne(TABLE);
  });

  it('sends nothing after a no', () => {
    paid.ask.mockReturnValue(of(false));
    const error = get(toastOff());
    server.expectNone(TABLE);
    expect(error.mock.calls[0][0].code).toBe(NOT_ASKED);
  });

  it('never asks for a read in the background', () => {
    paid.waiting.mockReturnValue(of([{ name: 'warehouse', label: '' }]));
    expect(get(silent())).toHaveBeenCalled();
    expect(get(toastOff().set(BY_ITSELF, true))).toHaveBeenCalled();
    server.expectNone(TABLE);
    expect(paid.ask).not.toHaveBeenCalled();
  });

  it('lets a background read through where nobody has to agree', () => {
    paid.waiting.mockReturnValue(of([]));
    get(silent());
    server.expectOne(TABLE);
  });
});
