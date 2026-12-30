import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { Subject } from 'rxjs';
import { DfSessionService, sessionUserId } from './df-session.service';
import { DfUserDataService } from './df-user-data.service';

const token = (user_id: number, n = 1) =>
  `h.${btoa(JSON.stringify({ user_id, n }))}.s`;

describe('DfSessionService', () => {
  const user = {
    userData: { id: 7 } as unknown,
    signingOut: false,
    token: null as string | null,
    dropToken: jest.fn(),
    clearToken: jest.fn(),
  };
  const router = { url: '/roles/1?tab=x', navigate: jest.fn() };
  let closed: Subject<string | undefined>;
  const dialog = { open: jest.fn() };
  let service: DfSessionService;
  let reload: jest.SpyInstance;
  const loaded = () => new Promise(resolve => setTimeout(resolve, 50));

  beforeEach(() => {
    jest.clearAllMocks();
    user.dropToken.mockImplementation(() => {
      user.token = null;
    });
    user.clearToken.mockImplementation(() => {
      user.userData = null;
    });
    closed = new Subject();
    dialog.open.mockReturnValue({
      afterClosed: () => closed,
      close: (value: string) => {
        closed.next(value);
        closed.complete();
      },
    });
    user.userData = { id: 7 };
    user.token = token(7);
    router.url = '/roles/1?tab=x';
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        { provide: DfUserDataService, useValue: user },
        { provide: Router, useValue: router },
        { provide: MatDialog, useValue: dialog },
      ],
    });
    service = TestBed.inject(DfSessionService);
    reload = jest.spyOn(service as never, 'reload').mockImplementation();
  });

  it('reads the person from a token, and copes with other tokens', () => {
    expect(sessionUserId(token(7))).toBe(7);
    expect(sessionUserId('abc')).toBeUndefined();
  });

  it('asks once for all waiting requests', async () => {
    const got: Array<string | null> = [];
    service.renew(token(7)).subscribe(t => got.push(t));
    service.renew(token(7)).subscribe(t => got.push(t));
    service.renew(null).subscribe(t => got.push(t));
    await loaded();
    expect(dialog.open).toHaveBeenCalledTimes(1);
    expect(user.dropToken).toHaveBeenCalled();
    closed.next('new');
    closed.complete();
    expect(got).toEqual(['new', 'new', 'new']);
    expect(router.navigate).not.toHaveBeenCalled();
    // The next end of a session asks again.
    user.token = null;
    service.renew('new').subscribe();
    await loaded();
    expect(dialog.open).toHaveBeenCalledTimes(2);
  });

  it('goes to the login page, with the way back, when asked to', async () => {
    const got: Array<string | null> = [];
    service.renew(token(7)).subscribe(t => got.push(t));
    await loaded();
    closed.next(undefined);
    closed.complete();
    expect(got).toEqual([null]);
    expect(user.clearToken).toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalledWith(['auth', 'login'], {
      queryParams: { returnUrl: '/roles/1?tab=x' },
      state: { sessionEnded: true },
    });
  });

  it('uses a session the same person started in another tab', () => {
    const got: Array<string | null> = [];
    user.token = token(7, 2);
    service.renew(token(7, 1)).subscribe(t => got.push(t));
    expect(got).toEqual([user.token]);
    expect(dialog.open).not.toHaveBeenCalled();
  });

  it('loads the app again when another person has logged in', () => {
    const got = jest.fn();
    user.token = token(8);
    service.renew(token(7)).subscribe(got);
    expect(got).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalledTimes(1);
    service.check();
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('asks the server when a refusal may not be about the session', async () => {
    const http = TestBed.inject(HttpTestingController);
    const got: Array<string | null> = [];
    service.renew(user.token, false).subscribe(t => got.push(t));
    http.expectOne('/api/v2/user/session').flush({});
    expect(got).toEqual([user.token]);
    service.renew(user.token, false).subscribe();
    http
      .expectOne('/api/v2/user/session')
      .flush({}, { status: 401, statusText: 'Unauthorized' });
    await loaded();
    expect(dialog.open).toHaveBeenCalledTimes(1);
  });

  it('looks at the shared session when the tab is used again', async () => {
    service.check();
    await loaded();
    expect(dialog.open).not.toHaveBeenCalled();
    user.token = null;
    service.check();
    await loaded();
    expect(dialog.open).toHaveBeenCalledTimes(1);
    // Logged in again elsewhere: nothing to ask any more.
    user.token = token(7, 2);
    const next = jest.fn();
    service.renew(null).subscribe(next);
    service.check();
    expect(next).toHaveBeenCalledWith(user.token);
  });

  it('changes nothing on the login page and while logging out', () => {
    expect(service.active).toBe(true);
    router.url = '/auth/login';
    expect(service.active).toBe(false);
    router.url = '/home';
    user.signingOut = true;
    expect(service.active).toBe(false);
    user.signingOut = false;
    user.userData = null;
    expect(service.active).toBe(false);
  });
});
