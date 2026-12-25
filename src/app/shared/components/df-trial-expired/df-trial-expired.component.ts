import { Component } from '@angular/core';
import { AsyncPipe, DatePipe, NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoModule } from '@ngneat/transloco';
import { Observable, combineLatest, map } from 'rxjs';
import { DfTrialService } from '../../services/df-trial.service';
import {
  TRIAL_CONTACT_EMAIL,
  TRIAL_DEMO_URL,
  TRIAL_PORTAL_URL,
  TrialLockReason,
} from '../../types/trial';

export interface TrialExpiredViewModel {
  reason: TrialLockReason;
  titleKey: string;
  leadKey: string;
  invalid: boolean;
  /** TRIAL_REVOKED: deactivated by DreamFactory (remote revocation). */
  revoked: boolean;
  /** ISO date the trial was deactivated (TRIAL_REVOKED only; null when unknown). */
  revokedAt: string | null;
  /** ISO date the trial ended (TRIAL_EXPIRED only; null when unknown). */
  endedAt: string | null;
  trialId: string | null;
  contactEmail: string;
  contactHref: string;
  demoUrl: string;
  portalUrl: string;
}

/** Texts per lock reason, under `trial.` */
const COPY: Record<TrialLockReason, string> = {
  TRIAL_EXPIRED: 'expired',
  TRIAL_REVOKED: 'revoked',
  TRIAL_TOKEN_INVALID: 'invalid',
};

/**
 * The page a self-service Docker trial shows once it is locked (route
 * `trial-expired`). The shell drops sidebar and top bar while
 * DfTrialService.expired$ is true. Works offline: no booking widget, no remote
 * files.
 */
@Component({
  selector: 'df-trial-expired',
  templateUrl: './df-trial-expired.component.html',
  styleUrls: ['./df-trial-expired.component.scss'],
  standalone: true,
  imports: [NgIf, AsyncPipe, DatePipe, MatButtonModule, TranslocoModule],
})
export class DfTrialExpiredComponent {
  vm$: Observable<TrialExpiredViewModel> = combineLatest([
    this.trialService.lock$,
    this.trialService.trial$,
  ]).pipe(
    map(([lock, trial]) => {
      const reason: TrialLockReason = lock?.reason ?? 'TRIAL_EXPIRED';
      const context = lock?.context;
      const contactEmail =
        context?.contact_email || trial?.contactEmail || TRIAL_CONTACT_EMAIL;
      const endedAt =
        reason === 'TRIAL_EXPIRED'
          ? (context?.expired_at ?? trial?.expiresAt ?? null)
          : null;
      return {
        reason,
        titleKey: `trial.${COPY[reason]}.header`,
        leadKey: `trial.${COPY[reason]}.subHeader`,
        invalid: reason === 'TRIAL_TOKEN_INVALID',
        revoked: reason === 'TRIAL_REVOKED',
        revokedAt:
          reason === 'TRIAL_REVOKED' ? (context?.revoked_at ?? null) : null,
        endedAt,
        trialId: context?.trial_id ?? trial?.trialId ?? null,
        contactEmail,
        contactHref: `mailto:${contactEmail}`,
        demoUrl: context?.demo_url || trial?.demoUrl || TRIAL_DEMO_URL,
        portalUrl: context?.portal_url || trial?.portalUrl || TRIAL_PORTAL_URL,
      };
    })
  );

  constructor(private trialService: DfTrialService) {}
}
