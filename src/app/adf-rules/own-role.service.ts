import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, switchMap, throwError } from 'rxjs';
import {
  DfRoleCopyService,
  RoleSource,
} from '../adf-apps/key-control/df-role-copy.service';
import { URLS } from '../shared/constants/urls';
import { toastOff } from '../shared/utilities/http-contexts';

/** Gives a key that shares its role with others one of its own, with the same
 *  rights, so that it can be changed alone. */
@Injectable({ providedIn: 'root' })
export class OwnRoleService {
  private http = inject(HttpClient);
  private copy = inject(DfRoleCopyService);

  /** What would be copied; null when a part of it could not be read. */
  read(roleId: number): Observable<RoleSource | null> {
    return this.copy.read(roleId);
  }

  /** Emits the id of the new role. Without the key it is not kept. */
  give(
    source: RoleSource,
    { id, name }: { id: number; name: string }
  ): Observable<number> {
    return this.copy.create(source, name).pipe(
      switchMap(roleId =>
        this.http
          .patch(`${URLS.APP}/${id}`, { roleId }, { context: toastOff() })
          .pipe(
            map(() => roleId),
            catchError(error =>
              this.copy
                .remove(roleId)
                .pipe(switchMap(() => throwError(() => error)))
            )
          )
      )
    );
  }
}
