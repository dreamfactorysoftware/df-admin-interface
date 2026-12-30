/** Which APIs of an agent send a bill for each use, and whether the person
 *  looking has said that this is known. */
import { HttpClient } from '@angular/common/http';
import { Injectable, Injector, computed, inject } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { Observable, catchError, filter, map, of, switchMap, take } from 'rxjs';
import { costsPerUse } from 'src/app/shared/rules/charged';
import { DfPaidReadsService } from 'src/app/shared/live/paid-reads.service';
import { DfRulesService } from 'src/app/shared/rules/df-rules.service';
import { silent } from 'src/app/shared/utilities/http-contexts';
import { BASE_URL } from 'src/app/shared/constants/urls';
import { McpBackendService } from './mcp-effective';

/** They speak about the server itself and ask no database. */
const ASKS_NOTHING = /^(discover_services|request_access|list_apis)$/;

@Injectable({ providedIn: 'root' })
export class McpPaidService {
  private rules = inject(DfRulesService);
  private http = inject(HttpClient);
  private injector = inject(Injector);
  private agreed = inject(DfPaidReadsService);

  /** Whether the server has said which ones these are, or cannot. */
  readonly known = computed(() => this.rules.state() !== 'loading');
  private known$ = toObservable(this.known);

  whenKnown(): Observable<boolean> {
    return this.known$.pipe(filter(Boolean), take(1));
  }

  /** The tables of an API, as far as the server keeps a list of them: the
   *  database itself is not asked. */
  keptTables(name: string): Observable<string[] | null> {
    const api = this.rules.book()?.api(name);
    if (!api?.charged) return of(null);
    if (this.rules.tables(api).state === 'unread') this.rules.readTables(api);
    return toObservable(
      computed(() => this.rules.tables(api)),
      { injector: this.injector }
    ).pipe(
      filter(({ state }) => state !== 'reading'),
      take(1),
      map(({ state, names }) => (state === 'ready' ? [...names] : null))
    );
  }

  /** The same for an API known by its name alone. The rules leave out one
   *  nobody has a key for; then its own record says what it is. */
  asksFirstBy(name: string): Observable<boolean> {
    return this.whenKnown().pipe(
      switchMap(() => {
        if (this.agreed.isAgreed(name)) return of(false);
        if (this.rules.book()?.api(name)) return of(this.asksFirst({ name }));
        return this.http
          .get<{ resource?: Array<{ name: string; type: string }> }>(
            `${BASE_URL}/system/service`,
            {
              params: {
                fields: 'name,type',
                filter: `name="${name.replace(/["\\\\]/g, '')}"`,
              },
              context: silent(),
            }
          )
          .pipe(
            map(({ resource }) => resource?.find(one => one.name === name)),
            catchError(() => of(undefined)),
            map(found => this.asksFirst({ name, type: found?.type }))
          );
      })
    );
  }

  /** Never read by a page itself, and not yet allowed by this person. */
  asksFirst(api: Pick<McpBackendService, 'name' | 'type'>): boolean {
    return !this.agreed.isAgreed(api.name) && this.costs(api);
  }

  /** Reading its rows can cost money. */
  costs({ name, type }: Pick<McpBackendService, 'name' | 'type'>): boolean {
    const api = this.rules.book()?.api(name);
    const kind = type ?? api?.type;
    // Not known: then it could.
    if (kind === undefined) return true;
    return costsPerUse({ charged: api?.charged, type: kind });
  }

  agree(apis: ReadonlyArray<{ name: string }>): void {
    apis.forEach(({ name }) => this.agreed.agree(name));
  }
}

/** The databases a call can reach: the one it names, or all of them. */
export function apisOf(
  tool: string,
  args: Record<string, unknown>,
  apis: readonly McpBackendService[]
): McpBackendService[] {
  if (ASKS_NOTHING.test(tool)) return [];
  const dbs = apis.filter(({ kind }) => kind === 'db');
  const named =
    dbs.find(({ name }) => name === args['service']) ??
    dbs
      .filter(({ name }) => tool.startsWith(`${name}_`))
      .sort((a, b) => b.name.length - a.name.length)[0];
  return named ? [named] : dbs;
}

/** "Sales and Archive" */
export const labelsOf = (apis: ReadonlyArray<{ label: string }>): string =>
  new Intl.ListFormat('en', { type: 'conjunction' }).format(
    apis.map(({ label }) => label)
  );
