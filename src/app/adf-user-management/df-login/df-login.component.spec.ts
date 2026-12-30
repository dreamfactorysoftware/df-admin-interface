import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DfSystemConfigDataService } from 'src/app/shared/services/df-system-config-data.service';
import { createTestBedConfig } from 'src/app/shared/utilities/testbed-config';
import { DfAuthService } from '../services/df-auth.service';
import { DfLoginComponent, LONG_MS } from './df-login.component';
import { NEVER, finalize, of, throwError } from 'rxjs';
import { DfSessionService } from 'src/app/shared/services/df-session.service';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { UserSession } from 'src/app/shared/types/user';
import { HttpErrorResponse } from '@angular/common/http';
import { PopupOverlayService } from 'src/app/shared/components/df-popup/popup-overlay.service';

describe('DfLoginComponent - email login', () => {
  let component: DfLoginComponent;
  let fixture: ComponentFixture<DfLoginComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule(
      createTestBedConfig(
        DfLoginComponent,
        [
          DfAuthService,
          { provide: DfSessionService, useValue: { startOver: jest.fn() } },
          {
            provide: DfSystemConfigDataService,
            useValue: {
              environment$: of({
                apps: [],
                authentication: {
                  loginAttribute: 'email',
                  adldap: [],
                  oauth: [],
                  saml: [],
                },
                platform: { rootAdminExists: true },
              }),
            },
          },
        ],
        {}
      )
    );

    fixture = TestBed.createComponent(DfLoginComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    jest.clearAllMocks();
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('user login is successful given the form inputs have correct credentials using email and the login button is clicked', () => {
    const loginSpy = jest.spyOn(DfAuthService.prototype, 'login');

    component.loginForm.patchValue({
      email: 'foo@random.com',
      password: 'test',
    });

    component.login();

    expect(loginSpy).toHaveBeenCalled();
  });
  it('puts the cursor in the first field after a session ended', async () => {
    document.body.append(fixture.nativeElement);
    const opened = async () => {
      component.ngAfterViewInit();
      await new Promise(resolve => setTimeout(resolve));
    };
    await opened();
    expect(document.activeElement).toBe(document.body);
    history.replaceState({ sessionEnded: true }, '');
    await opened();
    expect(document.activeElement?.getAttribute('formcontrolname')).toBe(
      'email'
    );
    history.replaceState(null, '');
  });

  it('says that the session ended until a login fails', () => {
    history.replaceState({ sessionEnded: true }, '');
    component.ngOnInit();
    fixture.detectChanges();
    const alert = () => fixture.nativeElement.querySelector('.alert-container');
    expect(alert().className).toContain('info');
    expect(component.showAlert).toBe(true);
    expect(component.alertMsg).toBe('');
    jest
      .spyOn(DfAuthService.prototype, 'login')
      .mockReturnValue(throwError(() => new Error('Not this one.')));
    component.loginForm.patchValue({ email: 'a@b.co', password: 'test' });
    component.login();
    fixture.detectChanges();
    expect(alert().className).toContain('error');
    expect(component.alertMsg).toBe('Not this one.');
    history.replaceState(null, '');
  });

  it('says that the server takes long, and asks it again', () => {
    jest.useFakeTimers();
    const find = (id: string) => {
      fixture.detectChanges();
      return (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
        `[data-testid="${id}"]`
      );
    };
    const gone = jest.fn();
    const login = jest
      .spyOn(DfAuthService.prototype, 'login')
      .mockReturnValue(NEVER.pipe(finalize(gone)));
    component.loginForm.patchValue({ email: 'a@b.co', password: 'test' });
    find('login-submit')?.click();
    expect(find('login-submit')?.getAttribute('aria-disabled')).toBe('true');
    expect(find('login-again')).toBeNull();
    // Pressed twice is asked once.
    find('login-submit')?.click();
    expect(login).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(LONG_MS);
    find('login-again')?.click();
    expect(gone).toHaveBeenCalledTimes(1);
    expect(login).toHaveBeenCalledTimes(2);
    // What was typed is still there, and the wait begins again.
    expect(component.loginForm.value.email).toBe('a@b.co');
    expect(find('login-again')).toBeNull();

    jest.advanceTimersByTime(LONG_MS);
    login.mockReturnValue(throwError(() => new Error('Not this one.')));
    find('login-again')?.click();
    expect(find('login-again')).toBeNull();
    expect(find('login-submit')?.getAttribute('aria-disabled')).toBeNull();
    jest.useRealTimers();
  });

  it('starts over when someone else logs in in this tab', () => {
    TestBed.inject(DfUserDataService).lastUserId = 7;
    component = TestBed.createComponent(DfLoginComponent).componentInstance;
    component.ngOnInit();
    const login = jest.spyOn(DfAuthService.prototype, 'login');
    const { startOver } = TestBed.inject(DfSessionService);
    component.loginForm.patchValue({ email: 'a@b.co', password: 'test' });
    login.mockReturnValue(of({ id: 7 } as UserSession));
    component.login();
    expect(startOver).not.toHaveBeenCalled();
    login.mockReturnValue(of({ id: 8 } as UserSession));
    component.login();
    expect(startOver).toHaveBeenCalled();
  });

  it('user login is unsuccessful given the form inputs have incorrect credentials using email and the login button is clicked', () => {
    const loginSpy = jest.spyOn(DfAuthService.prototype, 'login');

    component.loginForm.patchValue({
      email: 'foo@random.com',
      password: '',
    });

    component.login();

    expect(loginSpy).not.toHaveBeenCalled();
  });

  it('shows the real error for a wrong short password instead of a reset prompt', () => {
    jest.spyOn(DfAuthService.prototype, 'login').mockReturnValue(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 401,
            error: { error: { message: 'Invalid credentials supplied.' } },
          })
      )
    );
    const popupSpy = jest.spyOn(TestBed.inject(PopupOverlayService), 'open');

    component.loginForm.patchValue({
      email: 'foo@random.com',
      password: 'short-typo',
    });
    component.login();

    expect(popupSpy).not.toHaveBeenCalled();
    expect(component.showAlert).toBe(true);
    expect(component.alertMsg).toContain('Invalid credentials');
  });
});

