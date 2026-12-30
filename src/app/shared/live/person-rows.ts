import { HttpClient } from '@angular/common/http';
import { Observable, catchError, map, of } from 'rxjs';
import { URLS } from '../constants/urls';
import { silent } from '../utilities/http-contexts';
import type { Tried } from './tries';

interface Line {
  serviceId: number | null;
  component: string | null;
  filters?: Array<{ value?: unknown }> | null;
}

/** A value of whoever calls: {user.email}, or a lookup that people have. That
 *  of the key or the role is there without anybody. */
const OF_A_PERSON = /\{(?:\w+\()*(?!(?:app|role|df)\.)[\w.]+\)*\}/;

/** An error where rows were expected. Servers that say themselves that a rule
 *  is about whoever calls refuse with a text about it. */
const isUnclear = ({ allowed, status, needsPerson }: Tried): boolean =>
  allowed && !needsPerson && (status === 400 || status === 500);

const isAbout = (component: string | null, table: string): boolean =>
  [`_table/${table}`, `_table/${table}/*`].includes(
    (component ?? '').replace(/^\/+|\/+$/g, '')
  );

/** Marks the tables whose rows the role gives only to a person. Reads the role
 *  only where a table came with an error. */
export function withPersonRows(
  http: HttpClient,
  role: number,
  tried: Tried[],
  apiId: (name: string) => number | undefined
): Observable<Tried[]> {
  if (!tried.some(isUnclear)) return of(tried);
  return http
    .get<{ roleServiceAccessByRoleId?: Line[] }>(`${URLS.ROLES}/${role}`, {
      params: { related: 'role_service_access_by_role_id' },
      context: silent(),
    })
    .pipe(
      map(({ roleServiceAccessByRoleId: lines = [] }) =>
        tried.map(one =>
          isUnclear(one) &&
          lines.some(
            ({ serviceId, component, filters }) =>
              serviceId === apiId(one.api) &&
              isAbout(component, one.table) &&
              filters?.some(({ value }) => OF_A_PERSON.test(`${value ?? ''}`))
          )
            ? { ...one, needsPerson: true }
            : one
        )
      ),
      catchError(() => of(tried))
    );
}
