import {
  HttpClient,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { SESSION_TOKEN_HEADER } from '../constants/http-headers';
import { consoleMarkInterceptor } from '../interceptors/console-mark.interceptor';
import { sharedReadInterceptor } from '../interceptors/shared-read.interceptor';
import {
  CONSOLE_HEADER,
  consoleMark,
  knowsTests,
  markFor,
} from './console-mark';

const URL = '/api/v2/system/environment';
const HOUR = 60 * 60_000;
const issued = (value: string, seconds = 43_200) => ({
  [CONSOLE_HEADER]: value,
  [`${CONSOLE_HEADER}-Expires-In`]: `${seconds}`,
});

describe('console mark', () => {
  let client: HttpClient;
  let http: HttpTestingController;
  const fetched = jest.fn();
  const read = (session: string | null = 'first') =>
    client
      .get(URL, {
        headers: session ? { [SESSION_TOKEN_HEADER]: session } : {},
      })
      .subscribe({ error: () => undefined });
  const asked = () =>
    http.match(URL).map(call => {
      const how = call.request.headers.get(CONSOLE_HEADER);
      return { call, how };
    });
  /** The first request of a session, answered with these headers. */
  const start = (headers: Record<string, string>, session = 'first') => {
    read(session);
    asked()[0].call.flush({}, { headers });
  };
  const mark = async () =>
    (await firstValueFrom(consoleMark()))[CONSOLE_HEADER];

  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
    markFor(null);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(
          withInterceptors([sharedReadInterceptor, consoleMarkInterceptor])
        ),
        provideHttpClientTesting(),
      ],
    });
    client = TestBed.inject(HttpClient);
    http = TestBed.inject(HttpTestingController);
    fetched.mockReset();
    globalThis.fetch = fetched;
  });
  afterEach(() => {
    http.verify();
    jest.useRealTimers();
  });

  it('comes with one request that goes out anyway', async () => {
    read();
    read();
    const [first, second] = asked();
    expect([first.how, second.how]).toEqual(['ask', null]);
    first.call.flush({}, { headers: issued('abc') });
    second.call.flush({});
    read();
    expect(asked()[0].how).toBeNull();
    expect(await mark()).toBe('abc');
    expect(knowsTests()).toBe(true);
    expect(fetched).not.toHaveBeenCalled();
  });

  it('is asked for by the next request when the first one failed', () => {
    read();
    asked()[0].call.flush(null, { status: 500, statusText: 'Down' });
    read();
    expect(asked()[0].how).toBe('ask');
  });

  it('is renewed in the last hour, with a request of the page', async () => {
    start(issued('abc'));
    jest.advanceTimersByTime(10.5 * HOUR);
    read();
    expect(asked()[0].how).toBeNull();
    jest.advanceTimersByTime(HOUR);
    start(issued('def'));
    expect(await mark()).toBe('def');
  });

  it('asks before the test when it ended while the tab slept', async () => {
    start(issued('abc'));
    jest.advanceTimersByTime(13 * HOUR);
    fetched.mockResolvedValue({
      ok: true,
      headers: new Headers(issued('new')),
    });
    expect(await Promise.all([mark(), mark()])).toEqual(['new', 'new']);
    expect(fetched).toHaveBeenCalledTimes(1);
    const [url, { headers }] = fetched.mock.calls[0];
    expect(url).toBe('/api/v2/system/admin/session');
    expect(headers).toMatchObject({
      [CONSOLE_HEADER]: 'ask',
      [SESSION_TOKEN_HEADER]: 'first',
    });
  });

  it('is renewed also when the page shows an answer it already had', async () => {
    const list = '/api/v2/shop/_table?as_list=true';
    const open = () =>
      client
        .get(list, { headers: { [SESSION_TOKEN_HEADER]: 'first' } })
        .subscribe();
    start(issued('abc'));
    jest.advanceTimersByTime(11 * HOUR - 1000);
    open();
    http.expectOne(list).flush({});
    jest.advanceTimersByTime(2000);
    open();
    http.expectNone(list);
    expect(await mark()).toBe('abc');
    start(issued('def'));
    expect(await mark()).toBe('def');
  });

  it('is asked for again when the server refused to say', async () => {
    start(issued('abc'));
    jest.advanceTimersByTime(13 * HOUR);
    fetched.mockResolvedValueOnce({ ok: false, headers: new Headers() });
    expect(await mark()).toBe('1');
    fetched.mockResolvedValueOnce({
      ok: true,
      headers: new Headers(issued('new')),
    });
    expect(await mark()).toBe('new');
  });

  it('is the plain label on a server that issues none', async () => {
    start({});
    expect(await mark()).toBe('1');
    expect(knowsTests()).toBe(false);
    read();
    expect(asked()[0].how).toBeNull();
    expect(fetched).not.toHaveBeenCalled();
    // The server can be a newer one later.
    jest.advanceTimersByTime(HOUR);
    start(issued('abc'));
    expect(await mark()).toBe('abc');
  });

  it('belongs to one session', async () => {
    start(issued('abc'));
    read('second');
    const [{ call, how }] = asked();
    expect(how).toBe('ask');
    fetched.mockRejectedValue(new Error('offline'));
    expect(await mark()).toBe('1');
    call.flush({}, { headers: issued('def') });
    expect(await mark()).toBe('def');
    read(null);
    expect(asked()[0].how).toBeNull();
    expect(await mark()).toBe('1');
  });

  it('is not kept from an answer to somebody who signed out', async () => {
    read();
    const [{ call }] = asked();
    markFor(null);
    call.flush({}, { headers: issued('abc') });
    expect(await mark()).toBe('1');
  });

  it('is kept in memory only', () => {
    start(issued('abc'));
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toMatch(
      'abc'
    );
  });
});
