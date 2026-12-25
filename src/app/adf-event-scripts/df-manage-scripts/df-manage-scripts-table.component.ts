import {
  DfManageTableComponent,
  DfManageTableModules,
} from 'src/app/shared/components/df-manage-table/df-manage-table.component';
import { ScriptObject } from '../../shared/types/scripts';
import { getFilterQuery } from 'src/app/shared/utilities/filter-queries';
import { Component, Inject } from '@angular/core';
import { SCRIPT_TYPES } from 'src/app/shared/constants/scripts';
import { EVENT_SCRIPT_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { ActivatedRoute, Router } from '@angular/router';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TranslocoService } from '@ngneat/transloco';
import { MatDialog } from '@angular/material/dialog';
import { UntilDestroy } from '@ngneat/until-destroy';

@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-manage-services-table',
  templateUrl:
    '../../shared/components/df-manage-table/df-manage-table.component.html',
  styleUrls: [
    '../../shared/components/df-manage-table/df-manage-table.component.scss',
  ],
  standalone: true,
  imports: DfManageTableModules,
})
export class DfManageScriptsTableComponent extends DfManageTableComponent<ScriptObject> {
  override emptyStateMessage = 'emptyState.eventScripts.message';
  override emptyStateActionLabel = 'emptyState.eventScripts.action';
  columns = [
    {
      columnDef: 'active',
      cell: (row: ScriptObject) => row.isActive,
      header: 'active',
    },
    {
      columnDef: 'name',
      cell: (row: ScriptObject) => row.name,
      header: 'name',
    },
    {
      columnDef: 'type',
      cell: (row: ScriptObject) =>
        SCRIPT_TYPES.some(type => type.value === row.type)
          ? this._translateService.translate(`scriptTypes.${row.type}`)
          : row.type,
      header: 'type',
    },
    {
      columnDef: 'actions',
    },
  ];

  protected override rowLink = (row: ScriptObject) => [row.name];

  constructor(
    @Inject(EVENT_SCRIPT_SERVICE_TOKEN)
    private eventScriptService: DfBaseCrudService,
    router: Router,
    activatedRoute: ActivatedRoute,
    liveAnnouncer: LiveAnnouncer,
    translateService: TranslocoService,
    dialog: MatDialog
  ) {
    super(router, activatedRoute, liveAnnouncer, translateService, dialog);
  }

  mapDataToTable(data: ScriptObject[]): ScriptObject[] {
    return data;
  }
  filterQuery = getFilterQuery('eventScripts');

  override refreshTable(
    limit?: number,
    offset?: number,
    filter = this.searchFilter()
  ): void {
    this.fetchTable(this.eventScriptService, { limit, offset, filter });
  }

  override deleteRow(row: ScriptObject): void {
    this.eventScriptService
      .delete(row.name, { snackbarSuccess: 'scripts.deleteSuccessMsg' })
      .subscribe(() => this.refreshTable());
  }
}
