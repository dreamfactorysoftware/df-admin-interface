/**
 * HTTP for /api/v2/system/security_baseline (backend contract, section 8).
 * Reads use the default error handling (normalized + toasted by the error
 * interceptor); writes and report downloads are toast-off, so the store
 * shows exactly one toast and keeps what it had.
 */
import { ReaderChanges } from './report-readers';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of, switchMap, throwError } from 'rxjs';
import { recordedSince } from 'src/app/shared/calls/call-words';
import { DfCallsService } from 'src/app/shared/calls/df-calls.service';
import { BASE_URL } from 'src/app/shared/constants/urls';
import { silent, toastOff } from 'src/app/shared/utilities/http-contexts';
import {
  BaselineRule,
  BaselineDetail,
  BaselineSummary,
  CallerReads,
  CountedReads,
  PersonReach,
  ReportFormat,
  ReportReads,
} from './compliance.types';
import { FindingReaders, findingReadersOf } from './finding-readers';
import type { ValuesRequest } from '../shared/access/real-values';
import { Asked, RequestLog } from './compliance-words';

export const SECURITY_BASELINE_URL = `${BASE_URL}/system/security_baseline`;

/** Shared by all admins, so everybody sees who was asked already. */
const ASKED_URL = `${BASE_URL}/system/custom`;
const ASKED_NAME = 'ui_compliance_asked';

/** How far back answers with real values are counted, and how many. */
const REAL_DAYS = 30;
const MOST_REAL = 1000;
/** An older server has no such answer. */
const ABSENT = [404, 405, 501];

const REPORT_ACCEPT: Record<ReportFormat, string> = {
  json: 'application/json',
  csv: 'text/csv',
};

@Injectable({ providedIn: 'root' })
export class DfComplianceApiService {
  private calls = inject(DfCallsService);

  constructor(private http: HttpClient) {}

  private url(id: string, sub = ''): string {
    return `${SECURITY_BASELINE_URL}/${encodeURIComponent(id)}${sub}`;
  }

  list(): Observable<BaselineSummary[]> {
    return this.http
      .get<{ resource: BaselineSummary[] }>(SECURITY_BASELINE_URL)
      .pipe(map(r => r?.resource ?? []));
  }

  get(id: string, quiet = false): Observable<BaselineDetail> {
    return this.http.get<BaselineDetail>(
      this.url(id),
      quiet ? { context: silent() } : {}
    );
  }

  /** The columns the rules of a baseline match now. */
  rules(id: string): Observable<BaselineRule[]> {
    return this.http
      .get<{
        rules: BaselineRule[];
      }>(`${this.url(id)}/rules`, { context: silent() })
      .pipe(map(r => r?.rules ?? []));
  }

  /** Adopts the baseline and applies its changes. */
  apply(id: string): Observable<BaselineDetail> {
    return this.http.post<BaselineDetail>(
      this.url(id, '/apply'),
      {},
      { context: toastOff() }
    );
  }

  /** Stop tracking: the baseline is no longer adopted; settings stay. */
  stopTracking(id: string): Observable<unknown> {
    return this.http.delete(this.url(id), { context: toastOff() });
  }

  /**
   * The server's evidence report as it sends it. Read as text, not as a blob: the case
   * interceptor camelCases every application/json body it sees, and a Blob
   * run through it comes back as `{}`. Text passes through untouched,
   * with the names of its fields as they are.
   */
  report(
    id: string,
    format: ReportFormat,
    service: string | null = null
  ): Observable<string> {
    return this.http.get(this.url(id, '/report'), {
      params: { format, ...(service && { service }) },
      headers: new HttpHeaders({ Accept: REPORT_ACCEPT[format] }),
      responseType: 'text',
      context: toastOff(),
    });
  }

  /** Remember for everybody which baseline this instance goes by. */
  choose(id: string, chosen: boolean): Observable<BaselineDetail> {
    return this.http.patch<BaselineDetail>(
      this.url(id),
      { chosen },
      { context: toastOff() }
    );
  }

  /** The reads the server's own report counts, and what it could not read. */
  reads(
    id: string,
    service: string | null = null
  ): Observable<{
    reads: ReportReads | null;
    changes: ReaderChanges[];
    incomplete: string[];
  }> {
    return this.report(id, 'json', service).pipe(
      map(text => ({
        reads: readsOf(text),
        changes: changesIn(text),
        incomplete: incompleteIn(text),
      }))
    );
  }

  /** Everybody a check about real values is about. */
  findingReaders(id: string, control: string): Observable<FindingReaders> {
    return this.http
      .get(this.url(id, '/readers'), {
        params: { control },
        responseType: 'text',
        context: silent(),
      })
      .pipe(map(findingReadersOf));
  }

  /** What such a check says after this change. Nothing is stored. */
  openAfter(
    id: string,
    control: string,
    change: ValuesRequest
  ): Observable<string | null> {
    return this.http
      .post<{
        stillOpen?: { detail?: string | null; openTitle?: string } | null;
      }>(this.url(id, '/readers'), { control, change }, { context: silent() })
      .pipe(
        map(({ stillOpen: open }) =>
          open ? (open.detail ?? open.openTitle ?? '') : null
        )
      );
  }

