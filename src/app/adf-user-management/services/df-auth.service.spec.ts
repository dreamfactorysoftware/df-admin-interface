import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { DfAuthService } from './df-auth.service';

describe('DfAuthService', () => {
  const user = {
    token: 'token' as string | null,
    userData: { id: 1, isSysAdmin: true },
    signingOut: false,
    clearToken: jest.fn(),
  };
  const router = { navigate: jest.fn() };
  let service: DfAuthService;
  let http: HttpTestingController;
  const URL = '/api/v2/system/admin/session';
  const status = (code: number) => ({ status: code, statusText: 'x' });

  beforeEach(() => {
    jest.clearAllMocks();
    user.token = 'token';
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        { provide: DfUserDataService, useValue: user },
        { provide: Router, useValue: router },
      ],
    });
    service = TestBed.inject(DfAuthService);
    http = TestBed.inject(HttpTestingController);
  });

  it('logs out, clears the stored setup state and opens the login page', () => {
    sessionStorage.setItem('setupFacts', '{}');
    service.logout();
    expect(user.signingOut).toBe(true);
    http.expectOne(URL).flush({});
    expect(user.signingOut).toBe(false);
    expect(sessionStorage).toHaveLength(0);
    expect(router.navigate).toHaveBeenCalledWith(['auth', 'login']);
  });

  it('logs out of a session that has ended already', () => {
    service.logout();
    http.expectOne(URL).flush(null, status(403));
    expect(user.clearToken).toHaveBeenCalledTimes(1);
    user.token = null;
    service.logout();
    http.expectNone(URL);
    expect(user.clearToken).toHaveBeenCalledTimes(2);
  });

  it('stays logged in while the server does not answer', () => {
    service.logout();
    http.expectOne(URL).flush(null, status(502));
    expect(user.clearToken).not.toHaveBeenCalled();
    expect(user.signingOut).toBe(false);
  });

  it('keeps the token when a session check gets no answer', () => {
    const next = jest.fn();
    const error = jest.fn();
    service.checkSession().subscribe({ next, error });
    http.expectOne('/api/v2/user/session').flush(null, status(502));
    expect(error).toHaveBeenCalled();
    expect(user.clearToken).not.toHaveBeenCalled();
    service.checkSession().subscribe({ next, error });
    http.expectOne('/api/v2/user/session').flush(null, status(401));
    expect(next).toHaveBeenCalledWith(false);
    expect(user.clearToken).toHaveBeenCalled();
  });
});
