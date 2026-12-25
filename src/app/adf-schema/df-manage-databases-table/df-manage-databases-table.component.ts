import { Component, Inject } from '@angular/core';
import {
  DfManageTableComponent,
  DfManageTableModules,
  IN_PLACE,
} from '../../shared/components/df-manage-table/df-manage-table.component';
import { MatDialog } from '@angular/material/dialog';
import { TranslocoService } from '@ngneat/transloco';
import { DatabaseRowData } from '../../shared/types/schema';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Router, ActivatedRoute } from '@angular/router';
import { Service, ServiceType } from '../../shared/types/service';
import { getFilterQuery } from 'src/app/shared/utilities/filter-queries';
import { UntilDestroy } from '@ngneat/until-destroy';
import {
  SERVICES_SERVICE_TOKEN,
  SERVICE_TYPE_SERVICE_TOKEN,
} from 'src/app/shared/constants/tokens';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { GenericListResponse } from 'src/app/shared/types/generic-http';
import { switchMap } from 'rxjs';
import { Actions } from 'src/app/shared/types/table';
@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-manage-databases-table',
  templateUrl:
    '../../shared/components/df-manage-table/df-manage-table.component.html',
  styleUrls: [
    '../../shared/components/df-manage-table/df-manage-table.component.scss',
  ],
  standalone: true,
  imports: DfManageTableModules,
})
export class DfManageDatabasesTableComponent extends DfManageTableComponent<DatabaseRowData> {
  constructor(
    @Inject(SERVICE_TYPE_SERVICE_TOKEN)
    private serviceTypeService: DfBaseCrudService,
    @Inject(SERVICES_SERVICE_TOKEN)
    private servicesService: DfBaseCrudService,
    router: Router,
    activatedRoute: ActivatedRoute,
    liveAnnouncer: LiveAnnouncer,
    translateService: TranslocoService,
    dialog: MatDialog
  ) {
    super(router, activatedRoute, liveAnnouncer, translateService, dialog);

    this._activatedRoute.data.subscribe(({ data }) =>
      this.nameTypes(data?.serviceTypes)
    );
  }

  private typeLabels = new Map<string, string>();
  private nameTypes(types: ServiceType[] = []): void {
    this.typeLabels = new Map(types.map(type => [type.name, type.label]));
  }

  override emptyStateMessage = 'schema.noDatabases';
  override allowCreate = false;
  override allowFilter = false;
  override actions: Actions<DatabaseRowData> = {
    default: this.actions.default,
    additional: null,
  };
  protected override rowLink = (row: DatabaseRowData) => [row.name];

  override columns = [
    {
      columnDef: 'name',
      cell: (row: DatabaseRowData) => row.name,
      header: 'name',
    },
    {
      columnDef: 'label',
      cell: (row: DatabaseRowData) => row.label,
      header: 'label',
    },
    {
      columnDef: 'type',
      cell: (row: DatabaseRowData) => this.typeLabels.get(row.type) ?? row.type,
      header: 'type',
    },
    {
      columnDef: 'description',
      cell: (row: DatabaseRowData) => row.description,
      header: 'description',
    },
    {
      columnDef: 'actions',
    },
  ];

  mapDataToTable(data: any[]): DatabaseRowData[] {
    const filteredData = data.filter(val => val.isActive === true);
    return filteredData.map(val => {
      return {
        id: val.id,
        name: val.name,
        description: val.description,
        label: val.label,
        type: val.type,
      };
    });
  }

  refreshTable(limit?: number, offset?: number, filter?: string): void {
    const system = this._activatedRoute.snapshot.data['system'];

    this.read(() =>
      this.serviceTypeService
        .getAll<GenericListResponse<ServiceType>>({
          ...IN_PLACE,
          fields: 'name,label',
          additionalParams: [{ key: 'group', value: 'Database' }],
        })
        .pipe(
          switchMap(({ resource: types }) => {
            this.nameTypes(types);
            return this.servicesService.getAll<GenericListResponse<Service>>({
              ...IN_PLACE,
              limit,
              sort: 'name',
              filter: `${
                system ? '(created_by_id is not null) and ' : ''
              }(type in ("${types.map(type => type.name).join('","')}"))${
                filter ? ` and ${filter}` : ''
              }`,
            });
          })
        )
    );
  }

  filterQuery = getFilterQuery('services');
}
