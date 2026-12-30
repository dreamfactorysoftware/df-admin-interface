import { LiveAnnouncer } from '@angular/cdk/a11y';
import { ActivatedRoute, Router } from '@angular/router';
import {
  DfManageTableComponent,
  DfManageTableModules,
} from 'src/app/shared/components/df-manage-table/df-manage-table.component';
import { ChangeDetectorRef, Component, Inject, inject } from '@angular/core';
import { RoleRow, RoleType } from 'src/app/shared/types/role';
import { ROLE_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { GenericListResponse } from 'src/app/shared/types/generic-http';
import { TranslocoService } from '@ngneat/transloco';
import { MatDialog } from '@angular/material/dialog';
import { getFilterQuery } from 'src/app/shared/utilities/filter-queries';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { DfDuplicateDialogComponent } from 'src/app/shared/components/df-duplicate-dialog/df-duplicate-dialog.component';
import { HttpClient } from '@angular/common/http';
import { catchError, filter, of, switchMap } from 'rxjs';
import { DfRoleCopyService } from 'src/app/adf-apps/key-control/df-role-copy.service';
import { firstNames } from 'src/app/shared/access/sharing';
import { URLS } from 'src/app/shared/constants/urls';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { dialogOpener } from 'src/app/shared/utilities/dialog-opener';
import { silent } from 'src/app/shared/utilities/http-contexts';
import { recordedSince } from 'src/app/shared/calls/call-words';
import { Summary } from 'src/app/shared/calls/calls.types';
import { daysAgo } from 'src/app/shared/calls/df-call-counts.service';
import { DfCallsService } from 'src/app/shared/calls/df-calls.service';
import { parseDfDate } from 'src/app/shared/utilities/access-usage';

/** Further back than any log goes. */
const LOG_DAYS = 365;

@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-manage-roles-table',
  templateUrl:
    '../../shared/components/df-manage-table/df-manage-table.component.html',
  styleUrls: [
    '../../shared/components/df-manage-table/df-manage-table.component.scss',
  ],
  standalone: true,
  imports: DfManageTableModules,
})
export class DfManageRolesTableComponent extends DfManageTableComponent<RoleRow> {
  private cdr = inject(ChangeDetectorRef);
  private http = inject(HttpClient);
  private copies = inject(DfRoleCopyService);
  private snackbar = inject(DfSnackbarService);
  override emptyStateMessage = 'emptyState.roles.message';
  override emptyStateActionLabel = 'emptyState.roles.action';
  constructor(
    @Inject(ROLE_SERVICE_TOKEN)
    private roleService: DfBaseCrudService,
    router: Router,
    activatedRoute: ActivatedRoute,
    liveAnnouncer: LiveAnnouncer,
    translateService: TranslocoService,
    dialog: MatDialog
  ) {
    super(router, activatedRoute, liveAnnouncer, translateService, dialog);

    // Add duplicate action
    const duplicateAction = {
      label: 'duplicate',
      function: (row: RoleRow) => this.duplicateRole(row),
    };

    const viewScopeAction = {
      label: 'roles.roleScope.action',
      function: (row: RoleRow) =>
        this.router.navigate([row.id, 'scope'], {
          relativeTo: this._activatedRoute,
        }),
    };

    if (this.actions.additional) {
      const deleteIndex = this.actions.additional.findIndex(
        action => action.label === 'delete'
      );
      const insertAt =
        deleteIndex !== -1 ? deleteIndex : this.actions.additional.length;
      this.actions.additional.splice(
        insertAt,
        0,
        viewScopeAction,
        duplicateAction
      );
    }
    this.enableAccessUsage('role', { header: 'accessUsage.lastUsed' });
    inject(DfCallsService)
      .summary({ since: daysAgo(LOG_DAYS) })
      .pipe(
        catchError(() => of(null)),
        untilDestroyed(this)
      )
      .subscribe(log => this.leaveTestsOut(log));
  }

