import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, catchError, forkJoin, map, of, timeout } from 'rxjs';
import { BASE_URL } from '../constants/urls';
import { askAs } from '../live/ask-as';
import { DfPaidReadsService } from '../live/paid-reads.service';
import { costsPerUse } from './charged';
import type { RuleBook } from './rule-book';
import type { Api, Proof } from './rules.types';

const WAIT_MS = 15_000;
const MOST_TABLES = 3;
const isAnswer = (status: number) => status >= 200 && status < 300;
/** Without a key a server can also say that there is none. */
const isRefusal = (status: number) => [400, 401, 403].includes(status);

/**
 * What a call without a key gets: one answer for every page. It was tried by
 * the server, or from one of these pages since they were opened.
 */
@Injectable({ providedIn: 'root' })
export class DfWithoutKeyService {
  private paid = inject(DfPaidReadsService);
  private tried = signal<ReadonlyMap<string, Proof>>(new Map());

  /** The newest try. Null: nobody tried. */
  proofOf(book: RuleBook, api: Api): Proof | null {
    const here = this.tried().get(api.name) ?? null;
    const daily = book.withoutKey(api);
    if (!here || !daily) return here ?? daily;
    return new Date(daily.at) > new Date(here.at) ? daily : here;
  }

  /** A page asked without a key and got this status. An answer that says
   *  nothing about rights is no try. */
  note(service: string, status: number, at = new Date()): void {
    const result = isAnswer(status)
      ? 'not-refused'
      : isRefusal(status)
        ? 'as-said'
        : null;
    if (!result) return;
    this.tried.update(all =>
      new Map(all).set(service, { at: at.toISOString(), result })
    );
  }

  /** Databases that can be asked: never one that costs money per use before
   *  somebody agreed to that. */
  canTry = (api: Api): boolean =>
    api.on &&
    api.kind === 'tables' &&
    (!costsPerUse(api) || this.paid.isAgreed(api.name));

  /** Asks each of them for the names of its tables, and `about` some tables
   *  only for their number of rows: no row is read. */
  tryAll(
    apis: readonly Api[],
    about: (service: string) => readonly string[] = () => []
  ): Observable<unknown> {
    const asked = apis.filter(this.canTry).map(({ name }) =>
      forkJoin(
        [
          '',
          ...about(name)
            .slice(0, MOST_TABLES)
            .map(table => `/${encodeURIComponent(table)}?count_only=true`),
        ].map(path => this.ask(`${encodeURIComponent(name)}/_table${path}`))
      ).pipe(
        map(all => {
          // One that lets somebody in is what one has to know.
          const status = all.find(isAnswer) ?? all.find(isRefusal) ?? 0;
          this.note(name, status);
        })
      )
    );
    return asked.length ? forkJoin(asked) : of([]);
  }

  private ask(path: string): Observable<number> {
    return askAs(`${BASE_URL}/${path}`).pipe(
      timeout(WAIT_MS),
      map(({ status }) => status),
      catchError(error =>
        of(error instanceof HttpErrorResponse ? error.status : 0)
      )
    );
  }
}
