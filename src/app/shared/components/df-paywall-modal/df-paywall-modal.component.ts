import { Component, Inject } from '@angular/core';
import { MatDialogModule, MAT_DIALOG_DATA } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfPaywallComponent } from '../df-paywall/df-paywall.component';

/** The paywall for a service type picked in the create flow. The page inside
 *  reports the hit. */
@Component({
  selector: 'df-paywall-modal',
  templateUrl: './df-paywall-modal.component.html',
  styleUrls: ['./df-paywall-modal.component.scss'],
  standalone: true,
  imports: [
    MatDialogModule,
    MatButtonModule,
    DfPaywallComponent,
    TranslocoPipe,
  ],
})
export class DfPaywallModalComponent {
  constructor(@Inject(MAT_DIALOG_DATA) public data: { serviceName: string }) {}
}