  /** As on the page of a role: the log knows tests from calls, and what was
   *  before it stays as it was known. */
  private leaveTestsOut(log: Summary | null): void {
    const from = log && recordedSince(log);
    if (!log || !from || log.truncated || !this.accessUsage) return;
    const last = new Map<number, Date>();
    for (const { roleId, lastAt } of log.rows) {
      if (roleId === null || !lastAt) continue;
      const other = last.get(roleId);
      if (!other || lastAt > other) last.set(roleId, lastAt);
    }
    const usage = this.accessUsage;
    usage.lastOf = id => {
      const before = parseDfDate(usage.get(id)?.lastUsedAt);
      return last.get(id) ?? (before && before < from ? before : null);
    };
    this.cdr.markForCheck();
  }

  protected override compactColumns = ['lastUsed'];

  filterQuery = getFilterQuery('roles');

  protected override deleteNote = () => 'deleteNote.role';

  override columns = [
    {
      columnDef: 'active',
      cell: (row: RoleRow) => `${row.active}`,
      header: 'active',
    },
    {
      columnDef: 'name',
      cell: (row: RoleRow) => `${row.name}`,
      header: 'name',
    },
    {
      columnDef: 'description',
      cell: (row: RoleRow) => `${row.description}`,
      header: 'description',
    },
    {
      columnDef: 'actions',
    },
  ];

  mapDataToTable(data: RoleType[]): RoleRow[] {
    return data.map((role: RoleType) => {
      return {
        id: role.id,
        name: role.name,
        description: role.description ? role.description : '',
        active: role.isActive,
      };
    });
  }

  override deleteRow(row: RoleRow): void {
    this.roleService
      .delete(row.id, { snackbarSuccess: 'roles.deleteSuccess' })
      .subscribe(() => this.refreshTable());
  }

  refreshTable(
    limit?: number,
    offset?: number,
    filter = this.searchFilter()
  ): void {
    this.fetchTable(this.roleService, { limit, offset, filter });
  }

  /** With what goes along: access, lookups, rate limits and masking. */
  duplicateRole(row: RoleRow): void {
    const restoreFocus = dialogOpener();
    this.copies.read(row.id).subscribe(source => {
      if (!source) {
        this.snackbar.openSnackBar('roles.duplicate.unread', 'error');
        return;
      }
      const say = (key: string, params?: Record<string, unknown>) =>
        this._translateService.translate<string>(key, params);
      const { privateLookups, limits, realValues } = source;
      this.dialog
        .open(DfDuplicateDialogComponent, {
          data: {
            title: 'roles.duplicate.title',
            label: 'roles.duplicate.nameLabel',
            note: [
              say(
                `roles.duplicate.${limits.length ? 'withLimit' : 'sameAccess'}`
              ),
              ...(realValues ? [say('apps.duplicate.masked')] : []),
              ...(privateLookups.length
                ? [
                    say('apps.duplicate.lookups', {
                      names: privateLookups.join(', '),
                    }),
                  ]
                : []),
            ].join(' '),
            originalName: source.role.name,
            existingNames: source.names,
          },
          restoreFocus,
        })
        .afterClosed()
        .pipe(
          filter(Boolean),
          switchMap((name: string) => this.copies.create(source, name))
        )
        .subscribe({
          next: () => {
            this.snackbar.openSnackBar(
              'roles.alerts.duplicateSuccess',
              'success'
            );
            this.refreshTable();
          },
          error: err => this.snackbar.openError(normalizeError(err)),
        });
    });
  }

  /** Names the keys that lose access. */
  override confirmDelete(row: RoleRow): void {
    this.http
      .get<GenericListResponse<{ name: string }>>(URLS.APP, {
        params: { fields: 'name', filter: `role_id=${row.id}`, limit: 0 },
        context: silent(),
      })
      .pipe(catchError(() => of(null)))
      .subscribe(keys => {
        if (!keys) return super.confirmDelete(row);
        const names = keys.resource.map(({ name }) => name);
        super.confirmDelete(
          row,
          names.length ? 'deleteNote.roleKeys' : 'deleteNote.roleUnused',
          { names: firstNames(names) }
        );
      });
  }
}
