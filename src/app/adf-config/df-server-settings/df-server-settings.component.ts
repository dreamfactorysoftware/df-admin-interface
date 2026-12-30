import { NgFor, NgIf } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelect, MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfServerAddressComponent } from '../../shared/access/df-server-address.component';
import { DfAlertComponent } from '../../shared/components/df-alert/df-alert.component';
import { DfConfirmDialogComponent } from '../../shared/components/df-confirm-dialog/df-confirm-dialog.component';
import { DfEmptyStateComponent } from '../../shared/components/df-empty-state/df-empty-state.component';
import {
  DfServerSettingsService,
  ServerSettingSaved,
} from '../../shared/services/df-server-settings.service';
import { ROUTES } from '../../shared/types/routes';
import { ServerSetting } from '../../shared/types/server-setting';

/** Settings whose values are explained. Others show them as they are. */
const WORDED: Record<string, string[]> = {
  access_status_codes: ['classic', 'standard'],
  key_links: ['on', 'off'],
};

interface SettingRow {
  setting: ServerSetting;
  draft: string;
}

@Component({
  selector: 'df-server-settings',
  templateUrl: './df-server-settings.component.html',
  styleUrls: ['./df-server-settings.component.scss'],
  standalone: true,
  imports: [
    DfAlertComponent,
    DfEmptyStateComponent,
    DfServerAddressComponent,
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatSelectModule,
    NgFor,
    NgIf,
    RouterLink,
    TranslocoPipe,
  ],
})
export class DfServerSettingsComponent implements OnInit {
  rows: SettingRow[] = [];
  loading = true;
  /** The backend has no system/server_setting (older server version). */
  unavailable = false;
  error: string | null = null;
  saved = false;
  /** Saved, but the environment refresh failed: other pages may be stale. */
  stale = false;
  systemInfoLink = `/${ROUTES.SYSTEM_SETTINGS}/${ROUTES.CONFIG}/${ROUTES.SYSTEM_INFO}`;

  constructor(
    private service: DfServerSettingsService,
    private dialog: MatDialog
  ) {}

  trackByName = (_: number, row: SettingRow) => row.setting.name;

  ngOnInit() {
    this.service.load().subscribe({
      next: settings => {
        if (settings === null) {
          this.unavailable = true;
        } else {
          this.rows = settings.map(setting => ({
            setting,
            draft: setting.value,
          }));
        }
        this.loading = false;
      },
      error: err => {
        // 403: an admin role saved before this feature existed has no
        // server_setting access yet.
        this.error =
          err?.status === 403
            ? 'serverSettings.forbidden'
            : 'serverSettings.loadError';
        this.loading = false;
      },
    });
  }

  /** Words for a value that says little by itself. */
  named(name: string, value: string): string | null {
    return WORDED[name]?.includes(value)
      ? `serverSettings.values.${name}.${value}`
      : null;
  }

  /** What saving the chosen value does, and for whom. */
  changes({ setting, draft }: SettingRow): string | null {
    return draft !== setting.value && this.named(setting.name, draft)
      ? `serverSettings.changes.${setting.name}.${draft}`
      : null;
  }

  canReset(row: SettingRow): boolean {
    return row.setting.source === 'override';
  }

  save(row: SettingRow, select?: MatSelect) {
    this.clearStatus();
    this.service.update(row.setting.name, row.draft).subscribe({
      next: result => this.applySaved(row, result, select),
      error: () => {
        row.draft = row.setting.value;
        this.error = 'serverSettings.saveError';
      },
    });
  }

  reset(row: SettingRow, select?: MatSelect) {
    this.clearStatus();
    this.dialog
      .open(DfConfirmDialogComponent, {
        data: {
          title: 'serverSettings.resetTitle',
          message: 'serverSettings.resetMessage',
          confirm: 'serverSettings.resetConfirm',
        },
      })
      .afterClosed()
      .subscribe(confirmed => {
        if (!confirmed) return;
        this.service.reset(row.setting.name).subscribe({
          next: result => this.applySaved(row, result, select),
          error: () => (this.error = 'serverSettings.saveError'),
        });
      });
  }

  private clearStatus() {
    this.error = null;
    this.saved = false;
    this.stale = false;
  }

  // The write succeeded whatever happened to the environment refresh, so the
  // row always takes the saved value; `stale` only adds a note.
  private applySaved(
    row: SettingRow,
    result: ServerSettingSaved,
    select?: MatSelect
  ) {
    // The button that was pressed is disabled now.
    select?.focus();
    row.setting = result.setting;
    row.draft = result.setting.value;
    this.saved = true;
    this.stale = !result.environmentRefreshed;
  }
}