describe('DfLoginComponent - username login', () => {
  let component: DfLoginComponent;
  let fixture: ComponentFixture<DfLoginComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule(
      createTestBedConfig(
        DfLoginComponent,
        [
          DfAuthService,
          { provide: DfSessionService, useValue: { startOver: jest.fn() } },
          {
            provide: DfSystemConfigDataService,
            useValue: {
              environment$: of({
                apps: [],
                authentication: {
                  loginAttribute: 'username',
                  adldap: [
                    {
                      path: 'user/session?service=test-ldap',
                      name: 'test-ldap',
                      label: 'ldap1',
                      verb: 'POST',
                      payload: {
                        username: 'string',
                        password: 'string',
                        service: 'test-ldap',
                        remember_me: 'bool',
                      },
                    },
                  ],
                  oauth: [],
                  saml: [],
                },
                platform: { rootAdminExists: true },
              }),
            },
          },
        ],
        {}
      )
    );

    fixture = TestBed.createComponent(DfLoginComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    jest.clearAllMocks();
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('user login is successful given the form inputs have correct credentials using username and the login button is clicked', () => {
    const loginSpy = jest.spyOn(DfAuthService.prototype, 'login');

    component.loginForm.patchValue({
      username: 'jdoe123',
      password: 'test',
    });

    component.login();

    expect(loginSpy).toHaveBeenCalled();
  });

  it('user login is successful given an auth service is selected, the form inputs have correct credentials using username and the login button is clicked', () => {
    const loginSpy = jest.spyOn(DfAuthService.prototype, 'login');

    component.loginForm.patchValue({
      username: 'jdoe123',
      password: 'test',
      services: 'test-ldap',
    });

    component.login();

    expect(loginSpy).toHaveBeenCalled();
  });

  it('user login is unsuccessful given the form inputs have incorrect credentials using username and the login button is clicked', () => {
    const loginSpy = jest.spyOn(DfAuthService.prototype, 'login');

    component.loginForm.patchValue({
      username: 'jdoe123',
      password: '',
    });

    component.login();

    expect(loginSpy).not.toHaveBeenCalled();
  });
});
