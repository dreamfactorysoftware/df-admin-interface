import {
  AfterViewInit,
  Component,
  ElementRef,
  ViewChild,
  Input,
  OnInit,
} from '@angular/core';
import { NgIf } from '@angular/common';
import { TranslocoPipe } from '@ngneat/transloco';
import { showBooking } from '../../utilities/calendly';
import { DfUserDataService } from '../../services/df-user-data.service';
import { DfSystemConfigDataService } from '../../services/df-system-config-data.service';
import { DfPaywallService } from '../../services/df-paywall.service';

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

@Component({
  selector: 'df-paywall',
  templateUrl: './df-paywall.component.html',
  styleUrls: ['./df-paywall.component.scss'],
  standalone: true,
  imports: [NgIf, TranslocoPipe],
})
export class DfPaywallComponent implements AfterViewInit, OnInit {
  @ViewChild('calendlyWidget') calendlyWidget: ElementRef;
  @Input() serviceName: string;

  constructor(
    private userDataService: DfUserDataService,
    private systemConfigService: DfSystemConfigDataService,
    private dfPaywallService: DfPaywallService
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

  ngAfterViewInit(): void {
    void showBooking(this.calendlyWidget.nativeElement);
  }
}
