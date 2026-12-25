import { Component } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@ngneat/transloco';

@Component({
  selector: 'df-license-expired',
  templateUrl: './df-license-expired.component.html',
  styleUrls: ['./df-license-expired.component.scss'],
  standalone: true,
  imports: [MatButtonModule, TranslocoPipe],
})
export class DfLicenseExpiredComponent {}
