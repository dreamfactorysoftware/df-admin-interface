import { Component, ElementRef, ViewChild, Input, OnInit } from '@angular/core';
import { AsyncPipe, NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { map } from 'rxjs';
import { TranslocoPipe } from '@ngneat/transloco';
import { showBooking } from '../../utilities/calendly';
import { DfUserDataService } from '../../services/df-user-data.service';
import { DfSystemConfigDataService } from '../../services/df-system-config-data.service';
import { DfPaywallService } from '../../services/df-paywall.service';
import { DfTrialService } from '../../services/df-trial.service';
import { TRIAL_PORTAL_URL } from '../../types/trial';

/** What each locked page does, by the name its page passes in. That name is
 *  also what a hit is counted under, and is not shown: keep it. */
const FEATURES: Record<string, string> = {
  Limits: 'limits',
  Scheduler: 'scheduler',
  Reporting: 'reporting',
  Compliance: 'compliance',
  AAuth: 'aauth',
  Services: 'services',
  'Event Scripts': 'eventScripts',
  'Data Masking': 'dataMasking',
};

let made = 0;

/** What stands in place of a feature this server does not include: a trial to
 *  try it, or somebody to talk to. Neither address is contacted before its
 *  button is pressed. */
@Component({
  selector: 'df-paywall',
  templateUrl: './df-paywall.component.html',
  styleUrls: ['./df-paywall.component.scss'],
  standalone: true,
  imports: [AsyncPipe, NgIf, MatButtonModule, TranslocoPipe],
})
export class DfPaywallComponent implements OnInit {
  @ViewChild('calendlyWidget') calendlyWidget: ElementRef<HTMLElement>;
  @Input() serviceName: string;

  readonly trialUrl = TRIAL_PORTAL_URL;
  /** A server that is or was a trial already had its 30 days. */
  readonly offersTrial$ = this.trialService.trial$.pipe(map(trial => !trial));
  /** Phone, mail and the calendar are shown. */
  talking = false;
  private booked = false;
  readonly contactId = `paywall-contact-${++made}`;
  readonly noteId = `paywall-note-${made}`;

  constructor(
    private userDataService: DfUserDataService,
    private systemConfigService: DfSystemConfigDataService,
    private dfPaywallService: DfPaywallService,
    private trialService: DfTrialService
  ) {}

  /** Any other name is the label of a service type. */
  get featureKey(): string {
    if (!this.serviceName || this.serviceName.startsWith('Unable to')) {
      return '';
    }
    return `paywall.features.${FEATURES[this.serviceName] ?? 'serviceType'}`;
  }

  ngOnInit(): void {
    const user = this.userDataService.userData;
    const email = user?.email;
    const ip = this.systemConfigService?.environment?.client?.ipAddress;
    const serviceName = this.serviceName;

    this.dfPaywallService.trackPaywallHit(email, ip, serviceName);
  }

  talk(): void {
    this.talking = !this.talking;
    if (!this.talking || this.booked) return;
    this.booked = true;
    const calendar = this.calendlyWidget.nativeElement;
    // Without an answer it is hidden, and the next press asks again.
    void showBooking(calendar).then(() => (this.booked = !calendar.hidden));
  }
}
