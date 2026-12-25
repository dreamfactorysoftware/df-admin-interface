import { Component, Inject } from '@angular/core';
import {
  DfManageTableComponent,
  DfManageTableModules,
  IN_PLACE,
} from '../../shared/components/df-manage-table/df-manage-table.component';
import { MatDialog } from '@angular/material/dialog';
import { TranslocoService } from '@ngneat/transloco';
import { DatabaseTableRowData } from '../../shared/types/schema';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Router, ActivatedRoute } from '@angular/router';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { BASE_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { GenericListResponse } from 'src/app/shared/types/generic-http';
import { getFilterQuery } from 'src/app/shared/utilities/filter-queries';
import { UntilDestroy } from '@ngneat/until-destroy';
import { TableRow } from '../df-table-details/df-table-details.types';
@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-manage-tables-table',
  templateUrl:
    '../../shared/components/df-manage-table/df-manage-table.component.html',
  styleUrls: [
    '../../shared/components/df-manage-table/df-manage-table.component.scss',
  ],
  standalone: true,
  imports: DfManageTableModules,
})
export class DfManageTablesTableComponent extends DfManageTableComponent<DatabaseTableRowData> {
  constructor(
    @Inject(BASE_SERVICE_TOKEN)
    private service: DfBaseCrudService,
    router: Router,
    activatedRoute: ActivatedRoute,
    liveAnnouncer: LiveAnnouncer,
    translateService: TranslocoService,
    dialog: MatDialog
  ) {
    super(router, activatedRoute, liveAnnouncer, translateService, dialog);
  }

  override emptyStateMessage = 'schema.noTables';
  override emptyStateActionLabel = 'schema.createTable';
  override allowFilter = false;
  override schema = true;

  override columns = [
    {
      columnDef: 'name',
      cell: (row: DatabaseTableRowData) => row.name,
      header: 'schema.name',
    },
    {
      columnDef: 'label',
      cell: (row: DatabaseTableRowData) => row.label,
      header: 'schema.label',
    },
    {
      columnDef: 'actions',
    },
  ];

  override deleteRow(row: TableRow): void {
    const dbName = this._activatedRoute.snapshot.paramMap.get('name');
    this.service
      .delete(`${dbName}/_schema/${row.id}`, {
        snackbarSuccess: 'schema.alerts.deleteSuccess',
      })
      .subscribe(() => this.refreshTable());
  }

  mapDataToTable(data: any[]): DatabaseTableRowData[] {
    return data.map((item: any) => {
      return {
        label: item.label,
        name: item.name,
        id: item.name,
      };
    });
  }
  refreshTable(
    limit?: number,
    offset?: number,
    filter?: string,
    refresh?: true
  ): void {
    const dbName = this._activatedRoute.snapshot.paramMap.get('name');
    this.read(() =>
      this.service.get<GenericListResponse<DatabaseTableRowData>>(
        `${dbName}/_schema`,
        {
          ...IN_PLACE,
          fields: 'name,label',
          refresh,
          limit,
          offset,
          filter,
          snackbarSuccess: refresh && 'schemaRefreshed',
        }
      )
    );
  }

  protected override deleteNote = () => 'deleteNote.table';

  filterQuery = getFilterQuery();
}
