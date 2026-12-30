import { HttpClient } from '@angular/common/http';
import { Component, Injectable, inject } from '@angular/core';
import { NgIf } from '@angular/common';
import {
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoModule } from '@ngneat/transloco';
import { Observable, finalize } from 'rxjs';
import { DF_DIALOG } from 'src/app/shared/constants/dialog';
import { URLS } from 'src/app/shared/constants/urls';
import { DfErrorDetailComponent } from 'src/app/shared/components/df-error-detail/df-error-detail.component';
import { AppError, normalizeError } from 'src/app/shared/utilities/app-error';
import { toastOff } from 'src/app/shared/utilities/http-contexts';

interface Target {
  service: string;
  label: string;
}

/** "Loan tapes (May).csv" makes the table loan_tapes_may. */
export function tableNameFrom(fileName: string): string {
  const name = fileName
    .replace(/\.[^.]*$/, '')
    .normalize('NFKD')
    .replace(/[^\w]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
  return /^\d/.test(name) ? `t_${name}` : name;
}

/** Makes a table from a CSV file. Closes with the name of the table. */
@Component({
  selector: 'df-import-csv',
  standalone: true,
  imports: [
    NgIf,
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    TranslocoModule,
    DfErrorDetailComponent,
  ],
  template: `
    <form
      *transloco="let t; scope: 'dataExplorer'"
      [formGroup]="form"
      (ngSubmit)="start()">
      <h2 mat-dialog-title>
        {{ t('dataExplorer.import.title', { name: data.label }) }}
      </h2>
      <mat-dialog-content>
        <input
          #picker
          hidden
          type="file"
          accept=".csv,text/csv"
          data-testid="import-file"
          (change)="pick(picker.files)" />
        <div class="file">
          <button mat-stroked-button type="button" (click)="picker.click()">
            {{ t('dataExplorer.import.choose') }}
          </button>
          <span role="status">{{
            file?.name ?? t('dataExplorer.import.noFile')
          }}</span>
        </div>
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>{{ t('dataExplorer.import.table') }}</mat-label>
          <input matInput formControlName="table" autocomplete="off" />
          <mat-error>{{ t('dataExplorer.import.tableError') }}</mat-error>
        </mat-form-field>
        <p>{{ t('dataExplorer.import.note') }}</p>
        <div *ngIf="error" class="error" role="alert">
          <p>
            {{
              exists
                ? t('dataExplorer.import.exists')
                : (error.message | transloco)
            }}<i class="df-square no" aria-hidden="true"></i>
          </p>
          <df-error-detail *ngIf="!exists" [error]="error"></df-error-detail>
        </div>
      </mat-dialog-content>
      <mat-dialog-actions>
        <button
          mat-flat-button
          color="primary"
          type="submit"
          data-testid="import-start"
          [disabled]="busy || !file">
          {{
            busy
              ? t('dataExplorer.import.running')
              : t('dataExplorer.import.start')
          }}
        </button>
        <button mat-button type="button" mat-dialog-close [disabled]="busy">
          {{ 'cancel' | transloco }}
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: [
    `
      .file {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--df-gap-control);
        margin-bottom: var(--df-gap-item);
        overflow-wrap: anywhere;
      }
      p {
        margin: var(--df-gap-control) 0 0;
        color: var(--df-text-2);
      }
      .error p {
        color: var(--df-text);
        overflow-wrap: anywhere;
      }
    `,
  ],
})
export class DfImportCsvComponent {
  data: Target = inject(MAT_DIALOG_DATA);
  private http = inject(HttpClient);
  private ref: MatDialogRef<DfImportCsvComponent, string> =
    inject(MatDialogRef);

  form = new FormGroup({
    table: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/^[A-Za-z_]\w*$/)],
    }),
  });
  file: File | null = null;
  busy = false;
  error: AppError | null = null;
  /** The server adds nothing to a table that is there already. */
  exists = false;

  pick(files: FileList | null): void {
    const file = files?.[0];
    if (!file) return;
    this.file = file;
    this.error = null;
    const { table } = this.form.controls;
    if (!table.dirty) table.setValue(tableNameFrom(file.name));
  }

  start(): void {
    this.form.markAllAsTouched();
    if (!this.file || this.busy || this.form.invalid) return;
    const table = this.form.getRawValue().table;
    const body = new FormData();
    body.append('file', this.file, this.file.name);
    this.busy = true;
    this.ref.disableClose = true;
    this.error = null;
    this.http
      .post(`${URLS.SYSTEM}/import`, body, {
        params: { service: this.data.service, resource: table },
        context: toastOff(),
      })
      .pipe(
        finalize(() => {
          this.busy = false;
          this.ref.disableClose = false;
        })
      )
      .subscribe({
        next: () => this.ref.close(table),
        error: (error: unknown) => {
          this.error = normalizeError(error);
          this.exists = /existing DB table/i.test(this.error.message);
        },
      });
  }
}

@Injectable({ providedIn: 'root' })
export class DfImportCsvDialog {
  private dialog = inject(MatDialog);

  /** The name of the new table, or undefined when there is none. */
  open(target: Target): Observable<string | undefined> {
    return this.dialog
      .open<DfImportCsvComponent, Target, string>(DfImportCsvComponent, {
        data: target,
        ...DF_DIALOG.small,
      })
      .afterClosed();
  }
}
