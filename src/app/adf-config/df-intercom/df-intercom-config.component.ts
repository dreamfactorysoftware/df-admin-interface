import { NgIf } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { TranslocoPipe } from '@ngneat/transloco';
import { finalize } from 'rxjs';
import { DfIntercomConfigService } from './df-intercom-config.service';
import { DfSnackbarService } from '../../shared/services/df-snackbar.service';
import { IntercomService } from '../../shared/services/intercom.service';

@Component({
  selector: 'df-intercom-config',
  templateUrl: './df-intercom-config.component.html',
  styleUrls: ['./df-intercom-config.component.scss'],
  standalone: true,
  imports: [FormsModule, MatSlideToggleModule, NgIf, TranslocoPipe],
})
export class DfIntercomConfigComponent implements OnInit {
  intercomEnabled = true;
  loading = true;
  saving = false;

  constructor(
    private intercomConfigService: DfIntercomConfigService,
    private snackbarService: DfSnackbarService,
    private intercomService: IntercomService
  ) {}

  ngOnInit(): void {
    // Never fails: without an answer the widget counts as shown.
    this.intercomConfigService.getConfig().subscribe(config => {
      this.intercomEnabled = config.intercomWidget ?? true;
      this.loading = false;
    });
  }

  saveConfig(): void {
    this.saving = true;
    const shown = this.intercomEnabled;
    this.intercomConfigService
      .updateConfig({ intercomWidget: shown })
      .pipe(finalize(() => (this.saving = false)))
      .subscribe({
        next: () => {
          this.snackbarService.openSnackBar('intercom.saved', 'success');
          if (shown) this.intercomService.showIntercom();
          else this.intercomService.hideIntercom();
        },
        // The failed request shows its own message.
        error: () => (this.intercomEnabled = !shown),
      });
  }
}
