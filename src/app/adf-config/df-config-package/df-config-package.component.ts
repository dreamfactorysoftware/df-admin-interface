import { NgFor, NgIf } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Component } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe } from '@ngneat/transloco';
import { finalize } from 'rxjs';
import { DfAlertComponent } from 'src/app/shared/components/df-alert/df-alert.component';
import { DfDisclosureComponent } from 'src/app/shared/components/df-disclosure/df-disclosure.component';
import { URLS } from 'src/app/shared/constants/urls';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { readAsText, saveRawAsFile } from 'src/app/shared/utilities/file';
import {
  VERBATIM_KEYS,
  toastOff,
} from 'src/app/shared/utilities/http-contexts';

type Counts = Record<'services' | 'roles' | 'apps', number>;

interface ImportResult {
  created: Counts;
  updated: Counts;
  skipped: Counts;
  errors: string[];
}

@Component({
  selector: 'df-config-package',
  standalone: true,
  imports: [
    DfAlertComponent,
    DfDisclosureComponent,
    FormsModule,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    NgFor,
    NgIf,
    TranslocoPipe,
  ],
  templateUrl: './df-config-package.component.html',
  styleUrls: ['./df-config-package.component.scss'],
})
export class DfConfigPackageComponent {
  readonly kinds = ['services', 'roles', 'apps'] as const;
  readonly outcomes = ['created', 'updated', 'skipped'] as const;

  exportedJson = '';
  importJson = '';
  overwrite = false;
  loading = false;
  exportError = '';
  importError = '';
  result: ImportResult | null = null;

  constructor(private http: HttpClient) {}

  exportConfig(): void {
    if (this.loading) return;
    this.loading = true;
    this.exportError = '';
    this.http
      .get<unknown>(URLS.CONFIG_PACKAGE, {
        // The file holds the keys as the server writes them.
        context: toastOff().set(VERBATIM_KEYS, true),
      })
      .pipe(finalize(() => (this.loading = false)))
      .subscribe({
        next: manifest => {
          this.exportedJson = JSON.stringify(manifest, null, 2);
          this.downloadExport();
        },
        error: err => (this.exportError = normalizeError(err).message),
      });
  }

  importConfig(): void {
    if (this.loading) return;
    this.importError = '';
    this.result = null;
    if (!this.importJson.trim()) {
      this.importError = 'configPackage.nothing';
      return;
    }
    let manifest: unknown;
    try {
      manifest = JSON.parse(this.importJson);
    } catch {
      this.importError = 'configPackage.notJson';
      return;
    }

    this.loading = true;
    const params = new HttpParams().set('overwrite', String(this.overwrite));
    this.http
      .post<ImportResult>(
        URLS.CONFIG_PACKAGE,
        { manifest },
        { params, context: toastOff() }
      )
      .pipe(finalize(() => (this.loading = false)))
      .subscribe({
        next: result => (this.result = result),
        error: err => (this.importError = normalizeError(err).message),
      });
  }

  useExportForImport(): void {
    this.importJson = this.exportedJson;
  }

  readFile(input: HTMLInputElement): void {
    const file = input.files?.[0];
    if (!file) return;
    readAsText(file).subscribe(text => (this.importJson = text));
    // The same file can be chosen again after it was edited.
    input.value = '';
  }

  private downloadExport(): void {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    saveRawAsFile(
      this.exportedJson,
      `dreamfactory-config-${timestamp}.json`,
      'json'
    );
  }
}
