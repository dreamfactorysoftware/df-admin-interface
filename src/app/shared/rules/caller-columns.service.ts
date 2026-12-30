import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Observable, catchError, forkJoin, map, of, throwError } from 'rxjs';
import { DfDataMaskingApiService } from 'src/app/adf-data-masking/data-masking-api.service';
import {
  ColumnGets,
  Other,
  SaidColumn,
  SaidLater,
  TableColumn,
  tableColumn,
} from '../access/caller-columns';
import type { Way } from '../access/what-arrives';
import { DfCallsService } from '../calls/df-calls.service';
import { URLS } from '../constants/urls';
import { DfSystemConfigDataService } from '../services/df-system-config-data.service';
import { silent } from '../utilities/http-contexts';
import { DfRulesService } from './df-rules.service';

const DRAFT_URL = `${URLS.SYSTEM}/rule_draft`;
/** The one role in a request. */
const ROLE = 'r1';

/** A table as somebody who is there already reads it. */
export interface Place {
  role: number;
  service: string;
  table: string;
  /** Ids of the callers for whom it is meant: key:4. */
  callers: readonly string[];
  /** AI sessions of the role are meant as well. */
  ai: boolean;
  /** More tables that it reads, which are asked about together with it. */
  also?: ReadonlyArray<{ service: string; table: string }>;
}

export interface Choice {
  /** Missing: the table of the place. */
  service?: string;
  table?: string;
  column: string;
  gets: ColumnGets;
  why?: string;
}

/** What the server says before anything is saved. */
export interface Looked {
  seen: string;
  columns: SaidColumn[];
  /** So many that it did not list. */
  more: number;
  /** Everybody else who gets something different; null: not known. */
  others: Other[] | null;
  /** New rows are refused while so many columns do not come as stored. */
  blocked: number | null;
  /** Of personal columns that are added later; null: not known. */
  later: SaidLater | null;
  /** Only a super administrator may give it. */
  needsMore: boolean;
}

interface Answer {
  seen: string;
  others?: Other[] | null;
  needs?: string[];
  data: {
    columns?: SaidColumn[];
    moreColumns?: number;
    later?: SaidLater[];
    blocks?: Array<{ service: string; table: string; columns: number }>;
  } | null;
}

/** What somebody chose and has not saved. */
export interface Kept {
  /** By `api.table.column`. */
  ways: ReadonlyMap<string, Way>;
  reason: string;
}

const kept = ({ role, service, table }: Place): string =>
  [role, service, table].join('\n');

/** The columns of a table for one caller who is there: how each arrives, and
 *  another choice for this caller. Nothing else is written. */
@Injectable({ providedIn: 'root' })
export class CallerColumnsService {
  private http = inject(HttpClient);
  private masking = inject(DfDataMaskingApiService);
  private rules = inject(DfRulesService);
  private calls = inject(DfCallsService);
  private environment = toSignal(
    inject(DfSystemConfigDataService).environment$,
    { requireSync: true }
  );

  /** This server knows an answer for one caller, and says before what it
   *  changes. */
  readonly there = computed(
    () =>
      !!this.environment().platform?.rules?.draft &&
      !!this.rules.book()?.facts.values?.decides
  );

  private left = new Map<string, Kept>();

  /** Choices are still there when somebody comes back to them. */
  keep(place: Place, choices: Kept | null): void {
    if (choices?.ways.size) this.left.set(kept(place), choices);
    else this.left.delete(kept(place));
  }

  leftAt = (place: Place): Kept | null => this.left.get(kept(place)) ?? null;

  /** What scans know of a table, without reading it. */
  known(service: string, table: string): Observable<TableColumn[]> {
    return this.masking.columns(service, silent()).pipe(
      map(all =>
        all
          .filter(one => one.table === table)
          .map(one => tableColumn(one, service, table))
      ),
      catchError(() => of([]))
    );
  }

  look(place: Place, choices: readonly Choice[] = []): Observable<Looked> {
    return this.http
      .post<Answer>(`${DRAFT_URL}/check`, bodyOf(place, choices), {
        context: silent(),
      })
      .pipe(
        map(({ seen, others, needs, data }) => ({
          seen,
          columns: data?.columns ?? [],
          more: data?.moreColumns ?? 0,
          others: others ?? null,
          blocked:
            data?.blocks?.find(
              one => one.service === place.service && one.table === place.table
            )?.columns ?? null,
          later: data?.later?.find(({ role }) => role === ROLE) ?? null,
          needsMore: !!needs?.length,
        }))
      );
  }

  read(place: Place): Observable<{
    known: TableColumn[];
    also: ReadonlyMap<string, TableColumn[]>;
    looked: Looked;
  }> {
    return forkJoin({
      known: this.known(place.service, place.table),
      also: this.knownAlso(place),
      looked: this.look(place),
    });
  }

  /** The same of the other tables, by their place. */
  knownAlso({
    also = [],
  }: Place): Observable<ReadonlyMap<string, TableColumn[]>> {
    return also.length
      ? forkJoin(
          also.map(({ service, table }) =>
            this.known(service, table).pipe(
              map((columns): [string, TableColumn[]] => [
                `${service}.${table}`,
                columns,
              ])
            )
          )
        ).pipe(map(all => new Map(all)))
      : of(new Map());
  }

  /** Saves what `seen` was the answer to. Gives the id of the change. */
  save(
    place: Place,
    choices: readonly Choice[],
    seen: string
  ): Observable<string> {
    return this.http
      .post<{
        changeId: string;
      }>(
        `${DRAFT_URL}/apply`,
        { ...bodyOf(place, choices), seen },
        { context: silent() }
      )
      .pipe(map(({ changeId }) => changeId));
  }

  takeBack(change: string): Observable<unknown> {
    return this.calls.takeBack(change, null, () =>
      throwError(() => new Error('rules.columns.notBack'))
    );
  }
}

const bodyOf = (
  { role, service, table, callers, ai, also = [] }: Place,
  choices: readonly Choice[]
) => ({
  roles: [{ ref: ROLE, id: role }],
  look: [{ service, table }, ...also].map(one => ({ role: ROLE, ...one })),
  data: choices.map(choice => ({
    role: ROLE,
    service,
    table,
    ...choice,
    ...(ai && { ai: true }),
  })),
  for: callers,
});
