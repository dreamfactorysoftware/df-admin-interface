import { Component, inject } from '@angular/core';
import { NgIf } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';
import { DfNoTablesComponent } from 'src/app/adf-data-explorer/df-no-tables.component';
import { Service } from 'src/app/shared/types/service';
import { DfDatabasesListComponent } from './df-databases-list.component';

/** The databases whose tables can be changed. */
@Component({
  selector: 'df-manage-databases-table',
  standalone: true,
  imports: [NgIf, DfNoTablesComponent, DfDatabasesListComponent],
  template: `
    <df-no-tables *ngIf="starter()" [starter]="true"></df-no-tables>
    <df-databases-list></df-databases-list>
  `,
  styles: [
    `
      df-no-tables {
        display: block;
        margin-bottom: var(--df-gap-section);
      }
    `,
  ],
})
export class DfManageDatabasesTableComponent {
  /** Only the databases that came with the installation. */
  readonly starter = toSignal(
    inject(ActivatedRoute).data.pipe(
      map(({ data }) => {
        const services: Service[] | undefined = data?.resource;
        return (
          !!services &&
          !data['__error'] &&
          services.every(service => service.createdById === null)
        );
      })
    ),
    { initialValue: false }
  );
}
