import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Component, Inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import {
  DfManageTableComponent,
  DfManageTableModules,
} from 'src/app/shared/components/df-manage-table/df-manage-table.component';
import { LimitType } from 'src/app/shared/types/limit';
import {
  LIMIT_CACHE_SERVICE_TOKEN,
  LIMIT_SERVICE_TOKEN,
} from 'src/app/shared/constants/tokens';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { TranslocoService } from '@ngneat/transloco';
import { MatDialog } from '@angular/material/dialog';
import { getFilterQuery } from 'src/app/shared/utilities/filter-queries';
import { UntilDestroy } from '@ngneat/until-destroy';
import { LIMIT_RELATIONS, LIMIT_TYPES, LimitTableRowData } from '../types';
import { Actions } from 'src/app/shared/types/table';

const TYPE_LABELS = new Map(LIMIT_TYPES.map(t => [t.value, t.label]));

@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-manage-limits-table',
  templateUrl:
    '../../shared/components/df-manage-table/df-manage-table.component.html',
  styleUrls: [
    '../../shared/components/df-manage-table/df-manage-table.component.scss',
  ],
  standalone: true,
  imports: DfManageTableModules,
})
export class DfManageLimitsTableComponent extends DfManageTableComponent<LimitTableRowData> {
  override emptyStateMessage = 'emptyState.limits.message';
  override emptyStateActionLabel = 'emptyState.limits.action';
  constructor(
    @Inject(LIMIT_SERVICE_TOKEN)
    private limitService: DfBaseCrudService,
    @Inject(LIMIT_CACHE_SERVICE_TOKEN)
    private limitCacheService: DfBaseCrudService,
    router: Router,
    activatedRoute: ActivatedRoute,
    liveAnnouncer: LiveAnnouncer,
    translateService: TranslocoService,
    dialog: MatDialog
  ) {
    super(router, activatedRoute, liveAnnouncer, translateService, dialog);
  }

  override actions: Actions<LimitTableRowData> = {
    default: this.actions.default,
    additional: [
      {
        label: 'limits.reset',
        function: (row: LimitTableRowData) => {
          this.refreshRow(row);
        },
      },
      ...(this.actions.additional ? this.actions.additional : []),
    ],
  };

  protected override compactColumns = ['rate'];

  override columns = [
    {
      columnDef: 'active',
      cell: (row: LimitTableRowData) => row.active,
      header: 'active',
    },
    {
      columnDef: 'name',
      cell: (row: LimitTableRowData) => row.name,
      header: 'name',
    },
    {
      columnDef: 'type',
      cell: (row: LimitTableRowData) =>
        this._translateService.translate(
          TYPE_LABELS.get(row.limitType) ?? row.limitType
        ),
      header: 'type',
    },
    {
      columnDef: 'target',
      cell: (row: LimitTableRowData) => row.target,
      header: 'limits.target',
    },
    {
      columnDef: 'rate',
      cell: (row: LimitTableRowData) => row.limitRate,
      header: 'rate',
    },
    {
      columnDef: 'counter',
      cell: (row: LimitTableRowData) => row.limitCounter,
      header: 'counter',
    },
    {
      columnDef: 'actions',
    },
  ];

  mapDataToTable(data: LimitType[]): LimitTableRowData[] {
    return data.map((limit: LimitType) => {
      const cache = limit.limitCacheByLimitId?.[0];
      const user = limit.userByUserId;
      // Without its name the target would read as if it counted everything.
      const nameOf = (name?: string | null, id?: number | null) =>
        name ?? (id ? `#${id}` : '');
      return {
        id: limit.id,
        name: limit.name,
        limitType: limit.type,
        target: [
          limit.verb,
          [
            nameOf(limit.serviceByServiceId?.name, limit.serviceId),
            limit.endpoint,
          ]
            .filter(Boolean)
            .join('/'),
          nameOf(limit.roleByRoleId?.name, limit.roleId),
          nameOf(user?.name ?? user?.email, limit.userId),
        ]
          .filter(Boolean)
          .join(' '),
        limitRate: `${limit.rate} / ${limit.period}`,
        limitCounter: cache ? `${cache.attempts} / ${cache.max}` : '',
        active: limit.isActive,
      };
    });
  }

  filterQuery = getFilterQuery('limits');

  refreshRow(row: LimitTableRowData): void {
    this.limitCacheService
      .delete(row.id, { snackbarSuccess: 'limits.resetSuccessMessage' })
      .subscribe(() => this.refreshTable());
  }

  override deleteRow(row: LimitTableRowData): void {
    this.limitService
      .delete(row.id, { snackbarSuccess: 'limits.deleteSuccessMessage' })
      .subscribe(() => this.refreshTable());
  }

  refreshTable(
    limit?: number,
    offset?: number,
    filter = this.searchFilter()
  ): void {
    this.fetchTable(this.limitService, {
      limit,
      offset,
      filter,
      // As the page opened, so that a row stays where it was.
      sort: 'name',
      related: LIMIT_RELATIONS,
    });
  }
}
