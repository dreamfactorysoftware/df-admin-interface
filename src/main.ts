import { AppComponent } from './app/app.component';
import { provideAnimations } from '@angular/platform-browser/animations';
import { routes } from './app/routes';
import { BrowserModule, bootstrapApplication } from '@angular/platform-browser';
import {
  MAT_DIALOG_DEFAULT_OPTIONS,
  MatDialogConfig,
} from '@angular/material/dialog';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { DfSystemConfigDataService } from './app/shared/services/df-system-config-data.service';
import { DfLicenseInitializerService } from './app/shared/services/df-license-initializer.service';
import {
  APP_INITIALIZER,
  ErrorHandler,
  importProvidersFrom,
  isDevMode,
} from '@angular/core';
import { ChunkErrorHandler } from './app/shared/services/chunk-error.handler';
import {
  RouteReuseStrategy,
  Router,
  provideRouter,
  withHashLocation,
} from '@angular/router';
import { RecordRouteStrategy } from './app/shared/services/record-route.strategy';
import { sessionTokenInterceptor } from './app/shared/interceptors/session-token.interceptor';
import { loadingInterceptor } from './app/shared/interceptors/loading.interceptor';
import { caseInterceptor } from './app/shared/interceptors/case.interceptor';
import { changeIdInterceptor } from './app/shared/interceptors/change-id.interceptor';
import { TranslocoBundleLoader } from './transloco-bundle-loader';
import {
  TranslocoService,
  provideTransloco,
  provideTranslocoTranspiler,
} from '@ngneat/transloco';
import { DfHoleTranspiler } from './hole-transpiler';
import { errorInterceptor } from './app/shared/interceptors/error.interceptor';
import { consoleMarkInterceptor } from './app/shared/interceptors/console-mark.interceptor';
import { paidReadsInterceptor } from './app/shared/interceptors/paid-reads.interceptor';
import { sharedReadInterceptor } from './app/shared/interceptors/shared-read.interceptor';
import { MatDialogModule } from '@angular/material/dialog';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { SUPPORTED_LANGUAGES } from './app/shared/constants/languages';
import { detectUserLanguage } from './app/shared/utilities/language';
import { DfIconRegistryService } from './app/shared/icons';
import { setupInterceptor } from './app/shared/setup/setup.interceptor';
import { DfTrialService } from './app/shared/services/df-trial.service';
import { trialLockFromError } from './app/shared/utilities/trial';
import { focusInvalidOnSubmit } from './app/shared/utilities/invalid-fields';
import { focusTitleAfterNavigation } from './app/shared/utilities/focus-title';
import { trackPageEntry } from './app/shared/guards/unsaved-changes.guard';
import { toastOff } from './app/shared/utilities/http-contexts';
import { waitForServer } from './app/shared/utilities/wait-for-server';
import { catchError, of, retry, throwError } from 'rxjs';

function initEnvironment(
  systemConfigService: DfSystemConfigDataService,
  trialService: DfTrialService
) {
  return () =>
    systemConfigService.fetchEnvironmentData(toastOff()).pipe(
      // Without an answer there is no page yet: index.html says so, and this
      // asks again until there is one. A locked trial is an answer.
      retry({
        delay: err =>
          trialLockFromError(err) || trialService.isLocked
            ? throwError(() => err)
            : waitForServer(document),
      }),
      catchError(err => {
        // A locked trial instance answers 402 TRIAL_EXPIRED / 403
        // TRIAL_TOKEN_INVALID here (design addendum 5). errorInterceptor has
        // already recorded the lock; resolve so the shell boots and shows the
        // trial-expired page instead of a blank app.
        const lock = trialLockFromError(err);
        if (lock) trialService.markLocked(lock.reason, lock.context);
        return of(null);
      })
    );
}

/** The words of the shell, so no page starts with empty labels. */
function initTexts(transloco: TranslocoService) {
  return () =>
    transloco.load(transloco.getActiveLang()).pipe(catchError(() => of(null)));
}

function initLicenseCheck(licenseInitializer: DfLicenseInitializerService) {
  return () => licenseInitializer.initializeLicenseCheck();
}

focusInvalidOnSubmit(document);

bootstrapApplication(AppComponent, {
  providers: [
    importProvidersFrom(BrowserModule, MatDialogModule, MatSnackBarModule),
    // Self-heal stale lazy chunks after a rebuild/deploy (reload once).
    { provide: ErrorHandler, useClass: ChunkErrorHandler },
    {
      provide: APP_INITIALIZER,
      // Constructing it registers the icons.
      useFactory: (icons: DfIconRegistryService) => () => !!icons,
      deps: [DfIconRegistryService],
      multi: true,
    },
    {
      provide: APP_INITIALIZER,
      useFactory: initEnvironment,
      deps: [DfSystemConfigDataService, DfTrialService],
      multi: true,
    },
    {
      provide: APP_INITIALIZER,
      useFactory: initLicenseCheck,
      deps: [DfLicenseInitializerService],
      multi: true,
    },
    {
      provide: APP_INITIALIZER,
      useFactory: initTexts,
      deps: [TranslocoService],
      multi: true,
    },
    provideAnimations(),
    {
      // Whoever types at once must not have the cursor moved back to the first
      // field when the dialog has finished opening.
      provide: MAT_DIALOG_DEFAULT_OPTIONS,
      useFactory: () =>
        Object.assign(new MatDialogConfig(), {
          delayFocusTrap: false,
          // design: the one place that keeps every dialog inside the window
          maxWidth: 'calc(100vw - 2 * var(--df-page-edge))',
        }),
    },
    provideHttpClient(
      // errorInterceptor comes after all that change something: it sees errors first on unwind, so
      // every component-level catchError downstream receives a normalized
      // AppError. Success toasts (formerly snackbarInterceptor) live in
      // errorInterceptor's success tap.
      withInterceptors([
        paidReadsInterceptor,
        caseInterceptor,
        loadingInterceptor,
        setupInterceptor,
        sessionTokenInterceptor,
        errorInterceptor,
        changeIdInterceptor,
        sharedReadInterceptor,
        // Sees only what goes to the server, not an answer that is shared.
        consoleMarkInterceptor,
      ])
    ),
    provideRouter(routes, withHashLocation()),
    { provide: RouteReuseStrategy, useClass: RecordRouteStrategy },
    provideTransloco({
      config: {
        availableLangs: SUPPORTED_LANGUAGES.map(lang => lang.code),
        defaultLang: detectUserLanguage(),
        reRenderOnLangChange: true,
        prodMode: !isDevMode(),
      },
      loader: TranslocoBundleLoader,
    }),
    isDevMode() ? provideTranslocoTranspiler(DfHoleTranspiler) : [],
  ],
})
  .then(app => {
    const router = app.injector.get(Router);
    focusTitleAfterNavigation(router, document);
    trackPageEntry(router);
  })
  .catch(err => console.error(err));
