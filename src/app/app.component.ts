import { Component, HostListener, OnInit } from '@angular/core';
import { DfLoadingSpinnerService } from './shared/services/df-loading-spinner.service';
import { AsyncPipe, Location, NgIf } from '@angular/common';
import {
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationStart,
  Router,
  RouterOutlet,
} from '@angular/router';
import { DfShellComponent } from './shared/shell/df-shell.component';
import { DfEngagementBannerComponent } from './shared/components/df-engagement-banner/df-engagement-banner.component';
import { DfTrialBannerComponent } from './shared/components/df-trial-banner/df-trial-banner.component';
import { DfLicenseCheckService } from './shared/services/df-license-check.service';
import { DfTrialService } from './shared/services/df-trial.service';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { AuthService } from './shared/services/auth.service';
import { LoggingService } from './shared/services/logging.service';
import { LoginResponse } from './shared/types/auth.types';
import { ROUTES } from './shared/types/routes';
import { IntercomService } from './shared/services/intercom.service';
import { DfUserDataService } from './shared/services/df-user-data.service';
import { DfLineService } from './shared/shell/df-line.service';
import { IntentPreloadingStrategy } from './shared/services/intent-preloading.strategy';
import { DfErrorService } from './shared/services/df-error.service';
import { DfSessionService } from './shared/services/df-session.service';
import { DfSnackbarService } from './shared/services/df-snackbar.service';
import { DfThemeService } from './shared/services/df-theme.service';
import {
  isChunkLoadError,
  reloadOnce,
} from './shared/services/chunk-error.handler';
import { normalizeError } from './shared/utilities/app-error';
import { AppUpdateService } from './shared/services/app-update.service';
import { TranslocoPipe } from '@ngneat/transloco';
import { distinctUntilChanged, filter, map, startWith, take } from 'rxjs';
import { isKeyLink } from './shared/utilities/key-link-page';
import { saveFormInView } from './shared/components/df-shortcuts/save-shortcut';

@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-root',
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.scss'],
  standalone: true,
  imports: [
    DfShellComponent,
    DfEngagementBannerComponent,
    DfTrialBannerComponent,
    RouterOutlet,
    NgIf,
    AsyncPipe,
    TranslocoPipe,
  ],
})
export class AppComponent implements OnInit {
  title = 'df-admin-interface';
  activeSpinner$ = this.loadingSpinnerService.active;
  user$ = this.dfUserDataService.userData$;
  licenseCheck$ = this.licenseCheckService.licenseCheck$;
  /**
   * True once the instance answered 402 TRIAL_EXPIRED / 403 TRIAL_TOKEN_INVALID
   * (or environment reports a locked status). The shell drops its
   * frame exactly like the license disableUi branch.
   */
  trialLocked$ = this.trialService.expired$;

  /** The page of a link that shows a key: nothing around it, and nothing else
   *  is told where this browser is. */
  bare$ = this.router.events.pipe(
    filter(event => event instanceof NavigationEnd),
    map(() => this.router.url),
    startWith(this.location.path()),
    map(url => isKeyLink(url)),
    distinctUntilChanged()
  );

  constructor(
    private loadingSpinnerService: DfLoadingSpinnerService,
    private licenseCheckService: DfLicenseCheckService,
    private trialService: DfTrialService,
    private authService: AuthService,
    private router: Router,
    private loggingService: LoggingService,
    private intercomService: IntercomService,
    private dfUserDataService: DfUserDataService,
    private line: DfLineService,
    private appUpdate: AppUpdateService,
    private preloading: IntentPreloadingStrategy,
    private errorService: DfErrorService,
    private snackbar: DfSnackbarService,
    private session: DfSessionService,
    private location: Location,
    // Sets the theme, also on pages that show no theme control.
    _theme: DfThemeService
  ) {}

