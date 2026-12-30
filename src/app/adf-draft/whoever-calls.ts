import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of, shareReplay, switchMap } from 'rxjs';
import { DfPaidReadsService } from 'src/app/shared/live/paid-reads.service';
import { BASE_URL, URLS } from 'src/app/shared/constants/urls';
import { VERBATIM_KEYS, silent } from 'src/app/shared/utilities/http-contexts';
import { RowFilter, needsValue } from './draft-model';

export const USER_EMAIL = '{user.email}';
export const USER_ID = '{user.id}';

/** The name in a value that stands for something of the caller, else null.
 *  Other text in braces, such as a GUID, is a value. */
export const fromCaller = (value: unknown): string | null =>
  /^\{([A-Za-z_][\w.]*)\}$/.exec(`${value ?? ''}`.trim())?.[1] ?? null;

export interface LookupRow {
  name: string;
  private?: boolean | null;
}

/** Names a condition can use. One that is private for anybody is refused by
 *  the server, so it is none of them. */
export function lookupNames(all: readonly LookupRow[]): string[] {
  const hidden = new Set(all.filter(one => one.private).map(one => one.name));
  return [...new Set(all.map(({ name }) => name))]
    .filter(name => !hidden.has(name) && fromCaller(`{${name}}`) === name)
    .sort((a, b) => a.localeCompare(b));
}

export interface Somebody {
  id: number;
  name: string;
  email: string;
}

/** The values of one person, by the names that conditions use. */
export const valuesOf = (
  { id, email }: Somebody,
  lookups: ReadonlyArray<LookupRow & { value?: string | null }> = []
): Record<string, string> => ({
  ...Object.fromEntries(
    lookups.map(({ name, value }) => [name, `${value ?? ''}`])
  ),
  'user.id': `${id}`,
  'user.email': email,
});

const WORDS: Record<string, [string, string]> = {
  contains: ['%', '%'],
  'starts with': ['', '%'],
  'ends with': ['%', ''],
};

/** The conditions with the values of one person, as a filter. Null: a value is
 *  missing, and the server refuses such a call. */
export function filterFor(
  filters: readonly RowFilter[],
  values: Record<string, string>,
  op = 'AND'
): string | null {
  const parts: string[] = [];
  for (const { name, operator, value } of filters) {
    if (!needsValue(operator)) {
      parts.push(`(${name} ${operator})`);
      continue;
    }
    const from = fromCaller(value);
    const said = from === null ? `${value}` : (values[from] ?? '');
    if (!said.trim()) return null;
    const [before, after] = WORDS[operator] ?? ['', ''];
    const text = `${before}${said}${after}`.replace(/'/g, "''");
    parts.push(`(${name} ${WORDS[operator] ? 'like' : operator} '${text}')`);
  }
  return parts.join(/^or$/i.test(op) ? ' OR ' : ' AND ');
}

/** What one person would get of a table: a number of rows, never a row. */
export type Share =
  | { state: 'rows'; rows: number; of: number }
  | { state: 'noValue' | 'nobody' | 'failed' };

/** Conditions whose value comes from the person that calls. */
@Injectable({ providedIn: 'root' })
export class WhoeverCallsService {
  private http = inject(HttpClient);
  private paid = inject(DfPaidReadsService);
  private names$?: Observable<string[]>;

  /** Lookup keys that people and roles have. Read when a condition is made. */
  lookups(): Observable<string[]> {
    const of$ = (url: string, related: string, key: string) =>
      this.http
        .get<{
          resource?: Array<Record<string, LookupRow[] | undefined>>;
        }>(url, { params: { fields: 'id', related }, context: silent() })
        .pipe(
          map(({ resource = [] }) => resource.flatMap(one => one[key] ?? [])),
          catchError(() => of([]))
        );
    return (this.names$ ??= of$(
      URLS.SYSTEM_USER,
      'lookup_by_user_id',
      'lookupByUserId'
    ).pipe(
      switchMap(people =>
        of$(URLS.ROLES, 'lookup_by_role_id', 'lookupByRoleId').pipe(
          map(roles => lookupNames([...people, ...roles]))
        )
      ),
      shareReplay(1)
    ));
  }

  share(
    api: string,
    table: string,
    filters: readonly RowFilter[],
    op: string | undefined,
    email: string
  ): Observable<Share> {
    const mail = email.trim().toLowerCase();
    return this.paid.ask([api]).pipe(
      switchMap((may): Observable<Share> => {
        if (!may) return of({ state: 'failed' });
        return this.http
          .get<{
            resource?: Array<Somebody & { lookupByUserId?: LookupRow[] }>;
          }>(URLS.SYSTEM_USER, {
            params: {
              fields: 'id,name,email',
              related: 'lookup_by_user_id',
              filter: `email = "${mail.replace(/["\\]/g, '')}"`,
              limit: 1,
            },
            context: silent(),
          })
          .pipe(
            switchMap(({ resource = [] }): Observable<Share> => {
              const [one] = resource;
              if (!one) return of({ state: 'nobody' });
              const filter = filterFor(
                filters,
                valuesOf(one, one.lookupByUserId),
                op
              );
              if (filter === null) return of({ state: 'noValue' });
              return this.count(api, table, filter).pipe(
                switchMap(rows =>
                  this.count(api, table).pipe(
                    map((all): Share => ({ state: 'rows', rows, of: all }))
                  )
                )
              );
            })
          );
      }),
      catchError(() => of<Share>({ state: 'failed' }))
    );
  }

  private count(api: string, table: string, filter?: string) {
    return this.http
      .get<unknown>(
        `${BASE_URL}/${encodeURIComponent(api)}/_table/${encodeURIComponent(table)}`,
        {
          params: { count_only: true, ...(filter && { filter }) },
          context: silent().set(VERBATIM_KEYS, true),
        }
      )
      .pipe(
        map(answer => {
          const n = Number(answer);
          if (!Number.isInteger(n)) throw new Error('No number');
          return n;
        })
      );
  }
}
