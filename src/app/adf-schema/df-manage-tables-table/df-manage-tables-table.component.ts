import { ChangeDetectorRef, Component, ViewChild, inject } from '@angular/core';
import { NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoModule } from '@ngneat/transloco';
import { DfDatabaseProblemComponent } from 'src/app/adf-data-explorer/df-database-problem.component';
import { DfImportCsvDialog } from 'src/app/adf-data-explorer/df-import-csv.component';
import { DfTablesListComponent } from './df-tables-list.component';

/** The tables of one database. */
@Component({
  selector: 'df-manage-tables-table',
  standalone: true,
  imports: [
    NgIf,
    MatButtonModule,
    TranslocoModule,
    DfDatabaseProblemComponent,
    DfTablesListComponent,
  ],
  template: `
    <ng-container *transloco="let t; scope: 'dataExplorer'">
      <df-database-problem
        *ngIf="list?.tableState === 'error' && list?.tableError as error"
        [error]="error"
        [service]="service"
        [message]="false"></df-database-problem>
      <df-tables-list>
        <button
          *ngIf="list && list.tableState !== 'error'"
          topActions
          mat-stroked-button
          type="button"
          data-testid="tables-import"
          (click)="importCsv()">
          {{ t('dataExplorer.import.button') }}
        </button>
      </df-tables-list>
    </ng-container>
  `,
  styles: [
    `
      df-database-problem {
        display: block;
        margin-bottom: var(--df-gap-item);
      }
    `,
  ],
})
export class DfManageTablesTableComponent {
  private cdr = inject(ChangeDetectorRef);
  private router = inject(Router);
  private importer = inject(DfImportCsvDialog);
  readonly service: string =
    inject(ActivatedRoute).snapshot?.paramMap.get('name') ?? '';

  list?: DfTablesListComponent;

  @ViewChild(DfTablesListComponent)
  set shownList(list: DfTablesListComponent | undefined) {
    // The list knows whether it failed once it is there.
    if (list === this.list) return;
    void Promise.resolve().then(() => {
      this.list = list;
      this.cdr.markForCheck();
    });
  }

  importCsv(): void {
    this.importer
      .open({ service: this.service, label: this.service })
      .subscribe(table => {
        if (!table) return;
        void this.router.navigate(['/api-connections/data-explorer'], {
          queryParams: { service: this.service, table },
        });
      });
  }
}
