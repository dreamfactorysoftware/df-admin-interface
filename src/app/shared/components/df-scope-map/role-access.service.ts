import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  Observable,
  catchError,
  forkJoin,
  from,
  map,
  mergeMap,
  of,
  switchMap,
  tap,
  toArray,
} from 'rxjs';
import { AccessRow, tableVerbs } from '../../access/access-rule';
import { describeService, namesTables } from '../../access/access-words';
import type { Given } from '../../access/df-personal-columns.service';
import { URLS } from '../../constants/urls';
import { TranslatableText } from '../../utilities/access-usage';
import { silent } from '../../utilities/http-contexts';
import { ApiRecord, DfApiLookupService, tablesIn } from './api-lookup.service';

export interface ApiWords {
  /** Null for the row that stands for every API. */
  name: string | null;
  label: string;
  words: TranslatableText;
  tables: string[];
}

export interface RoleAccess {
  rows: AccessRow[];
  apis: ApiWords[];
  /** What comes masked, by API; missing while it is read, null when that
   *  failed. */
  given?: Given | null;
}

/** More APIs than this are said without counting their tables. */
const MOST_COUNTED = 12;

interface RoleRecordRow {
  serviceId: number | null;
  component: string | null;
  verbMask: number;
  requestorMask: number;
}

/** What a role allows, with the names of the tables. */
@Injectable({ providedIn: 'root' })
export class DfRoleAccessService {
  private http = inject(HttpClient);
  private lookup = inject(DfApiLookupService);

  /** Fails when the role cannot be read. `without`: APIs that are not asked
   *  for their tables; the role names some itself. */
  read(
    id: number,
    without: ReadonlySet<string> = new Set()
  ): Observable<{ name: string; access: RoleAccess }> {
    return forkJoin({
      role: this.http.get<{
        name?: string;
        roleServiceAccessByRoleId?: RoleRecordRow[];
      }>(`${URLS.ROLES}/${id}`, {
        params: { related: 'role_service_access_by_role_id' },
        context: silent(),
      }),
      apis: this.lookup.apis(),
    }).pipe(
      switchMap(({ role, apis }) =>
        this.describe(role.roleServiceAccessByRoleId ?? [], apis, without).pipe(
          map(access => ({ name: role.name ?? '', access }))
        )
      )
    );
  }

  private describe(
    records: RoleRecordRow[],
    apis: ApiRecord[],
    without: ReadonlySet<string>
  ): Observable<RoleAccess> {
    const byId = new Map(apis.map(api => [api.id, api]));
    const rows: AccessRow[] = records.map(row => ({
      service: row.serviceId
        ? (byId.get(row.serviceId)?.name ?? `#${row.serviceId}`)
        : null,
      component: row.component,
      verbMask: row.verbMask,
      requestorMask: row.requestorMask,
    }));
    const named = apis.filter(api => rows.some(r => r.service === api.name));
    const tables = new Map<string, string[]>();
    // An API that does not say what it has: the role names some itself.
    const tablesOf = (name: string | null) =>
      tables.get(name ?? '') ??
      tablesIn(
        rows
          .filter(({ service }) => service === name)
          .map(({ component }) => component ?? '')
      );
    const counted = named
      .slice(0, MOST_COUNTED)
      // The email service answers no GET without a resource.
      .filter(({ name }) => name !== 'email' && !without.has(name));
    return from(counted).pipe(
      mergeMap(
        ({ name }) =>
          this.lookup.paths(name).pipe(
            tap(paths => tables.set(name, tablesIn(paths))),
            catchError(() => of([]))
          ),
        4
      ),
      // One result, also when there is nothing to count.
      toArray(),
      map((): RoleAccess => {
        const line = (
          name: string | null,
          label: string,
          type = ''
        ): ApiWords => {
          const own = tablesOf(name);
          // No API can have this name, so only rows for every API answer.
          const api = name ?? '\u0000';
          const says = (of: string[]) => describeService(type, rows, api, of);
          const words = says(own);
          // No table can have it either: what is allowed for all of them.
          const more = tableVerbs(rows, api, '\u0000');
          return {
            name,
            label,
            tables: own,
            // The tables that the role names may not be all there are.
            words:
              !own.length ||
              tables.has(name ?? '') ||
              (namesTables(words) && !more)
                ? words
                : says([]),
          };
        };
        return {
          rows,
          apis: [
            ...named.map(api =>
              line(api.name, api.label || api.name, api.type)
            ),
            ...(rows.some(row => row.service === null) ? [line(null, '')] : []),
          ],
        };
      })
    );
  }
}
