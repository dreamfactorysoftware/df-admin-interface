import { Component, ViewChild } from '@angular/core';
import { DfManageLimitsTableComponent } from './df-manage-limits-table.component';
import { faArrowsRotate } from 'src/app/shared/icons';
import { TranslocoPipe } from '@ngneat/transloco';
import { NgIf } from '@angular/common';
import { FontAwesomeModule } from 'src/app/shared/icons';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute } from '@angular/router';
import { DfPaywallComponent } from 'src/app/shared/components/df-paywall/df-paywall.component';
import { UntilDestroy } from '@ngneat/until-destroy';

@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-manage-limits',
  templateUrl: './df-manage-limits.component.html',
  standalone: true,
  imports: [
    DfManageLimitsTableComponent,
    TranslocoPipe,
    FontAwesomeModule,
    NgIf,
    MatButtonModule,
    DfPaywallComponent,
  ],
})
export class DfManageLimitsComponent {
  faArrowsRotate = faArrowsRotate;
  @ViewChild(DfManageLimitsTableComponent)
  manageLimitsTableComponent!: DfManageLimitsTableComponent;
  paywall = false;
  constructor(private activatedRoute: ActivatedRoute) {
    this.activatedRoute.data.subscribe(({ data }) => {
      if (data === 'paywall') {
        this.paywall = true;
      }
    });
  }

  refreshTable() {
    this.manageLimitsTableComponent.refreshTable();
  }
}
