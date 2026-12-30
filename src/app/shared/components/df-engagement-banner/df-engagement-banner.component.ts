import { Component, OnInit } from '@angular/core';
import { NgIf } from '@angular/common';
import { DfSystemConfigDataService } from '../../services/df-system-config-data.service';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { TranslocoModule } from '@ngneat/transloco';
import { trialFromEnvironment } from '../../utilities/trial';
import { DfBannerHeightDirective } from '../df-banner-height.directive';

@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-engagement-banner',
  templateUrl: './df-engagement-banner.component.html',
  styleUrls: ['./df-engagement-banner.component.scss'],
  standalone: true,
  imports: [NgIf, TranslocoModule, DfBannerHeightDirective],
})
export class DfEngagementBannerComponent implements OnInit {
  showBanner = false;
  readonly calendlyUrl =
    'https://calendly.com/dreamfactory-platform/expert-consultation-lab-setup';

  constructor(private systemConfigService: DfSystemConfigDataService) {}

  ngOnInit() {
    this.systemConfigService.environment$
      .pipe(untilDestroyed(this))
      .subscribe(environment => {
        const license = environment.platform?.license?.toUpperCase();
        const isTrial = environment.platform?.isTrial ?? false;
        // Docker trials show <df-trial-banner> instead; never both.
        const hasTrialInfo = trialFromEnvironment(environment) !== null;

        this.showBanner =
          (license === 'OPEN SOURCE' || isTrial) && !hasTrialInfo;
      });
  }
}
