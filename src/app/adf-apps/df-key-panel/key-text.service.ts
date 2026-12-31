import { Injectable, inject } from '@angular/core';
import { TranslocoService } from '@ngneat/transloco';
import {
  Observable,
  catchError,
  forkJoin,
  map,
  of,
  switchMap,
  take,
} from 'rxjs';
import type { Caller } from 'src/app/shared/access/access.types';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { DfPersonalColumnsService } from 'src/app/shared/access/df-personal-columns.service';
import { DfStatusCodesService } from 'src/app/shared/access/df-status-codes.service';
import { curlFor } from 'src/app/shared/access/give-access.logic';
import {
  ApiRecord,
  DfApiLookupService,
} from 'src/app/shared/components/df-scope-map/api-lookup.service';
import {
  DfRoleAccessService,
  RoleAccess,
} from 'src/app/shared/components/df-scope-map/role-access.service';
import { API_KEY_HEADER } from 'src/app/shared/constants/http-headers';
import { BASE_URL } from 'src/app/shared/constants/urls';
import { shareOrigin } from 'src/app/shared/utilities/local-address';
import { developerText } from './developer-text';
import { sampleCall } from './sample-call';

/** What the text says of a key, once all of it is read. */
export interface KeyFacts {
  key: Caller;
  access: RoleAccess | null;
  /** A GET it may make, below /api/v2. */
  call: string | null;
}

/** The text for whoever builds with a key, on a page that does not show the
 *  key itself: the same one as there. */
@Injectable({ providedIn: 'root' })
export class DfKeyTextService {
  private callers = inject(DfCallersService);
  private roles = inject(DfRoleAccessService);
  private lookup = inject(DfApiLookupService);
  private personal = inject(DfPersonalColumnsService);
  private codes = inject(DfStatusCodesService);
  private transloco = inject(TranslocoService);

  /** Fails where something could not be read, as a text with a gap would read
   *  as if there were nothing to say. `without`: APIs that are not asked for
   *  their tables. */
  private facts(
    keyId: number,
    without: ReadonlySet<string> = new Set()
  ): Observable<KeyFacts> {
    return this.callers.all().pipe(
      take(1),
      map(all => {
        const key = all.find(one => one.keyId === keyId);
        if (!key) throw new Error('errors.notFound');
        return key;
      }),
      switchMap(key =>
        key.roleId === null
          ? of({ key, access: null, call: null })
          : forkJoin({
              access: this.accessOf(key, key.roleId, without),
              apis: this.lookup.apis(),
            }).pipe(
              map(({ access, apis }) => ({
                key,
                access,
                call: callOf(access, apis),
              }))
            )
      )
    );
  }

  private accessOf(
    key: Caller,
    roleId: number,
    without: ReadonlySet<string>
  ): Observable<RoleAccess> {
    return this.roles
      .read(roleId, without)
      .pipe(
        switchMap(({ access }) =>
          this.personal
            .given({ key: key.keyId }, access.rows)
            .pipe(map(given => ({ ...access, given })))
        )
      );
  }

  /** With the key in it, as the page of the key has it. */
  textOf({ key, access, call }: KeyFacts): string {
    const baseUrl = `${shareOrigin()}${BASE_URL}`;
    return developerText(
      {
        name: key.name,
        apiKey: key.apiKey,
        baseUrl,
        access,
        active: key.active,
        limits: key.limits ?? null,
        limitsKnown: key.roleId === null || !!key.limits,
        codes: this.codes.active(),
        command: call
          ? curlFor(`${baseUrl}/${call}`, API_KEY_HEADER, key.apiKey)
          : '',
      },
      (name, params) => this.transloco.translate(name, params)
    );
  }

  /** Null where it could not be read. */
  read(
    keyId: number,
    without?: ReadonlySet<string>
  ): Observable<KeyFacts | null> {
    return this.facts(keyId, without).pipe(catchError(() => of(null)));
  }
}

function callOf({ rows }: RoleAccess, apis: ApiRecord[]): string | null {
  const ids = new Map(apis.map(({ name, id }) => [name, id]));
  return sampleCall(
    rows.map(row => ({
      ...row,
      // Nobody has this number: a row for an API that is gone.
      serviceId: row.service === null ? null : (ids.get(row.service) ?? -1),
    })),
    apis
  );
}
