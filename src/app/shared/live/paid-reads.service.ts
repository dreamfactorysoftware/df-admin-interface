import { HttpClient } from '@angular/common/http';
import { Injectable, Injector, inject, signal } from '@angular/core';
import {
  Observable,
  catchError,
  defer,
  finalize,
  from,
  map,
  of,
  shareReplay,
  switchMap,
  tap,
} from 'rxjs';
import { MatDialog } from '@angular/material/dialog';
import { DF_DIALOG } from '../constants/dialog';
import { URLS } from '../constants/urls';
import { costsPerUse } from '../rules/charged';
import { DfSystemConfigDataService } from '../services/df-system-config-data.service';
import { Kept } from '../state/kept';
import { silent } from '../utilities/http-contexts';

/** An API that sends a bill for each use. */
interface Paid {
  name: string;
  label: string;
}
interface Known {
  paid: readonly Paid[];
  /** False: only APIs in `free` are known to cost nothing. */
  complete: boolean;
  free: ReadonlySet<string>;
}

const FRESH_MS = 60_000;

/**
 * Databases that send a bill for each use are never read by a page itself. A
 * person can allow it for an API after saying that the cost is known; that
 * holds until the page is loaded again.
 */
@Injectable({ providedIn: 'root' })
export class DfPaidReadsService {
  private injector = inject(Injector);
  private agreed = signal<ReadonlySet<string>>(new Set());
  private open = new Map<string, Observable<boolean>>();
  private known = new Kept(() => this.read(), FRESH_MS, 'apis');

  /** By the name in the address of the API. */
  isAgreed(service: string): boolean {
    return this.agreed().has(service);
  }

  agree(service: string): void {
    this.agreed.update(all => new Set([...all, service]));
  }

  /** Of these APIs, or of all, the ones nobody has agreed to yet. */
  waiting(services?: readonly string[]): Observable<readonly Paid[]> {
    if (services?.every(name => this.isAgreed(name))) return of([]);
    return this.known.get().pipe(
      map(({ paid, complete, free }) => {
        if (!services) return paid;
        return services.flatMap(name => {
          const one = paid.find(api => api.name === name);
          // Not known: then it could.
          return (
            one ?? (complete || free.has(name) ? [] : { name, label: name })
          );
        });
      }),
      map(paid => paid.filter(({ name }) => !this.isAgreed(name)))
    );
  }

  /** True at once where it costs nothing or somebody agreed before; else a
   *  person is asked. Several parts of a page share one question. */
  ask(services?: readonly string[]): Observable<boolean> {
    return this.waiting(services).pipe(
      switchMap(paid => (paid.length ? this.question(paid) : of(true)))
    );
  }

  private question(paid: readonly Paid[]): Observable<boolean> {
    const id = paid.map(({ name }) => name).join('\n');
    const asked = this.open.get(id);
    if (asked) return asked;
    const answer$ = defer(() =>
      from(import('./df-paid-dialog.component'))
    ).pipe(
      switchMap(({ DfPaidDialogComponent }) =>
        this.injector
          .get(MatDialog)
          .open<unknown, readonly string[], boolean>(DfPaidDialogComponent, {
            data: paid.map(({ label }) => label),
            ...DF_DIALOG.small,
          })
          .afterClosed()
      ),
      map(yes => !!yes),
      tap(yes => yes && paid.forEach(({ name }) => this.agree(name))),
      finalize(() => this.open.delete(id)),
      shareReplay(1)
    );
    this.open.set(id, answer$);
    return answer$;
  }

  private read(): Observable<Known> {
    const { environment } = this.injector.get(DfSystemConfigDataService);
    const byType$ = this.list<{ name: string; label?: string; type: string }>(
      URLS.SYSTEM_SERVICE,
      { fields: 'name,label,type', limit: '0' }
    ).pipe(
      map((all): Known => {
        const paid = all.filter(costsPerUse);
        return {
          paid: paid.map(({ name, label }) => ({ name, label: label || name })),
          complete: false,
          free: new Set(
            all.filter(api => !costsPerUse(api)).map(({ name }) => name)
          ),
        };
      }),
      catchError(() =>
        of<Known>({ paid: [], complete: false, free: new Set() })
      )
    );
    // The server also knows the ones that another type of API leads to.
    return environment?.platform?.rules?.chargedRows
      ? this.list<{ service: string; label?: string }>(
          `${URLS.SYSTEM}/charged_rows`
        ).pipe(
          map(
            (all): Known => ({
              paid: all.map(({ service, label }) => ({
                name: service,
                label: label || service,
              })),
              complete: true,
              free: new Set(),
            })
          ),
          // Not for this person.
          catchError(() => byType$)
        )
      : byType$;
  }

  private list<T>(
    url: string,
    params: Record<string, string> = {}
  ): Observable<T[]> {
    return this.injector
      .get(HttpClient)
      .get<{ resource?: T[] }>(url, { params, context: silent() })
      .pipe(map(({ resource }) => resource ?? []));
  }
}
