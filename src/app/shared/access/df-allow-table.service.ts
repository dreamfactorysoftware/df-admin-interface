import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { TranslocoService } from '@ngneat/transloco';
import {
  Observable,
  catchError,
  filter,
  forkJoin,
  map,
  of,
  switchMap,
  take,
} from 'rxjs';
import {
  ConfirmDialogOptions,
  DfConfirmDialogComponent,
} from '../components/df-confirm-dialog/df-confirm-dialog.component';
import { URLS } from '../constants/urls';
import { DfSnackbarService } from '../services/df-snackbar.service';
import { normalizeError } from '../utilities/app-error';
import { silent } from '../utilities/http-contexts';
import { Caller } from './access.types';
import { RoleRow, rowsToRead } from './allow-table.logic';
import { DfCallersService } from './df-callers.service';

/** Adds one table to what an existing key may read. */
@Injectable({ providedIn: 'root' })
export class DfAllowTableService {
  private http = inject(HttpClient);
  private dialog = inject(MatDialog);
  private callers = inject(DfCallersService);
  private snackbar = inject(DfSnackbarService);
  private transloco = inject(TranslocoService);

  /** Asks first. Emits whether the table was added, or completes. */
  allowRead(
    caller: Caller,
    serviceName: string,
    table: string
  ): Observable<boolean> {
    return this.callers.all().pipe(
      take(1),
      catchError(() => of([] as Caller[])),
      switchMap(all => {
        const others = all
          .filter(c => c.roleId === caller.roleId && c.keyId !== caller.keyId)
          .map(c => c.name);
        const text = { key: caller.name, table, others: others.join(', ') };
        const t = (key: string) =>
          this.transloco.translate(`liveData.allow.${key}`, text);
        return this.dialog
          .open<DfConfirmDialogComponent, ConfirmDialogOptions, boolean>(
            DfConfirmDialogComponent,
            {
              data: {
                title: t('title'),
                message: t(others.length ? 'shared' : 'message'),
                confirm: 'liveData.allow.confirm',
                destructive: false,
              },
            }
          )
          .afterClosed();
      }),
      filter(Boolean),
      switchMap(() => this.add(caller.roleId as number, serviceName, table)),
      map(() => true),
      catchError(error => {
        this.snackbar.openSnackBar(normalizeError(error).message, 'error');
        return of(false);
      })
    );
  }

  private add(roleId: number, serviceName: string, table: string) {
    const url = `${URLS.ROLES}/${roleId}`;
    const params = new HttpParams().set(
      'related',
      'role_service_access_by_role_id'
    );
    return forkJoin({
      services: this.http.get<{ resource?: Array<{ id: number }> }>(
        URLS.SYSTEM_SERVICE,
        {
          params: { fields: 'id', filter: `name='${serviceName}'` },
          context: silent(),
        }
      ),
      role: this.http.get<{ roleServiceAccessByRoleId?: RoleRow[] }>(url, {
        params,
        context: silent(),
      }),
    }).pipe(
      switchMap(({ services, role }) => {
        const serviceId = services.resource?.[0]?.id;
        if (!serviceId) throw new Error('errors.unknown');
        const changes = rowsToRead(
          role.roleServiceAccessByRoleId ?? [],
          serviceId,
          serviceName,
          table
        );
        if (!changes) throw new Error('liveData.allow.byHand');
        // Only what is sent changes; the other rows stay.
        return this.http.patch(
          url,
          { role_service_access_by_role_id: changes },
          { params, context: silent() }
        );
      })
    );
  }
}
