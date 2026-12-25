import { TestBed } from '@angular/core/testing';
import { MatDialogRef } from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of, throwError } from 'rxjs';
import { DfAuthService } from 'src/app/adf-user-management/services/df-auth.service';
import { DfSessionService } from '../../services/df-session.service';
import { DfSystemConfigDataService } from '../../services/df-system-config-data.service';
import { DfUserDataService } from '../../services/df-user-data.service';
import { DfSessionDialogComponent } from './df-session-dialog.component';

describe('DfSessionDialogComponent', () => {
  const auth = { login: jest.fn() };
  const ref = { close: jest.fn() };
  const session = { startOver: jest.fn() };

  function render(loginAttribute = 'email') {
    jest.clearAllMocks();
    TestBed.configureTestingModule({
      imports: [
        DfSessionDialogComponent,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        { provide: DfAuthService, useValue: auth },
        { provide: MatDialogRef, useValue: ref },
        { provide: DfSessionService, useValue: session },
        {
          provide: DfUserDataService,
          useValue: { userData: { id: 7, email: 'dana@example.com' } },
        },
        {
          provide: DfSystemConfigDataService,
          useValue: { environment: { authentication: { loginAttribute } } },
        },
      ],
    });
    const fixture = TestBed.createComponent(DfSessionDialogComponent);
    fixture.autoDetectChanges();
    const input = (name: string): HTMLInputElement =>
      fixture.nativeElement.querySelector(`[formcontrolname=${name}]`);
    return { page: fixture.componentInstance, input, fixture };
  }

  it('shows the address, fixed, and logs the same person in', () => {
    const { page, input } = render();
    expect(input('name').value).toBe('dana@example.com');
    expect(input('name').readOnly).toBe(true);
    page.login();
    expect(auth.login).not.toHaveBeenCalled();
    auth.login.mockReturnValue(of({ id: 7, sessionToken: 'new' }));
    page.form.patchValue({ password: 'secret' });
    page.login();
    expect(auth.login).toHaveBeenCalledWith({
      email: 'dana@example.com',
      password: 'secret',
    });
    expect(ref.close).toHaveBeenCalledWith('new');
  });

  it('stays open after a wrong password, and takes the next one', () => {
    const { page } = render();
    auth.login.mockReturnValue(throwError(() => new Error('Not this one.')));
    page.form.patchValue({ password: 'wrong' });
    page.login();
    expect(page.error()).toBe('Not this one.');
    expect(ref.close).not.toHaveBeenCalled();
    page.login();
    expect(auth.login).toHaveBeenCalledTimes(2);
  });

  it('asks for the user name where people log in with it, and starts over for someone else', () => {
    const { page, input } = render('username');
    expect(input('name').readOnly).toBe(false);
    auth.login.mockReturnValue(of({ id: 8, sessionToken: 'other' }));
    page.form.setValue({ name: 'lee', password: 'secret' });
    page.login();
    expect(auth.login).toHaveBeenCalledWith({
      email: 'lee',
      username: 'lee',
      password: 'secret',
    });
    expect(session.startOver).toHaveBeenCalled();
    expect(ref.close).not.toHaveBeenCalled();
  });
});
