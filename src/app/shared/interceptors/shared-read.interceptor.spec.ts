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
import { SHARED_READ } from '../utilities/http-contexts';
import { sharedReadInterceptor } from './shared-read.interceptor';

const URL = '/api/v2/system/data_masking';

describe('sharedReadInterceptor', () => {
  let client: HttpClient;
  let http: HttpTestingController;
  let got: unknown[];
  const read = (url = URL) =>
    client.get(url).subscribe({
      next: v => got.push(v),
      error: e => got.push(e.status),
    });

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([sharedReadInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    client = TestBed.inject(HttpClient);
    http = TestBed.inject(HttpTestingController);
    got = [];
    // Nothing of the test before.
    client.post(URL, {}).subscribe();
    http.expectOne(URL).flush({});
  });
  afterEach(() => http.verify());

  it('asks once for everybody who asks at the same time', () => {
    read();
    read();
    http.expectOne(URL).flush({ mode: 'on' });
    expect(got).toEqual([{ mode: 'on' }, { mode: 'on' }]);
  });

  it('keeps nothing once the answer is there', () => {
    read();
    http.expectOne(URL).flush({ mode: 'on' });
    read();
    http.expectOne(URL).flush({ mode: 'off' });
    expect(got).toEqual([{ mode: 'on' }, { mode: 'off' }]);
  });

  it('asks again after a write, and for who asked while it was saved', () => {
    read();
    client.patch(URL, { mode: 'on' }).subscribe();
    read();
    const [before, during] = http.match({ method: 'GET', url: URL });
    http.expectOne({ method: 'PATCH', url: URL }).flush({});
    read();
    const after = http.match({ method: 'GET', url: URL });
    expect(after).toHaveLength(1);
    before.flush(1);
    during.flush(2);
    after[0].flush(3);
    expect(got).toEqual([1, 2, 3]);
  });

  it('gives a failure to all, and goes on for one who stays', () => {
    read().unsubscribe();
    http.match(URL);
    const first = read();
    read();
    first.unsubscribe();
    http.expectOne(URL).flush(null, { status: 503, statusText: 'Down' });
    expect(got).toEqual([503]);
  });

  it('leaves every other read alone', () => {
    read(`${URL}/access`);
    read(`${URL}/access`);
    expect(http.match(`${URL}/access`)).toHaveLength(2);
  });

  describe('a read that is marked as shared', () => {
    const ROWS = '/api/v2/claims/_table/members?limit=10';
    const rows = (how: boolean | 'again' = true) =>
      client
        .get(ROWS, { context: new HttpContext().set(SHARED_READ, how) })
        .subscribe(v => got.push(v));

    it('is one request for the parts of a page, also one after the other', () => {
      rows();
      http.expectOne(ROWS).flush(1);
      rows();
      expect(got).toEqual([1, 1]);
    });

    it('is made again after a write, and when somebody asks for it', () => {
      rows();
      http.expectOne(ROWS).flush(1);
      client.patch(URL, {}).subscribe();
      http.expectOne({ method: 'PATCH', url: URL }).flush({});
      rows();
      http.expectOne(ROWS).flush(2);
      rows('again');
      http.expectOne(ROWS).flush(3);
      rows();
      expect(got).toEqual([1, 2, 3, 3]);
    });

    it('is what a list of tables is, until somebody looks again', () => {
      const LIST = '/api/v2/claims/_table?as_list=true';
      read(LIST);
      http.expectOne(LIST).flush(1);
      // Of something else.
      read('/api/v2/claims/_schema?refresh=true');
      http.expectOne('/api/v2/claims/_schema?refresh=true').flush(2);
      read(LIST);
      read(`${LIST}&refresh=true`);
      http.expectOne(`${LIST}&refresh=true`).flush(3);
      read(LIST);
      http.expectOne(LIST).flush(4);
      expect(got).toEqual([1, 2, 1, 3, 4]);
    });

    it('is not kept for long', () => {
      jest.useFakeTimers();
      try {
        rows();
        http.expectOne(ROWS).flush(1);
        jest.advanceTimersByTime(31_000);
        rows();
        http.expectOne(ROWS).flush(2);
        expect(got).toEqual([1, 2]);
      } finally {
        jest.useRealTimers();
      }
    });
  });
});
