import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Component, Inject, Input, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import {
  DfManageTableComponent,
  DfManageTableModules,
} from 'src/app/shared/components/df-manage-table/df-manage-table.component';
import { Actions } from 'src/app/shared/types/table';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { UserProfile, UserRow } from 'src/app/shared/types/user';
import { saveRawAsFile } from 'src/app/shared/utilities/file';
import { USER_COLUMNS } from 'src/app/shared/constants/table-columns';
import { getFilterQuery } from 'src/app/shared/utilities/filter-queries';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { ADMIN_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { TranslocoService } from '@ngneat/transloco';
import { MatDialog } from '@angular/material/dialog';
import { UntilDestroy } from '@ngneat/until-destroy';

import { inviteState } from 'src/app/adf-users/people';

type AdminListRow = UserRow &
  Pick<UserProfile, 'confirmed' | 'expired'> & {
    access: 'root' | 'all' | 'some';
  };

@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-manage-admins-table',
  templateUrl:
    '../../shared/components/df-manage-table/df-manage-table.component.html',
  styleUrls: [
    '../../shared/components/df-manage-table/df-manage-table.component.scss',
  ],
  standalone: true,
  imports: DfManageTableModules,
})
export class DfManageAdminsTableComponent extends DfManageTableComponent<AdminListRow> {
  override emptyStateMessage = 'emptyState.admins.message';
  override emptyStateActionLabel = 'emptyState.admins.action';
  constructor(
    router: Router,
    activatedRoute: ActivatedRoute,
    liveAnnouncer: LiveAnnouncer,
    translateService: TranslocoService,
    @Inject(ADMIN_SERVICE_TOKEN)
    private adminService: DfBaseCrudService,
    dialog: MatDialog
  ) {
    super(router, activatedRoute, liveAnnouncer, translateService, dialog);
    this.enableAccessUsage('user', { header: 'accessUsage.lastActive' });
  }
  override columns = [
    ...USER_COLUMNS.filter(
      ({ columnDef }) => !['registration', 'actions'].includes(columnDef)
    ),
    {
      columnDef: 'access',
      cell: (row: AdminListRow) =>
        this.translate(`admins.access.${row.access}`),
      header: 'admins.access.header',
    },
    {
      columnDef: 'state',
      cell: (row: AdminListRow) =>
        this.translate(`userManagement.invite.${inviteState(row)}`),
      header: 'registration',
    },
    { columnDef: 'actions' },
  ];

  private translate = (key: string): string =>
    this._translateService.translate(key);

  protected override compactColumns = ['lastUsed'];

  private readonly me = inject(DfUserDataService);

  /** The server keeps the account that is signed in, so nothing offers to
   *  delete it. */
  private readonly manageActions: Actions<AdminListRow> = {
    ...this.actions,
    additional: (this.actions.additional ?? []).map(action => ({
      ...action,
      disabled: ({ id }) => id === this.me.userData?.id,
    })),
  };
  override actions = this.manageActions;

  /**
   * Read only for an admin who may view but not manage admins: no create,
   * no row link to the edit page, no delete.
   */
  @Input() set readOnly(value: boolean) {
    this.allowCreate = !value;
    this.actions = value
      ? { default: null, additional: null }
      : this.manageActions;
  }

  mapDataToTable(data: Array<UserProfile>): AdminListRow[] {
    return data.map(user => {
      return {
        id: user.id,
        email: user.email,
        displayName: user.name,
        firstName: user.firstName,
        lastName: user.lastName,
        registration: user.confirmed,
        confirmed: user.confirmed,
        expired: user.expired,
        // A role of their own is what holds an admin to some areas.
        access: user.isRootAdmin
          ? 'root'
          : user.userToAppToRoleByUserId?.length
            ? 'some'
            : 'all',
        active: user.isActive,
      };
    });
  }

  filterQuery = getFilterQuery('user');

  override deleteRow(row: AdminListRow): void {
    this.adminService
      .delete(row.id, { snackbarSuccess: 'admins.alerts.deleteSuccess' })
      .subscribe(() => {
        this.refreshTable();
      });
  }

  refreshTable(
    limit?: number,
    offset?: number,
    filter = this.searchFilter()
  ): void {
    this.fetchTable(this.adminService, {
      limit,
      offset,
      filter,
      related: 'user_to_app_to_role_by_user_id',
    });
  }

  uploadAdminList(files: FileList) {
    this.adminService
      .importList(files[0], { snackbarSuccess: 'admins.alerts.importSuccess' })
      .subscribe(() => {
        this.refreshTable();
      });
  }

  downloadAdminList(type: string) {
    const additionalParams = [{ key: 'file', value: `list.${type}` }];
    const fileName = `admin.${type}`;
    if (type === 'json') {
      this.adminService
        .downloadJson(undefined, {
          additionalParams,
        })
        .subscribe(data => {
          saveRawAsFile(data, fileName, type);
        });
    } else {
      this.adminService
        .downloadFile(undefined, {
          additionalParams,
        })
        .subscribe(data => {
          saveRawAsFile(data, fileName, type);
        });
    }
  }
}
