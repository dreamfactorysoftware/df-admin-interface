import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Component, Inject } from '@angular/core';
import { Router, ActivatedRoute } from '@angular/router';
import { TranslocoService } from '@ngneat/transloco';
import { CONFIG_CORS_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import {
  DfManageTableComponent,
  DfManageTableModules,
} from 'src/app/shared/components/df-manage-table/df-manage-table.component';
import { CorsConfigData } from '../../shared/types/config';
import { MatDialog } from '@angular/material/dialog';
import { getFilterQuery } from 'src/app/shared/utilities/filter-queries';
import { UntilDestroy } from '@ngneat/until-destroy';

@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-manage-cors-table',
  templateUrl:
    '../../shared/components/df-manage-table/df-manage-table.component.html',
  styleUrls: [
    '../../shared/components/df-manage-table/df-manage-table.component.scss',
  ],
  standalone: true,
  imports: DfManageTableModules,
})
export class DfManageCorsTableComponent extends DfManageTableComponent<CorsConfigData> {
  override emptyStateMessage = 'emptyState.cors.message';
  override emptyStateActionLabel = 'emptyState.cors.action';
  constructor(
    router: Router,
    activatedRoute: ActivatedRoute,
    liveAnnouncer: LiveAnnouncer,
    translateService: TranslocoService,
    dialog: MatDialog,
    @Inject(CONFIG_CORS_SERVICE_TOKEN)
    private corsService: DfBaseCrudService
  ) {
    super(router, activatedRoute, liveAnnouncer, translateService, dialog);
    this.allowFilter = false;
  }

  override columns = [
    {
      columnDef: 'active',
      cell: (row: CorsConfigData) => row.enabled,
      header: 'active',
    },
    {
      columnDef: 'origin',
      cell: (row: CorsConfigData) =>
        (row.origin ?? '').split(/,\s*/).join(', '),
      header: 'cors.formControls.origins',
    },
    {
      columnDef: 'path',
      cell: (row: CorsConfigData) => row.path,
      header: 'path',
    },
    {
      columnDef: 'method',
      cell: (row: CorsConfigData) =>
        (row.method?.length ?? 0) < 5
          ? row.method?.join(', ')
          : this._translateService.translate('cors.all'),
      header: 'cors.formControls.methods',
    },
    {
      columnDef: 'description',
      cell: (row: CorsConfigData) => row.description,
      header: 'description',
    },
    {
      columnDef: 'actions',
    },
  ];

  override mapDataToTable(data: CorsConfigData[]): CorsConfigData[] {
    return data;
  }

  override deleteRow(row: CorsConfigData): void {
    this.corsService
      .delete(row.id, {
        fields: '*',
        snackbarSuccess: 'cors.alerts.deleteSuccess',
      })
      .subscribe(() => this.refreshTable());
  }

  override refreshTable(
    limit?: number | undefined,
    offset?: number | undefined,
    filter = this.searchFilter()
  ): void {
    this.fetchTable(this.corsService, { limit, offset, filter });
  }

  filterQuery = getFilterQuery();
}
