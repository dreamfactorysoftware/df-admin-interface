import { inject } from '@angular/core';
import { ResolveFn } from '@angular/router';
import { TranslocoService } from '@ngneat/transloco';
import { catchError, map, of, switchMap } from 'rxjs';
import { DfPaywallService } from 'src/app/shared/services/df-paywall.service';

/**
 * 'paywall' when this instance has no security_baseline system resource
 * (the df-masking package is not there), on any license, like Rate
 * Limiting, Scheduler and Reporting; otherwise 'ok'.
 */
export const complianceResolver: ResolveFn<'paywall' | 'ok'> = () => {
  const transloco = inject(TranslocoService);
  const paywall = inject(DfPaywallService);
  // The page shares its sentences about masking with Data Masking.
  return transloco.load(`dataMasking/${transloco.getActiveLang()}`).pipe(
    catchError(() => of(null)),
    switchMap(() => paywall.activatePaywall('security_baseline')),
    map(missing => (missing ? 'paywall' : 'ok'))
  );
};
