import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import {
  Observable,
  catchError,
  from,
  map,
  mergeMap,
  of,
  shareReplay,
  switchMap,
  toArray,
} from 'rxjs';
import type {
  Call,
  CallFilter,
  Summary,
  Used,
} from 'src/app/shared/calls/calls.types';
import { recordedSince } from 'src/app/shared/calls/call-words';
import { DfCallsService } from 'src/app/shared/calls/df-calls.service';
import { URLS } from 'src/app/shared/constants/urls';
import { silent } from 'src/app/shared/utilities/http-contexts';
import { Admins, letThrough } from '../role-effect';

/** As long as the server keeps calls when nobody has changed that. */
const DAYS = 90;
/** So many single calls are read for one API, or else for one table. */
const MOST_CALLS = 1000;
const MOST_READS = 30;

interface Found {
  calls: Call[];
  partial: boolean;
}

interface Behind extends Found {
  admins: Admins;
}

/** The calls on record made with one role. One instance for a page. */
@Injectable()
export class DfRoleCallsService {
  private http = inject(HttpClient);
  private log = inject(DfCallsService);
  private reads = new Map<string, Observable<Found>>();
  private roleId = 0;

  readonly since = new Date(Date.now() - DAYS * 86_400_000);
  /** Null without such a record, and until it is read. */
  readonly summary = signal<Summary | null>(null);

  load(roleId: number): Observable<Summary | null> {
    this.roleId = roleId;
    return this.log.summary({ roleId, since: this.since }).pipe(
      catchError(() => of(null)),
      map(summary => {
        this.summary.set(summary);
        return summary;
      })
    );
  }

  /** From when on the calls are known. */
  knownFrom(): Date | null {
    const summary = this.summary();
    // The same start as on every page that says one.
    const since = summary && recordedSince(summary);
    return since ? new Date(Math.max(+since, +this.since)) : null;
  }

  /** Refused calls may be known for a shorter time; null where they are not. */
  refusedFrom(): Date | null {
    const [from, refused] = [this.knownFrom(), this.summary()?.refusedSince];
    return from && refused && refused > from ? refused : null;
  }

  /** What a list of single calls has to ask for. */
  filter(extra: CallFilter = {}): CallFilter {
    return {
      roleId: this.roleId,
      since: this.since,
      outcome: ['ok', 'failed'],
      console: false,
      ...extra,
    };
  }

  /** The single calls behind these totals: only they name the exact path. */
  callsBehind(touched: Used[]): Observable<Behind> {
    const all = this.summary()?.rows ?? [];
    const wanted = new Map<string, () => Observable<Found>>();
    for (const { service, table, verb } of touched) {
      const total = all
        .filter(used => used.service === service)
        .reduce((sum, used) => sum + letThrough(used), 0);
      if (total <= MOST_CALLS) {
        wanted.set(service, () => this.read({ service }));
      } else {
        wanted.set([service, table ?? '', verb].join('|'), () =>
          this.read({ service, verb, table: table ?? undefined }, table)
        );
      }
    }
    if (!wanted.size) return of({ calls: [], partial: false, admins: null });
    return from([...wanted].slice(0, MOST_READS)).pipe(
      mergeMap(([id, read]) => this.once(id, read), 4),
      toArray(),
      map(found => ({
        calls: found.flatMap(({ calls }) => calls),
        partial:
          !!this.summary()?.truncated ||
          wanted.size > MOST_READS ||
          found.some(({ partial }) => partial),
      })),
      switchMap(found =>
        // Only a call with somebody signed in can be one of an admin.
        (found.calls.some(({ userId }) => userId !== null)
          ? this.admins$
          : of<Admins>(new Set())
        ).pipe(map(admins => ({ ...found, admins })))
      )
    );
  }

  private readonly admins$: Observable<Admins> = this.http
    .get<{ resource?: Array<{ id: number }> }>(URLS.SYSTEM_ADMIN, {
      params: { fields: 'id' },
      context: silent(),
    })
    .pipe(
      map(({ resource }) => resource && new Set(resource.map(({ id }) => id))),
      map(admins => admins ?? null),
      catchError(() => of(null)),
      shareReplay(1)
    );

  private once(id: string, read: () => Observable<Found>): Observable<Found> {
    let found = this.reads.get(id);
    if (!found) {
      found = read().pipe(
        catchError(() => {
          this.reads.delete(id);
          return of({ calls: [], partial: true });
        }),
        shareReplay(1)
      );
      this.reads.set(id, found);
    }
    return found;
  }

  private read(asked: CallFilter, table?: string | null): Observable<Found> {
    const filter = this.filter(asked);
    return this.log
      .collect(
        paging => this.log.calls({ ...filter, ...paging }),
        MOST_CALLS,
        // The server cannot ask for calls without a table.
        table === null ? { only: call => call.table === null } : {}
      )
      .pipe(
        map(page => ({
          calls: page?.rows ?? [],
          partial: !page || page.before !== null,
        }))
      );
  }
}
