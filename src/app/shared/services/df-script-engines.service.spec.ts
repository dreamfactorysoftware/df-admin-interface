import { TestBed } from '@angular/core/testing';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { URLS } from '../constants/urls';
import { ERROR_HANDLING } from '../utilities/http-contexts';
import { DfScriptEnginesService } from './df-script-engines.service';

describe('DfScriptEnginesService', () => {
  let service: DfScriptEnginesService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    service = TestBed.inject(DfScriptEnginesService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function read(): string[] | null | undefined {
    let result: string[] | null | undefined;
    service.available().subscribe(r => (result = r));
    return result;
  }

  it('reads the engine names from system/script_type', () => {
    let result: string[] | null | undefined;
    service.available().subscribe(r => (result = r));
    const req = http.expectOne(URLS.SCRIPT_TYPE);
    expect(req.request.method).toBe('GET');
    // A failure must not put up an error toast or leave the page.
    expect(req.request.context.get(ERROR_HANDLING)).toBe('silent');
    req.flush({
      resource: [
        { name: 'nodejs', label: 'Node.js' },
        { name: 'Python3', label: 'Python3' },
      ],
    });
    expect(result).toEqual(['nodejs', 'python3']);
  });

  it('returns an empty list when every engine is turned off', () => {
    let result: string[] | null | undefined;
    service.available().subscribe(r => (result = r));
    http.expectOne(URLS.SCRIPT_TYPE).flush({ resource: [] });
    expect(result).toEqual([]);
  });

  it('returns null when the list cannot be read', () => {
    let result: string[] | null | undefined = [];
    service.available().subscribe(r => (result = r));
    http
      .expectOne(URLS.SCRIPT_TYPE)
      .flush(
        { error: { code: 403, message: 'Forbidden' } },
        { status: 403, statusText: 'Forbidden' }
      );
    expect(result).toBeNull();
  });

  it('returns null for an answer without a resource list', () => {
    let result: string[] | null | undefined = [];
    service.available().subscribe(r => (result = r));
    http.expectOne(URLS.SCRIPT_TYPE).flush({});
    expect(result).toBeNull();
  });

  it('asks the server again on every call', () => {
    read();
    read();
    const requests = http.match(URLS.SCRIPT_TYPE);
    expect(requests.length).toBe(2);
    requests.forEach(req => req.flush({ resource: [] }));
  });
});