  /**
   * Ctrl/Cmd-K goes to the line on top and Ctrl/Cmd-S saves the form in view, from
   * wherever the focus is. Not on the login screen: there is nothing to find
   * or to save.
   */
  @HostListener('document:keydown', ['$event'])
  onGlobalKeydown(event: KeyboardEvent): void {
    if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) {
      return;
    }
    const key = event.key.toLowerCase();
    if ((key !== 'k' && key !== 's') || !this.authService.isAuthenticated()) {
      return;
    }
    if (key === 'k') {
      event.preventDefault();
      this.line.open();
      return;
    }
    if (event.repeat) {
      event.preventDefault();
      return;
    }
    const result = saveFormInView();
    if (result !== 'none') event.preventDefault();
    // What was said before is not about this attempt.
    if (result === 'saved') this.snackbar.dismiss();
    if (result === 'unchanged') {
      this.snackbar.openSnackBar('shell.noChanges', 'info');
    }
  }

  /** Past the navigation, to the page itself. */
  skip(): void {
    document.getElementById('main')?.focus();
  }

  ngOnInit() {
    this.loggingService.log('AppComponent initialized');
    this.appUpdate.start();
    this.preloading.start(this.router);
    // Links to a key have nothing to sign in to, and stay where they are.
    if (!isKeyLink(this.location.path())) {
      this.handleAuthentication();
    }
    this.watchRouteLoading();
    this.showLoadError();
    this.session.start();

    // Initialize Intercom after authentication
    this.bare$
      .pipe(
        filter(bare => !bare),
        take(1),
        untilDestroyed(this)
      )
      .subscribe(() => this.initializeIntercom());

    // Watch for user data changes to update Intercom
    this.dfUserDataService.userData$
      .pipe(untilDestroyed(this))
      .subscribe(userData => {
        if (userData) {
          this.preloading.whenIdle(this.router);
          // Update Intercom with new user data
          this.intercomService.updateUser(userData);
        } else {
          // User logged out, shutdown Intercom
          this.intercomService.shutdownIntercom();
        }
      });

    // Monitor license check changes and redirect when disable_ui is true
    this.licenseCheck$.pipe(untilDestroyed(this)).subscribe(licenseCheck => {
      if (licenseCheck?.disableUi === 'true') {
        // Force navigation to license-expired page
        if (!this.router.url.includes(ROUTES.LICENSE_EXPIRED)) {
          this.router.navigate([ROUTES.LICENSE_EXPIRED]);
        }
      }
    });

    // Docker trial lockout (402 TRIAL_EXPIRED / 403 TRIAL_TOKEN_INVALID):
    // errorInterceptor and trialGuard already route there; this covers the
    // fresh-load case where the lock was recorded during APP_INITIALIZER,
    // before the router had anything to navigate.
    this.trialLocked$.pipe(untilDestroyed(this)).subscribe(locked => {
      if (locked && !this.router.url.includes(ROUTES.TRIAL_EXPIRED)) {
        this.router.navigate([ROUTES.TRIAL_EXPIRED]);
      }
    });
  }

  /**
   * A page that cannot load leaves the person on the one before, with a toast.
   * A link opened directly has none, so the error takes the page's place under
   * the same address.
   */
  private showLoadError() {
    this.router.events.pipe(untilDestroyed(this)).subscribe(event => {
      if (!(event instanceof NavigationError)) return;
      const { url } = event;
      // Files of an older version: load the new ones, and the page asked for.
      if (
        isChunkLoadError(event.error) &&
        reloadOnce(() => this.location.go(url))
      ) {
        return;
      }
      const onError = this.router.url === `/${ROUTES.ERROR}`;
      if (this.router.navigated && !onError) return;
      const error = normalizeError(event.error);
      const state = { appError: error, retryUrl: url };
      const missing = error.status === 404;
      if (!onError && !missing) this.errorService.error = error;
      void Promise.resolve(
        onError ||
          this.router.navigateByUrl(
            missing ? '/not-found' : `/${ROUTES.ERROR}`,
            { skipLocationChange: true, state }
          )
      ).then(() => {
        this.location.replaceState(url, '', state);
        if (!onError) this.snackbar.dismiss();
      });
    });
  }

  private watchRouteLoading() {
    this.router.events
      .pipe(
        filter(
          event =>
            event instanceof NavigationStart ||
            event instanceof NavigationEnd ||
            event instanceof NavigationCancel ||
            event instanceof NavigationError
        ),
        untilDestroyed(this)
      )
      .subscribe(event => {
        if (event instanceof NavigationStart) {
          this.loadingSpinnerService.active = true;
          return;
        }
        this.loadingSpinnerService.active = false;
      });
  }

  private handleAuthentication() {
    this.loggingService.log('Handling authentication');

    const fullUrl = window.location.href;

    const jwtMatch = fullUrl.match(/[?&]jwt=([^&#]*)/);
    const jwt = jwtMatch ? jwtMatch[1] : null;

    const errorMatch = fullUrl.match(/[?&]error=([^&#]*)/);
    const error = errorMatch ? decodeURIComponent(errorMatch[1]) : null;
    const sessionTokenMatch = fullUrl.match(/[?&]session_token=([^&#]*)/);
    const sessionToken = sessionTokenMatch ? sessionTokenMatch[1] : null;

    if (error) {
      this.loggingService.log(`OAuth error found: ${error}`);

      // Carry the error in the navigation itself. A shared error bus would
      // race the NavigationStart clearing in DfErrorService: this navigation
      // starts before DfLoginComponent subscribes, wiping the error.
      this.router.navigate(['/auth/login'], {
        state: { loginError: error },
      });
      return;
    } else if (jwt) {
      this.loggingService.log('JWT found in URL');
      this.authService.loginWithJwt(jwt).subscribe(
        (user: LoginResponse) => {
          const isAuthenticated = !!(user.session_token || user.sessionToken);
          this.loggingService.log(
            `Login successful for user: ${
              isAuthenticated ? 'Authenticated' : 'Unknown'
            }`
          );
          window.location.href = '/dreamfactory/dist/#/home'; // Use window.location.href for hash-based routing
        },
        error => {
          this.loggingService.log(`Login failed: ${JSON.stringify(error)}`);
          window.location.href = '/dreamfactory/dist/#/auth/login';
        }
      );
    } else if (sessionToken) {
      this.loggingService.log(`Session token found in URL`);
      this.authService.loginWithJwt(sessionToken).subscribe(
        (user: LoginResponse) => {
          const isAuthenticated = !!(user.session_token || user.sessionToken);
          this.loggingService.log(
            `OAuth login successful: ${
              isAuthenticated ? 'Authenticated' : 'Unknown'
            }`
          );
          window.location.href = '/#/home';
        },
        (error: unknown) => {
          this.loggingService.log(
            `OAuth login failed: ${JSON.stringify(error)}`
          );
          window.location.href = '/#/auth/login';
        }
      );
    } else {
      this.loggingService.log('No JWT or session token found in URL');
      if (!this.authService.isAuthenticated()) {
        this.loggingService.log(
          'User not logged in, redirecting to login page'
        );
      } else {
        this.loggingService.log('User is already logged in');
        window.location.href = '/dreamfactory/dist/#/home';
      }
    }
  }

  private async initializeIntercom(): Promise<void> {
    try {
      // Wait a bit for authentication and environment data to complete
      setTimeout(async () => {
        // Ensure environment data is loaded
        await this.intercomService.initializeIntercom();
      }, 2000); // Increased delay to ensure environment data is loaded
    } catch (error) {
      this.loggingService.log(`Failed to initialize Intercom: ${error}`);
    }
  }
}
