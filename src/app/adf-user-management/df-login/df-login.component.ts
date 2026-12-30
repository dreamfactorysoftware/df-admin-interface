import { AfterViewInit, Component, ElementRef, OnInit } from '@angular/core';
import {
  FormBuilder,
  FormGroup,
  Validators,
  ReactiveFormsModule,
} from '@angular/forms';
import { Subscription, timer } from 'rxjs';
import { DfAuthService } from '../services/df-auth.service';
import { DfSystemConfigDataService } from '../../shared/services/df-system-config-data.service';
import {
  AlertType,
  DfAlertComponent,
} from '../../shared/components/df-alert/df-alert.component';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ROUTES } from '../../shared/types/routes';
import { getIcon, iconExist } from '../../shared/utilities/icons';
import { LoginCredentials } from '../../shared/types/user-management';
import { REDIRECT_URL_KEY } from '../../shared/utilities/url';

import { FaIconComponent } from 'src/app/shared/icons';
import { MatButtonModule } from '@angular/material/button';
import { MatInputModule } from '@angular/material/input';
import { MatOptionModule } from '@angular/material/core';
import { MatSelectModule } from '@angular/material/select';
import { MatFormFieldModule } from '@angular/material/form-field';
import { NgIf, NgFor, NgTemplateOutlet } from '@angular/common';
import { MatCardModule } from '@angular/material/card';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfPasswordToggleComponent } from 'src/app/shared/components/df-password-toggle/df-password-toggle.component';
import { AuthService, LdapService } from 'src/app/shared/types/service';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { CommonModule } from '@angular/common';
import { DfSessionService } from 'src/app/shared/services/df-session.service';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { PopupOverlayService } from 'src/app/shared/components/df-popup/popup-overlay.service';
import { normalizeError } from 'src/app/shared/utilities/app-error';

/** From here on a wait says that it is one. */
export const LONG_MS = 5000;

@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-user-login',
  templateUrl: './df-login.component.html',
  styleUrls: ['../adf-user-management.scss'],
  standalone: true,
  imports: [
    MatCardModule,
    DfAlertComponent,
    ReactiveFormsModule,
    NgIf,
    MatFormFieldModule,
    MatSelectModule,
    MatOptionModule,
    NgFor,
    MatInputModule,
    MatButtonModule,
    NgTemplateOutlet,
    RouterLink,
    FaIconComponent,
    DfPasswordToggleComponent,
    TranslocoPipe,
    CommonModule,
  ],
})
export class DfLoginComponent implements OnInit, AfterViewInit {
  private readonly MINIMUM_PASSWORD_LENGTH = 16;
  alertMsg = '';
  showAlert = false;
  alertType: AlertType = 'error';
  envloginAttribute = 'email';
  loginAttribute = 'email';
  ldapServices: LdapService[] = [];
  oauthServices: AuthService[] = [];
  samlServices: AuthService[] = [];

  trackByName = (_: number, service: { name: string }): string => service.name;

  fpRoute = `/${ROUTES.AUTH}/${ROUTES.FORGOT_PASSWORD}`;

  loginForm: FormGroup;
  /** `long`: the server takes so long that one may want to ask it again. */
  waiting: 'no' | 'short' | 'long' = 'no';
  private asking = new Subscription();
  /** Who used this tab before. Someone else starts on a fresh page. */
  private readonly lastUserId = this.userData.lastUserId;
  /** OAuth/SSO error handed over by AppComponent in the navigation itself
   * (router state), so no shared error bus can race a NavigationStart clear. */
  private navLoginError: string | null = null;
  constructor(
    private fb: FormBuilder,
    private systemConfigDataService: DfSystemConfigDataService,
    private authService: DfAuthService,
    private router: Router,
    private activatedRoute: ActivatedRoute,
    private snackbarService: DfSnackbarService,
    private popupOverlay: PopupOverlayService,
    private userData: DfUserDataService,
    private session: DfSessionService,
    private element: ElementRef<HTMLElement>
  ) {
    this.loginForm = this.fb.group({
      services: [''],
      username: [''],
      email: [''],
      password: ['', [Validators.required]],
    });
    const stateError =
      this.router.getCurrentNavigation()?.extras?.state?.['loginError'] ??
      history.state?.['loginError'];
    if (typeof stateError === 'string' && stateError) {
      this.navLoginError = stateError;
    }
  }

  iconExist = iconExist;
  getIcon = getIcon;