  /**
   * Since when the server writes single calls down, and how long it keeps
   * them. Null where it does not, or does not say. `withReal`: the answers with
   * real values too, for servers whose report does not count them.
   */
  requestLog(withReal = false): Observable<RequestLog | null> {
    return this.calls.calls({ limit: 1 }).pipe(
      switchMap(page => {
        const { retentionDays: days = null } = page ?? {};
        // From then on it has every call, the refused ones too.
        const since = page && recordedSince(page);
        if (!since && days === null) return of(null);
        // Only a server that notes how personal data went out can count it.
        return (
          withReal && page?.rows[0]?.realFields !== undefined
            ? this.realCalls()
            : of(null)
        ).pipe(
          map(real => ({
            since,
            days,
            real,
            ...(page && {
              recorded: {
                since: page.since,
                refusedSince: page.refusedSince,
                fieldsSince: page.fieldsSince,
              },
            }),
          }))
        );
      })
    );
  }

  /** Calls that were answered with real values, as Activity lists them. */
  private realCalls(): Observable<RequestLog['real']> {
    const since = new Date(Date.now() - REAL_DAYS * 86_400_000);
    return this.calls
      .collect(
        paging =>
          this.calls.calls({
            ...paging,
            since,
            personal: 'real',
          }),
        MOST_REAL
      )
      .pipe(
        map(
          page =>
            page && { count: page.rows.length, atLeast: page.before !== null }
        )
      );
  }

  /** The keys a person has a role for. Null where the server does not say. */
  reach(userId: number): Observable<PersonReach | null> {
    return this.http
      .get<PersonReach>(`${BASE_URL}/system/user/${userId}/reach`, {
        context: silent(),
      })
      .pipe(
        catchError((error: { status?: number }) =>
          ABSENT.includes(error?.status ?? 0)
            ? of(null)
            : throwError(() => error)
        )
      );
  }

  /** Whom admins asked to change a server setting. */
  asked(): Observable<Asked[]> {
    return this.askedRecord().pipe(map(record => record ?? []));
  }

  /** Changes the notes on top of what other admins saved in the meantime. */
  keepAsked(change: (asked: Asked[]) => Asked[]): Observable<Asked[]> {
    return this.askedRecord().pipe(
      switchMap(record => {
        const asked = change(record ?? []);
        return this.http
          .request(record ? 'PUT' : 'POST', ASKED_URL, {
            body: {
              resource: [{ name: ASKED_NAME, value: { version: 1, asked } }],
            },
            context: toastOff(),
          })
          .pipe(map(() => asked));
      })
    );
  }

  /** Null while there is none. The list, as a missing record is a 404. */
  private askedRecord(): Observable<Asked[] | null> {
    return this.http
      .get<{
        resource?: Array<{ name: string; value?: { asked?: Asked[] } }>;
      }>(ASKED_URL, { context: silent() })
      .pipe(
        map(res => {
          const record = res?.resource?.find(r => r.name === ASKED_NAME);
          if (!record) return null;
          const asked = record.value?.asked;
          return Array.isArray(asked) ? asked : [];
        })
      );
  }
}

/** The parts of the report that the server could not read. */
export const incompleteIn = (text: string): string[] =>
  JSON.parse(text)?.incomplete ?? [];

/** Who may change or delete rows; empty where the server does not say it. */
export const changesIn = (text: string): ReaderChanges[] =>
  (JSON.parse(text)?.access?.readers ?? []).flatMap(
    (r: Record<string, never>) => {
      const can = r['changes'] as Record<string, never> | undefined;
      return can
        ? [
            {
              way: r['way'],
              name: r['name'],
              role: r['role'] ?? null,
              write: can['write'] ?? [],
              delete: can['delete'] ?? [],
              writeTables: can['write_tables'] ?? 0,
              deleteTables: can['delete_tables'] ?? 0,
            },
          ]
        : [];
    }
  );

/** The report comes as text, with the names of its fields as they are. */
export function readsOf(text: string): ReportReads | null {
  const reads = JSON.parse(text)?.reads;
  if (typeof reads?.real !== 'number') return null;
  return {
    real: reads.real,
    byAdmins: reads.by_admins ?? 0,
    masked: reads.masked ?? 0,
    tests: reads.tests ?? null,
    notKnown: reads.not_known ?? 0,
    notKnownTests:
      reads.rows?.find((row: { code: string }) => row.code === 'not_known')
        ?.tests ?? null,
    reasons: reads.not_known_reasons ?? [],
    notKnownBy: reads.not_known_by ?? [],
    since: reads.since ?? null,
    days: reads.days ?? REAL_DAYS,
    counted: reads.counted ? countedOf(reads.counted) : null,
    byCaller: (reads.by_caller ?? []).map(
      (row: Record<string, never>): CallerReads => ({
        ...countedOf(row),
        kind: row['kind'],
        id: row['id'] ?? null,
        name: row['name'] ?? null,
        service: row['service'],
        table: row['table'],
        lastAt: row['last_at'] ?? null,
        gone: !!row['gone'],
        notKnownFilter: row['not_known_filter'] ?? null,
      })
    ),
    byCallerMore: reads.by_caller_more ?? 0,
    starts: reads.starts ?? {},
  };
}

const countedOf = (row: Record<string, never>): CountedReads => ({
  reads: row['reads'] ?? 0,
  real: row['real'] ?? 0,
  masked: row['masked'] ?? 0,
  notKnown: row['not_known'] ?? 0,
  filter: row['filter'] ?? null,
});
