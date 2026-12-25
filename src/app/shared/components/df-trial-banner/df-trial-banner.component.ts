import { Component } from '@angular/core';
import { AsyncPipe, NgIf } from '@angular/common';
import { TranslocoModule } from '@ngneat/transloco';
import { Observable, combineLatest, map } from 'rxjs';
import { DfTrialService } from '../../services/df-trial.service';
import {
  TRIAL_CONTACT_EMAIL,
  TRIAL_DEMO_URL,
  TrialInfo,
  TrialRemaining,
} from '../../types/trial';
import { DfBannerHeightDirective } from '../df-banner-height.directive';

export interface TrialBannerViewModel {
  trial: TrialInfo;
  remaining: TrialRemaining;
  contactEmail: string;
  contactHref: string;
  demoUrl: string;
  /** trial.units.day | trial.units.days - "1 day" must never read "1 days". */
  daysUnitKey: string;
  hoursUnitKey: string;
  light: 'ok' | 'warn' | 'open';
}

const LIGHT: Record<TrialRemaining['severity'], TrialBannerViewModel['light']> =
  { info: 'ok', warning: 'warn', critical: 'open' };

/**
 * Countdown for self-service Docker trials, before and after sign-in. Takes
 * the place of <df-engagement-banner>, which hides itself on trials.
 *
 * The strip sits in the page flow, so it never covers the shell. Its height is
 * mirrored into --df-trial-banner-height on <html> and the 100% tall shell
 * shrinks by the same amount. Hidden while the instance is locked: then the
 * trial-expired page is the message.
 */
@Component({
  selector: 'df-trial-banner',
  templateUrl: './df-trial-banner.component.html',
  styleUrls: ['./df-trial-banner.component.scss'],
  standalone: true,
  imports: [NgIf, AsyncPipe, TranslocoModule, DfBannerHeightDirective],
})
export class DfTrialBannerComponent {
  vm$: Observable<TrialBannerViewModel | null> = combineLatest([
    this.trialService.trial$,
    this.trialService.remaining$,
    this.trialService.expired$,
  ]).pipe(
    map(([trial, remaining, locked]) => {
      if (!trial || locked || trial.status !== 'active' || !remaining) {
        return null;
      }
      const contactEmail = trial.contactEmail || TRIAL_CONTACT_EMAIL;
      return {
        trial,
        remaining,
        contactEmail,
        contactHref: `mailto:${contactEmail}`,
        demoUrl: trial.demoUrl || TRIAL_DEMO_URL,
        daysUnitKey:
          remaining.days === 1 ? 'trial.units.day' : 'trial.units.days',
        hoursUnitKey:
          remaining.hours === 1 ? 'trial.units.hour' : 'trial.units.hours',
        light: LIGHT[remaining.severity],
      };
    })
  );

  constructor(private trialService: DfTrialService) {}
}
