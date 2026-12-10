import { TestBed } from '@angular/core/testing';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { DfPasswordService } from './df-password.service';
import { URLS } from '../../shared/constants/urls';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { ERROR_HANDLING } from 'src/app/shared/utilities/http-contexts';

describe('DfPasswordService', () => {
  let service: DfPasswordService;
  let http: HttpTestingController;
  const envelope = { success: true, securityQuestion: null };
  const unauthorized = {
    status: 401,
    statusText: 'Unauthorized',
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [{ provide: DfUserDataService, useValue: {} }],
    });
    service = TestBed.inject(DfPasswordService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const req = (url: string) =>
    http.expectOne(r => r.url === url && r.method === 'POST');

  describe('requestPasswordReset', () => {
    it('asks both the user and the admin endpoint, with error toasts off', () => {
      let result: unknown;
      service
        .requestPasswordReset({ email: 'a@example.com' })
        .subscribe(r => (result = r));
      const user = req(URLS.USER_PASSWORD);
      const admin = req(URLS.ADMIN_PASSWORD);
      for (const r of [user, admin]) {
        expect(r.request.context.get(ERROR_HANDLING)).toBe('toast-off');
      }
      user.flush(envelope);
      admin.flush(envelope);
      expect(result).toEqual({ securityQuestion: null, isAdmin: false });
    });

    it('returns the admin security question and marks it as admin', () => {
      let result: unknown;
      service
        .requestPasswordReset({ email: 'admin@example.com' })
        .subscribe(r => (result = r));
      req(URLS.USER_PASSWORD).flush(envelope);
      req(URLS.ADMIN_PASSWORD).flush({
        success: true,
        securityQuestion: 'First pet?',
      });
      expect(result).toEqual({ securityQuestion: 'First pet?', isAdmin: true });
    });

    it('tolerates one endpoint failing (older servers)', () => {
      let result: unknown;
      service
        .requestPasswordReset({ email: 'admin@example.com' })
        .subscribe(r => (result = r));
      req(URLS.USER_PASSWORD).flush(
        { error: { message: 'not found' } },
        { status: 404, statusText: 'Not Found' }
      );
      req(URLS.ADMIN_PASSWORD).flush(envelope);
      expect(result).toEqual({ securityQuestion: null, isAdmin: false });
    });

    it('fails when both endpoints fail', () => {
      let failed = false;
      service
        .requestPasswordReset({ email: 'x@example.com' })
        .subscribe({ error: () => (failed = true) });
      req(URLS.USER_PASSWORD).flush({}, { status: 500, statusText: 'Error' });
      req(URLS.ADMIN_PASSWORD).flush({}, { status: 500, statusText: 'Error' });
      expect(failed).toBe(true);
    });
  });

  describe('resetPassword (emailed code)', () => {
    const body = {
      email: 'admin@example.com',
      code: 'abc',
      newPassword: 'sixteen-chars-pw',
      username: '',
    };

    it('retries an admin code on the admin endpoint after a 401', () => {
      let ok = false;
      service.resetPassword(body).subscribe(() => (ok = true));
      req(URLS.USER_PASSWORD).flush({}, unauthorized);
      req(URLS.ADMIN_PASSWORD).flush({ success: true });
      expect(ok).toBe(true);
    });

    it('does not retry a wrong code (404)', () => {
      let status = 0;
      service
        .resetPassword(body)
        .subscribe({ error: e => (status = e.status) });
      req(URLS.USER_PASSWORD).flush(
        {},
        { status: 404, statusText: 'Not Found' }
      );
      http.expectNone(URLS.ADMIN_PASSWORD);
      expect(status).toBe(404);
    });

    it('reports the first error when the fallback also fails', () => {
      let status = 0;
      service
        .resetPassword(body)
        .subscribe({ error: e => (status = e.status) });
      req(URLS.USER_PASSWORD).flush({}, unauthorized);
      req(URLS.ADMIN_PASSWORD).flush(
        {},
        { status: 404, statusText: 'Not Found' }
      );
      expect(status).toBe(401);
    });

    it('starts on the admin endpoint for admin=1 links', () => {
      service.resetPassword(body, true).subscribe();
      req(URLS.ADMIN_PASSWORD).flush({ success: true });
    });
  });
});

describe('DfPasswordService behind the app error interceptor', () => {
  // The interceptor rethrows a normalized AppError, not an
  // HttpErrorResponse; the 401 fallback must still fire.
  it('retries on the admin endpoint when the 401 arrives as an AppError', () => {
    const post = jest
      .fn()
      .mockReturnValueOnce(
        throwError(() =>
          normalizeError(
            new HttpErrorResponse({
              status: 401,
              error: { error: { message: 'not authorized' } },
            })
          )
        )
      )
      .mockReturnValueOnce(of({ success: true }));
    TestBed.configureTestingModule({
      providers: [
        { provide: HttpClient, useValue: { post } },
        { provide: DfUserDataService, useValue: {} },
      ],
    });
    let ok = false;
    TestBed.inject(DfPasswordService)
      .resetPassword({
        email: 'admin@example.com',
        code: 'abc',
        newPassword: 'sixteen-chars-pw',
        username: '',
      })
      .subscribe(() => (ok = true));
    expect(post.mock.calls.map(c => c[0])).toEqual([
      URLS.USER_PASSWORD,
      URLS.ADMIN_PASSWORD,
    ]);
    expect(ok).toBe(true);
  });
});
