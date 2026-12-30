import { Component, ViewChild } from '@angular/core';
import { DfManageLimitsTableComponent } from './df-manage-limits-table.component';
import { TranslocoPipe } from '@ngneat/transloco';
import { NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute } from '@angular/router';
import { DfPaywallComponent } from 'src/app/shared/components/df-paywall/df-paywall.component';
import { UntilDestroy } from '@ngneat/until-destroy';

@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-manage-limits',
  templateUrl: './df-manage-limits.component.html',
  styles: ['button { margin-left: var(--df-gap-control); }'],
  standalone: true,
  imports: [
    DfManageLimitsTableComponent,
    TranslocoPipe,
    NgIf,
    MatButtonModule,
    DfPaywallComponent,
  ],
})
export class DfManageLimitsComponent {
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
