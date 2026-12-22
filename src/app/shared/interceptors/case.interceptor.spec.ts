import { TestBed } from '@angular/core/testing';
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
import { VERBATIM_KEYS } from 'src/app/shared/utilities/http-contexts';
import { caseInterceptor } from './case.interceptor';

describe('caseInterceptor', () => {
  let http: HttpClient;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([caseInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('transforms snake_case response keys to camelCase for normal endpoints', done => {
    http.get('/api/v2/system/service').subscribe((body: any) => {
      expect(body.some_key).toBeUndefined();
      expect(body.someKey).toBe('v');
      done();
    });
    const req = httpMock.expectOne('/api/v2/system/service');
    req.flush(
      { some_key: 'v' },
      { headers: { 'Content-Type': 'application/json' } }
    );
  });

  it('passes /system/event responses through unchanged', done => {
    // Regression: event names are response keys and the backend matches
    // scripts by the raw string. Transforming to camelCase would break the
    // Script Type dropdown and corrupt saved script names for any service
    // whose name contains an underscore.
    const raw = {
      test_underscore: {
        'test_underscore._schema': { endpoints: ['a.b.c'] },
      },
    };
    http
      .get('/api/v2/system/event?services_only=true')
      .subscribe((body: any) => {
        expect(body).toEqual(raw);
        done();
      });
    const req = httpMock.expectOne('/api/v2/system/event?services_only=true');
    req.flush(raw, { headers: { 'Content-Type': 'application/json' } });
  });

  it('passes /api_docs responses through unchanged (OpenAPI keys must survive)', done => {
    const raw = { 'x-custom': 1, paths: { '/foo_bar': {} } };
    http.get('/api/v2/api_docs/swagger').subscribe((body: any) => {
      expect(body).toEqual(raw);
      done();
    });
    const req = httpMock.expectOne('/api/v2/api_docs/swagger');
    req.flush(raw, { headers: { 'Content-Type': 'application/json' } });
  });

  it('passes the /api_docs list and its query string through unchanged', done => {
    const raw = { service_name: 'db' };
    http.get('/api/v2/api_docs?fields=name').subscribe((body: any) => {
      expect(body).toEqual(raw);
      done();
    });
    const req = httpMock.expectOne('/api/v2/api_docs?fields=name');
    req.flush(raw, { headers: { 'Content-Type': 'application/json' } });
  });

  it('converts event scripts of the api_docs service like other records', done => {
    const url = '/api/v2/system/event_script/api_docs.get.post_process';
    http
      .put(url, { isActive: false, allowEventModification: true })
      .subscribe((body: any) => {
        expect(body).toEqual({
          name: 'api_docs.get.post_process',
          isActive: false,
        });
        done();
      });
    const req = httpMock.expectOne(url);
    expect(req.request.body).toEqual({
      is_active: false,
      allow_event_modification: true,
    });
    req.flush(
      { name: 'api_docs.get.post_process', is_active: false },
      { headers: { 'Content-Type': 'application/json' } }
    );
  });

  it('converts camelCase request bodies to snake_case', () => {
    http
      .post('/api/v2/system/service', { isActive: true, apiKey: 'x' })
      .subscribe();
    const req = httpMock.expectOne('/api/v2/system/service');
    expect(req.request.body).toEqual({ is_active: true, api_key: 'x' });
    req.flush({});
  });

  it('leaves semantic catalog requests and responses in snake_case', done => {
    const entry = {
      stale_reason: null,
      definition: { maps_to: { table: 'orders' }, group_by: ['status'] },
    };
    http
      .post('/api/v2/system/semantic/db', {
        definition: { group_by: ['status'], keptAsIs: 1 },
      })
      .subscribe((body: any) => {
        expect(body).toEqual(entry);
        done();
      });
    const req = httpMock.expectOne('/api/v2/system/semantic/db');
    expect(req.request.body).toEqual({
      definition: { group_by: ['status'], keptAsIs: 1 },
    });
    req.flush(entry, { headers: { 'Content-Type': 'application/json' } });
  });

  it('VERBATIM_KEYS leaves the response as sent, and only the response', done => {
    const rows = { resource: [{ plan_code: 'G', 'Sent On': null }] };
    const context = new HttpContext().set(VERBATIM_KEYS, true);
    http
      .post('/api/v2/claims/_table/members', { planCode: 'G' }, { context })
      .subscribe(body => {
        expect(body).toEqual(rows);
        done();
      });
    const req = httpMock.expectOne('/api/v2/claims/_table/members');
    expect(req.request.body).toEqual({ plan_code: 'G' });
    req.flush(rows, { headers: { 'Content-Type': 'application/json' } });
  });

  it('table rows are still camelCased without VERBATIM_KEYS', done => {
    http.get('/api/v2/claims/_table/members').subscribe(body => {
      expect(body).toEqual({ resource: [{ planCode: 'G' }] });
      done();
    });
    httpMock
      .expectOne('/api/v2/claims/_table/members')
      .flush(
        { resource: [{ plan_code: 'G' }] },
        { headers: { 'Content-Type': 'application/json' } }
      );
  });

  it('does not transform requests that fall outside /api', () => {
    http.get('/dreamfactory/dist/assets/i18n/en.json').subscribe();
    const req = httpMock.expectOne('/dreamfactory/dist/assets/i18n/en.json');
    req.flush(
      { some_key: 'v' },
      { headers: { 'Content-Type': 'application/json' } }
    );
    // no assertion besides: no error, no transform applied
  });
});
