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
import { changeIdInterceptor } from './change-id.interceptor';

describe('changeIdInterceptor', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([changeIdInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
  });
  const idOf = (path: string, method = 'post') => {
    http.request(method, `/api/v2/${path}`).subscribe();
    const { request } = backend.expectOne(({ url }) => url.endsWith(path));
    return request.params.get('change_id');
  };

  it('gives all writes of one press the same id, and the next press another', () => {
    document.body.click();
    const first = idOf('system/role');
    expect(first).toMatch(/^[a-z0-9]{8,64}$/);
    expect(idOf('system/app', 'patch')).toBe(first);
    document.body.click();
    expect(idOf('system/role')).not.toBe(first);
  });

  it('leaves reads, other addresses and ids of their own alone', () => {
    expect(idOf('system/role', 'get')).toBeNull();
    expect(idOf('claims/_table/members')).toBeNull();
    expect(idOf('system/admin/session')).toBeNull();
    http
      .post('/api/v2/system/role', {}, { params: { change_id: 'my-own-id' } })
      .subscribe();
    expect(
      backend.expectOne(() => true).request.params.getAll('change_id')
    ).toEqual(['my-own-id']);
  });
});
