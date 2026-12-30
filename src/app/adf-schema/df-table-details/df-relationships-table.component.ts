import { Component, Inject } from '@angular/core';
import {
  DfManageTableComponent,
  DfManageTableModules,
  IN_PLACE,
} from '../../shared/components/df-manage-table/df-manage-table.component';
import { RelationshipsRow, TableRelated } from './df-table-details.types';
import { ActivatedRoute, Router } from '@angular/router';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TranslocoService } from '@ngneat/transloco';
import { MatDialog } from '@angular/material/dialog';
import { BASE_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { ROUTES } from 'src/app/shared/types/routes';
import { getFilterQuery } from 'src/app/shared/utilities/filter-queries';
import { UntilDestroy } from '@ngneat/until-destroy';
import { GenericListResponse } from 'src/app/shared/types/generic-http';
@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-relationships-table',
  templateUrl:
    '../../shared/components/df-manage-table/df-manage-table.component.html',
  styleUrls: [
    '../../shared/components/df-manage-table/df-manage-table.component.scss',
  ],
  standalone: true,
  imports: DfManageTableModules,
})
export class DfRelationshipsTableComponent extends DfManageTableComponent<RelationshipsRow> {
  protected override quietCreate = true;
  dbName: string;
  tableName: string;

  constructor(
    @Inject(BASE_SERVICE_TOKEN)
    private crudService: DfBaseCrudService,
    router: Router,
    activatedRoute: ActivatedRoute,
    liveAnnouncer: LiveAnnouncer,
    translateService: TranslocoService,
    dialog: MatDialog
  ) {
    super(router, activatedRoute, liveAnnouncer, translateService, dialog);

    this._activatedRoute.data.subscribe(data => {
      this.tableName =
        data['data'] && data['data'].name ? data['data'].name : '';
    });

    this.dbName = this._activatedRoute.snapshot.params['name'];
  }

  override emptyStateMessage = 'schema.noRelationships';
  override emptyStateActionLabel = 'schema.addRelationship';

  protected override rowLink = (row: RelationshipsRow) => [
    ROUTES.RELATIONSHIPS,
    row.name,
  ];

  override columns = [
    {
      columnDef: 'name',
      header: 'schema.name',
      cell: (row: RelationshipsRow) => row.name,
    },
    {
      columnDef: 'alias',
      header: 'schema.alias',
      cell: (row: RelationshipsRow) => row.alias,
    },
    {
      columnDef: 'type',
      header: 'schema.type',
      cell: (row: RelationshipsRow) =>
        this._translateService.translate(
          `schema.relationships.types.${row.type}`
        ),
    },
    {
      columnDef: 'virtual',
      header: 'schema.virtual',
      cell: (row: RelationshipsRow) =>
        row.isVirtual ? this._translateService.translate('yes') : '',
    },
    {
      columnDef: 'actions',
    },
  ];

  mapDataToTable(data: any): RelationshipsRow[] {
    return data.map((app: TableRelated) => {
      return {
        name: app.name,
        alias: app.alias,
        type: app.type,
        isVirtual: app.isVirtual,
      };
    });
  }

  filterQuery = getFilterQuery();

  override createRow(): void {
    this.router.navigate([ROUTES.RELATIONSHIPS, ROUTES.CREATE], {
      relativeTo: this._activatedRoute,
    });
  }

  override deleteRow(row: RelationshipsRow): void {
    this.crudService
      .delete(`${this.dbName}/_schema/${this.tableName}/_related/${row.name}`, {
        snackbarSuccess: 'schema.relationships.alerts.deleteSuccess',
      })
      .subscribe(() => this.refreshTable());
  }

  refreshTable(): void {
    this.read(() =>
      this.crudService.get<GenericListResponse<unknown>>(
        `${this.dbName}/_schema/${this.tableName}/_related`,
        IN_PLACE
      )
    );
  }
}
