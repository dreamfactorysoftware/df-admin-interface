import { Injectable, Injector, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { TranslocoService } from '@ngneat/transloco';
import { Observable, catchError, filter, map, of, switchMap } from 'rxjs';
import {
  ConfirmDialogOptions,
  DfConfirmDialogComponent,
} from 'src/app/shared/components/df-confirm-dialog/df-confirm-dialog.component';
import { DfCallsService } from 'src/app/shared/calls/df-calls.service';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { DfUndoToastService } from 'src/app/shared/components/df-undo-toast/df-undo-toast.component';
import { ROLE_WITH_ACCESS } from './resolvers/role.resolver';
import { SavedRights, opensAgain, sameRights, wayBack } from './role-undo';

const NAMED = 4;

export interface RoleSaved {
  id: number;
  before: SavedRights;
  after: SavedRights;
  /** The press that saved it, as the history knows it. */
  press?: string;
  roles: DfBaseCrudService;
  nameOf: (id: number) => string | undefined;
  /** The page has edits that showing the restored role would drop. */
  edited: () => boolean;
  /** Called when the rights of before are back. */
  restored: () => void;
}

/** Says that a role was saved, and takes its rights back when asked. */
@Injectable({ providedIn: 'root' })
export class DfRoleUndoService {
  private toast = inject(DfUndoToastService);
  private injector = inject(Injector);
  private snackbar = inject(DfSnackbarService);
  private transloco = inject(TranslocoService);

  saved(change: RoleSaved): void {
    if (sameRights(change.before, change.after)) {
      this.snackbar.openSnackBar('roles.updateSuccess', 'success');
      return;
    }
    this.toast.open(
      this.transloco.translate('roles.updateSuccess'),
      this.transloco.translate('roles.undo.action'),
      () => this.undo(change)
    );
  }

  undo(change: RoleSaved): void {
    this.ask(change)
      .pipe(
        filter(Boolean),
        switchMap(() => this.restore(change)),
        catchError(error => {
          this.snackbar.openSnackBar(normalizeError(error).message, 'error');
          return of(null);
        })
      )
      .subscribe(done => {
        if (done === null) return;
        this.snackbar.openSnackBar(
          done ? 'roles.undo.done' : 'roles.undo.outdated',
          done ? 'success' : 'error'
        );
        if (done) change.restored();
      });
  }

  private ask({ before, after, nameOf, edited }: RoleSaved) {
    const opened = opensAgain(before, after, nameOf);
    const drops = edited();
    if (!opened.length && !drops) return of(true);
    const t = (key: string, params = {}) =>
      this.transloco.translate(`roles.undo.${key}`, params);
    const more = opened.length - NAMED;
    return this.injector
      .get(MatDialog)
      .open<DfConfirmDialogComponent, ConfirmDialogOptions, boolean>(
        DfConfirmDialogComponent,
        {
          data: {
            title: t(opened.length ? 'title' : 'dropsTitle'),
            message: [
              opened.length &&
                t('opens', { what: opened.slice(0, NAMED).join('; ') }),
              more > 0 && t('more', { count: more }),
              drops && t('drops'),
            ]
              .filter(Boolean)
              .join(' '),
            confirm: 'roles.undo.confirm',
            destructive: false,
          },
        }
      )
      .afterClosed();
  }

  /** False when somebody changed the rights since. */
  private restore({
    id,
    before,
    after,
    press,
    roles,
  }: RoleSaved): Observable<boolean> {
    return roles
      .get<SavedRights>(id, { ...ROLE_WITH_ACCESS, errorHandling: 'silent' })
      .pipe(
        switchMap(now =>
          sameRights(now, after)
            ? this.injector
                .get(DfCallsService)
                .takeBack(press, ['role'], () =>
                  roles.patch(id, wayBack(before, now, id), {
                    errorHandling: 'silent',
                  })
                )
                .pipe(map(() => true))
            : of(false)
        )
      );
  }
}
