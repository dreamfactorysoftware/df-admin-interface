import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Component, Inject, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import {
  DfManageTableComponent,
  DfManageTableModules,
} from 'src/app/shared/components/df-manage-table/df-manage-table.component';
import { UserProfile, UserRow } from 'src/app/shared/types/user';
import { saveRawAsFile } from 'src/app/shared/utilities/file';
import { USER_COLUMNS } from 'src/app/shared/constants/table-columns';
import { getFilterQuery } from 'src/app/shared/utilities/filter-queries';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { USER_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { TranslocoService } from '@ngneat/transloco';
import { MatDialog } from '@angular/material/dialog';
import { UntilDestroy } from '@ngneat/until-destroy';
import { Names, NamesService, inviteState, rolesPerKey } from '../people';

type UserListRow = UserRow &
  Pick<UserProfile, 'confirmed' | 'expired' | 'userToAppToRoleByUserId'>;

@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-manage-users-table',
  templateUrl:
    '../../shared/components/df-manage-table/df-manage-table.component.html',
  styleUrls: [
    '../../shared/components/df-manage-table/df-manage-table.component.scss',
  ],
  standalone: true,
  imports: DfManageTableModules,
})
export class DfManageUsersTableComponent extends DfManageTableComponent<UserListRow> {
  override emptyStateMessage = 'emptyState.users.message';
  override emptyStateActionLabel = 'emptyState.users.action';
  constructor(
    @Inject(USER_SERVICE_TOKEN)
    private userService: DfBaseCrudService,
    router: Router,
    activatedRoute: ActivatedRoute,
    liveAnnouncer: LiveAnnouncer,
    translateService: TranslocoService,
    dialog: MatDialog
  ) {
    super(router, activatedRoute, liveAnnouncer, translateService, dialog);
    this.enableAccessUsage('user', { header: 'accessUsage.lastActive' });
    inject(NamesService)
      .read()
      .subscribe(names => (this.names = names));
  }
  /** The state says more than the shared column, and the roles come before it. */
  override columns = [
    ...USER_COLUMNS.filter(
      ({ columnDef }) => !['registration', 'actions'].includes(columnDef)
    ),
    {
      columnDef: 'roles',
      cell: (row: UserListRow) =>
        rolesPerKey(row, this.names).join(', ') ||
        this.translate('users.noRole'),
      header: 'users.roles',
    },
    {
      columnDef: 'state',
      cell: (row: UserListRow) =>
        this.translate(`userManagement.invite.${inviteState(row)}`),
      header: 'registration',
    },
    { columnDef: 'actions' },
  ];

  private names: Names = { keys: new Map(), roles: new Map() };
  private translate = (key: string): string =>
    this._translateService.translate(key);

  protected override compactColumns = ['lastUsed'];

  mapDataToTable(data: Array<UserProfile>): UserListRow[] {
    return data.map((user: UserProfile) => {
      return {
        id: user.id,
        email: user.email,
        displayName: user.name,
        firstName: user.firstName,
        lastName: user.lastName,
        registration: user.confirmed,
        confirmed: user.confirmed,
        expired: user.expired,
        userToAppToRoleByUserId: user.userToAppToRoleByUserId ?? [],
        active: user.isActive,
      };
    });
  }

  filterQuery = getFilterQuery('user');

  override deleteRow(row: UserListRow): void {
    this.userService
      .delete(row.id, { snackbarSuccess: 'users.alerts.deleteSuccess' })
      .subscribe(() => {
        this.refreshTable();
      });
  }

  refreshTable(
    limit?: number,
    offset?: number,
    filter = this.searchFilter()
  ): void {
    this.fetchTable(this.userService, {
      limit,
      offset,
      filter,
      related: 'user_to_app_to_role_by_user_id',
    });
  }

  uploadUserList(files: FileList) {
    this.userService
      .importList(files[0], { snackbarSuccess: 'users.alerts.importSuccess' })
      .subscribe(() => {
        this.refreshTable();
      });
  }

  downloadUserList(type: string) {
    const additionalParams = [{ key: 'file', value: `list.${type}` }];
    const fileName = `user.${type}`;
    if (type === 'json') {
      this.userService
        .downloadJson(undefined, {
          additionalParams,
        })
        .subscribe(data => {
          saveRawAsFile(data, fileName, type);
        });
    } else {
      this.userService
        .downloadFile(undefined, {
          additionalParams,
        })
        .subscribe(data => {
          saveRawAsFile(data, fileName, type);
        });
    }
  }
}