  ngOnInit() {
    if (history.state?.['sessionEnded']) {
      this.alertType = 'info';
      this.showAlert = true;
    }
    if (this.navLoginError) {
      // Decode the error message properly (remove URL encoding)
      this.alertMsg = decodeURIComponent(
        this.navLoginError.replace(/\+/g, ' ')
      );
      this.showAlert = true;
      this.alertType = 'error';
    }

    this.systemConfigDataService.environment$.subscribe(env => {
      this.envloginAttribute = env.authentication.loginAttribute;
      this.setLoginAttribute(env.authentication.loginAttribute);
      this.ldapServices = env.authentication.adldap;
      this.oauthServices = env.authentication.oauth;
      this.samlServices = env.authentication.saml;
    });

    this.loginForm.controls['services'].valueChanges.subscribe(
      (value: string) => {
        if (value) {
          this.setLoginAttribute('username');
        } else {
          this.setLoginAttribute(this.envloginAttribute);
        }
      }
    );
    this.snackbarService.setSnackbarLastEle('', false);
  }

  /** The dialog that led here took the focus with it. */
  ngAfterViewInit(): void {
    if (history.state?.['sessionEnded']) {
      setTimeout(() =>
        this.element.nativeElement.querySelector('input')?.focus()
      );
    }
  }

  setLoginAttribute(attribute: string) {
    this.loginAttribute = attribute;
    if (attribute === 'username') {
      this.loginForm.controls['username'].addValidators(Validators.required);
      this.loginForm.controls['email'].clearValidators();
    } else {
      this.loginForm.controls['email'].addValidators([
        Validators.required,
        Validators.email,
      ]);
      this.loginForm.controls['username'].clearValidators();
    }
    this.loginForm.controls['username'].updateValueAndValidity();
    this.loginForm.controls['email'].updateValueAndValidity();
  }

  /**
   * Build the OAuth/SAML SSO URL, preserving any pending external redirect.
   * When an external redirect URL is stored (e.g. from an MCP OAuth flow),
   * it is appended as a query parameter so the DreamFactory OAuth callback
   * can redirect directly to the external caller after authentication.
   * For normal UI logins (no stored redirect), the URL is returned unchanged.
   */
  getOAuthUrl(servicePath: string): string {
    const base = '/api/v2/' + servicePath;
    const redirectUrl = sessionStorage.getItem(REDIRECT_URL_KEY);
    if (!redirectUrl) {
      return base;
    }
    const separator = base.includes('?') ? '&' : '?';
    return base + separator + 'redirect=' + encodeURIComponent(redirectUrl);
  }

  login() {
    if (this.loginForm.invalid) {
      return;
    }

    const isPasswordTooShort =
      this.loginForm.value.password.length < this.MINIMUM_PASSWORD_LENGTH;
    const credentials: LoginCredentials = {
      password: this.loginForm.value.password,
    };
    if (this.ldapServices.length && this.loginForm.value.services !== '') {
      credentials.service = this.loginForm.value.services;
    }
    if (this.loginAttribute === 'username') {
      credentials.username = credentials.email = this.loginForm.value.username;
    } else {
      credentials.email = this.loginForm.value.email;
    }

    // Asked again: the request without an answer is given up.
    this.asking.unsubscribe();
    this.waiting = 'short';
    this.asking = timer(LONG_MS).subscribe(() => (this.waiting = 'long'));
    this.asking.add(
      this.authService
        .login(credentials)
        .pipe(untilDestroyed(this))
        .subscribe({
          next: user => this.enter(user, isPasswordTooShort),
          error: (error: unknown) => {
            this.answered();
            // Show the server's message as is. Passwords shorter than 16
            // characters still log in, so a 401 means wrong credentials, not
            // a too-short password; a reset prompt here sent people who had
            // only mistyped into the reset flow.
            this.alertMsg = normalizeError(error).message;
            this.alertType = 'error';
            this.showAlert = true;
          },
        })
    );
  }

  private answered(): void {
    this.asking.unsubscribe();
    this.waiting = 'no';
  }

  private enter(
    user: { id?: number } | null | undefined,
    isPasswordTooShort: boolean
  ): void {
    if (this.lastUserId && this.lastUserId !== user?.id) {
      this.session.startOver();
      return;
    }
    this.showAlert = false;
    if (isPasswordTooShort) {
      this.popupOverlay.open({
        message: `Your current password is shorter than recommended (less than ${this.MINIMUM_PASSWORD_LENGTH} characters). For better security, we recommend updating your password to a longer one.`,
        showRemindMeLater: true,
      });
    }
    // Honor a validated internal returnUrl (set by the 401 interceptor
    // redirect or loggedInGuard); anything else goes home.
    const returnUrl = this.activatedRoute.snapshot.queryParams['returnUrl'];
    const entered =
      typeof returnUrl === 'string' &&
      returnUrl.startsWith('/') &&
      !returnUrl.startsWith('//')
        ? this.router.navigateByUrl(returnUrl)
        : this.router.navigate([ROUTES.HOME]);
    // Fetching the first page is part of the wait.
    void entered.finally(() => this.answered());
  }
}
