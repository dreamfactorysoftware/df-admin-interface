import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
  computed,
  inject,
  signal,
} from '@angular/core';
import { NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { Router, RouterLink } from '@angular/router';
import { TranslocoModule } from '@ngneat/transloco';
import { DfErrorDetailComponent } from 'src/app/shared/components/df-error-detail/df-error-detail.component';
import { DfSampleDataService } from 'src/app/shared/sample/df-sample-data.service';
import { AppError, normalizeError } from 'src/app/shared/utilities/app-error';
import { DfImportCsvDialog } from './df-import-csv.component';

/**
 * The ways to the first rows: a database of one's own, sample data, or a table
 * in the open database.
 */
@Component({
  selector: 'df-no-tables',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgIf,
    MatButtonModule,
    RouterLink,
    TranslocoModule,
    DfErrorDetailComponent,
  ],
  template: `
    <ng-container *transloco="let t; scope: 'dataExplorer'">
      <section *ngIf="starter" data-testid="start-data">
        <h2>{{ t('dataExplorer.start.title') }}</h2>
        <p>{{ t('dataExplorer.start.text') }}</p>
        <div class="buttons">
          <a
            mat-flat-button
            color="primary"
            routerLink="/api-connections/api-types/database/create"
            >{{ t('dataExplorer.createDatabase') }}</a
          >
          <button
            mat-stroked-button
            type="button"
            data-testid="start-sample"
            [disabled]="!!step()"
            (click)="createSample()">
            {{ 'home.sampleCreate' | transloco }}
          </button>
        </div>
        <p role="status">
          {{
            step()
              ? ('home.sampleStep.' + step() | transloco)
              : ('home.sampleWhat' | transloco)
          }}
        </p>
        <div *ngIf="error() as e" role="alert">
          <p>{{ 'home.sampleFailed' | transloco }}</p>
          <df-error-detail [error]="e"></df-error-detail>
        </div>
      </section>
      <section *ngIf="service" data-testid="no-tables">
        <h2>
          {{ t('dataExplorer.start.empty', { name: label || service }) }}
        </h2>
        <div class="buttons">
          <button
            mat-stroked-button
            type="button"
            data-testid="start-import"
            (click)="importCsv()">
            {{ t('dataExplorer.import.button') }}
          </button>
          <a
            mat-stroked-button
            [routerLink]="['/admin-settings/schema', service, 'create']"
            >{{ t('dataExplorer.start.createTable') }}</a
          >
        </div>
      </section>
    </ng-container>
  `,
  styles: [
    `
      section + section {
        margin-top: var(--df-space-6);
        padding-top: var(--df-space-6);
        border-top: 1px solid var(--df-border);
      }
      h2 {
        margin: 0 0 var(--df-space-3);
        font-size: var(--df-font-size-xl);
        overflow-wrap: anywhere;
      }
      p {
        margin: 0;
        color: var(--df-text-2);
      }
      .buttons {
        display: flex;
        flex-wrap: wrap;
        gap: var(--df-space-3);
        margin: var(--df-space-4) 0;
      }
    `,
  ],
})
export class DfNoTablesComponent {
  /** The open database; without one there is no table to add. */
  @Input() service = '';
  @Input() label = '';
  /** Nobody has connected a database yet. */
  @Input() starter = false;
  /** The table made from a file. */
  @Output() imported = new EventEmitter<string>();

  private sample = inject(DfSampleDataService);
  private router = inject(Router);
  private importer = inject(DfImportCsvDialog);

  readonly step = computed(() => this.sample.step());
  readonly error = signal<AppError | null>(null);

  createSample(): void {
    if (this.step()) return;
    const from = this.router.url;
    this.error.set(null);
    this.sample.create().subscribe({
      next: ({ name }) => {
        // Someone who went on elsewhere meanwhile stays there.
        if (this.router.url !== from) return;
        void this.router.navigate(['/api-connections/data-explorer'], {
          queryParams: { service: name, table: 'claims' },
        });
      },
      error: error => this.error.set(normalizeError(error)),
    });
  }

  importCsv(): void {
    this.importer
      .open({ service: this.service, label: this.label || this.service })
      .subscribe(table => {
        if (table) this.imported.emit(table);
      });
  }
}
