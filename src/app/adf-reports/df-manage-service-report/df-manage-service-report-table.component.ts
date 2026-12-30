import { Component, Inject } from '@angular/core';
import {
  DfManageTableComponent,
  DfManageTableModules,
} from 'src/app/shared/components/df-manage-table/df-manage-table.component';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Router, ActivatedRoute } from '@angular/router';
import { REPORT_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { formatDate } from 'src/app/shared/pipes/df-date.pipe';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { ServiceReportData } from 'src/app/shared/types/reports';
import { TranslocoService } from '@ngneat/transloco';
import { MatDialog } from '@angular/material/dialog';
import { getFilterQuery } from 'src/app/shared/utilities/filter-queries';
import { UntilDestroy } from '@ngneat/until-destroy';
import { Actions } from 'src/app/shared/types/table';
import { NEWEST_FIRST } from '../resolvers/service-report.resolver';

@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-manage-service-report-table',
  templateUrl:
    '../../shared/components/df-manage-table/df-manage-table.component.html',
  styleUrls: [
    '../../shared/components/df-manage-table/df-manage-table.component.scss',
    './df-manage-service-report-table.component.scss',
  ],
  standalone: true,
  imports: DfManageTableModules,
})
export class DfManageServiceReportTableComponent extends DfManageTableComponent<ServiceReportData> {
  override allowCreate = false;
  override emptyStateMessage = 'emptyState.serviceReports.message';
  constructor(
    @Inject(REPORT_SERVICE_TOKEN)
    private service: DfBaseCrudService,
    router: Router,
    activatedRoute: ActivatedRoute,
    liveAnnouncer: LiveAnnouncer,
    translateService: TranslocoService,
    dialog: MatDialog
  ) {
    super(router, activatedRoute, liveAnnouncer, translateService, dialog);
  }

  protected override compactColumns = ['serviceName', 'action', 'userEmail'];

  // The table sorts by the row field that a columnDef names.
  columns = [
    {
      columnDef: 'lastModifiedDate',
      cell: (row: ServiceReportData) => formatDate(row.lastModifiedDate),
      header: 'time',
    },
    {
      columnDef: 'serviceName',
      cell: (row: ServiceReportData) => row.serviceName,
      header: 'api',
    },
    {
      columnDef: 'userEmail',
      cell: (row: ServiceReportData) => row.userEmail,
      header: 'userEmail',
    },
    {
      columnDef: 'action',
      cell: (row: ServiceReportData) => row.action,
      header: 'action',
    },
    {
      columnDef: 'requestVerb',
      cell: (row: ServiceReportData) => row.requestVerb,
      header: 'request',
    },
  ];

  override actions: Actions<ServiceReportData> = {
    default: null,
    additional: null,
  };

  mapDataToTable(data: ServiceReportData[]): ServiceReportData[] {
    return data;
  }

  refreshTable(
    limit?: number,
    offset?: number,
    filter = this.searchFilter()
  ): void {
    this.fetchTable(this.service, {
      limit,
      offset,
      filter,
      sort: NEWEST_FIRST,
    });
  }

  filterQuery = getFilterQuery('serviceReports');
}
