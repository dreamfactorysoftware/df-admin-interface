/**
 * HTTP for /api/v2/system/data_masking (backend contract, section 8). Wire
 * keys are snake_case: the case interceptor camelCases responses and
 * snake_cases request bodies, so this file speaks camelCase only. Data
 * (class ids, column names, formats) is never used as an object key.
 *
 * A read that a page or tab waits for is toast-off: that place shows the
 * failure itself. Re-reads toast, and callers keep whatever they last had, so
 * a failed call never blanks the page. Writes are toast-off: the store shows
 * one toast and rolls back.
 */
import { HttpClient, HttpContext, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable, map } from 'rxjs';
import { BASE_URL } from 'src/app/shared/constants/urls';
import { silent, toastOff } from 'src/app/shared/utilities/http-contexts';
import {
  AccessPatch,
  AccessSettings,
  ActivityEvent,
  ActivityPage,
  ActivityQuery,
  BaselineSummary,
  BuiltInRules,
  CreatedRule,
  DetectionRule,
  MaskSetting,
  MaskedColumn,
  MaskingMode,
  MaskingOverview,
  RuleTestResult,
  ServiceTables,
} from './data-masking.types';
import { MaskFormat } from './data-masking.catalog';

export const DATA_MASKING_URL = `${BASE_URL}/system/data_masking`;

interface ListResponse<T> {
  resource: T[];
  /** Activity: older events exist (has_more on the wire). */
  hasMore?: boolean;
}

@Injectable({ providedIn: 'root' })
export class DfDataMaskingApiService {
  constructor(private http: HttpClient) {}

  /**
   * `quiet` skips the error toast, for callers that only peek at the
   * overview (Compliance reads the mode) and degrade on their own.
   */
  overview(
    quiet = false,
    context = quiet ? silent() : undefined
  ): Observable<MaskingOverview> {
    return this.http.get<MaskingOverview>(DATA_MASKING_URL, { context });
  }

  /** `removeExceptions` takes back what turning masking on had let through. */
  setMode(mode: MaskingMode): Observable<MaskingOverview> {
    return this.http.patch<MaskingOverview>(
      DATA_MASKING_URL,
      { mode },
      { context: toastOff() }
    );
  }

  tables(context?: HttpContext): Observable<ServiceTables[]> {
    return this.http
      .get<ListResponse<ServiceTables>>(`${DATA_MASKING_URL}/table`, {
        context,
      })
      .pipe(map(r => r?.resource ?? []));
  }

  /** The columns of one database, or of all of them. */
  columns(service?: string, context?: HttpContext): Observable<MaskedColumn[]> {
    return this.http
      .get<ListResponse<MaskedColumn>>(`${DATA_MASKING_URL}/column`, {
        params: service ? { service } : {},
        context,
      })
      .pipe(map(r => r?.resource ?? []));
  }

  /**
   * null = not sensitive; a class id = masked with that class. The id goes
   * in the body: column names can hold characters a route segment cannot.
   * A reason left out keeps the one on record, '' removes it.
   */
  decide(
    id: string,
    cls: string | null,
    reason?: string
  ): Observable<MaskedColumn> {
    return this.http.patch<MaskedColumn>(
      `${DATA_MASKING_URL}/column`,
      reason === undefined ? { id, class: cls } : { id, class: cls, reason },
      { context: toastOff() }
    );
  }

  /** The same decision for up to 500 columns: all of them or none. */
  decideMany(
    ids: string[],
    cls: string | null,
    reason?: string,
    /** It came with made-up records, and no person decided it. */
    madeUp = false
  ): Observable<MaskedColumn[]> {
    return this.http
      .patch<
        ListResponse<MaskedColumn>
      >(`${DATA_MASKING_URL}/column`, { ids, class: cls, ...(reason !== undefined && { reason }), ...(madeUp && { made_by: 'sample_data' }) }, { context: toastOff() })
      .pipe(map(r => r?.resource ?? []));
  }

  /** How one column comes masked; null: as every column of its class. `cls`:
   *  nobody had decided about it, and a form says that it is personal. */
  setFormat(
    id: string,
    format: MaskFormat | null,
    cls?: string | null
  ): Observable<MaskedColumn> {
    return this.http.patch<MaskedColumn>(
      `${DATA_MASKING_URL}/column`,
      { id, ...(cls && format && { class: cls }), format },
      { context: toastOff() }
    );
  }

  /** Take a decision back: the column is again what the scan said. */
  undecide(id: string): Observable<MaskedColumn> {
    return this.http.patch<MaskedColumn>(
      `${DATA_MASKING_URL}/column`,
      { id, undecided: true },
      { context: toastOff() }
    );
  }

  /**
   * How many tables a database service lists (DreamFactory's own _table
   * resource). First run uses it to tell an empty database from one worth
   * scanning; it is quiet because the caller degrades on a failure.
   */
  tableCount(service: string): Observable<number> {
    return this.http
      .get<
        ListResponse<unknown>
      >(`${BASE_URL}/${encodeURIComponent(service)}/_table`, { params: { as_list: true }, context: silent() })
      .pipe(map(r => (Array.isArray(r?.resource) ? r.resource.length : 0)));
  }

  /** Compliance baselines and whether each is tracked (quiet). */
  baselines(): Observable<BaselineSummary[]> {
    return this.http
      .get<ListResponse<BaselineSummary>>(
        `${BASE_URL}/system/security_baseline`,
        {
          context: silent(),
        }
      )
      .pipe(map(r => r?.resource ?? []));
  }

  /** `madeUp`: a database with made-up records. Its scan sets nothing for the
   *  whole server. */
  scan(service?: string, madeUp = false): Observable<MaskingOverview> {
    return this.http.post<MaskingOverview>(
      `${DATA_MASKING_URL}/scan`,
      service ? { service, ...(madeUp && { made_up: true }) } : {},
      { context: toastOff() }
    );
  }

  /** `quiet` for background re-reads that keep what is on screen. */
  access(quiet = false): Observable<AccessSettings> {
    return this.http.get<AccessSettings>(`${DATA_MASKING_URL}/access`, {
      context: quiet ? silent() : toastOff(),
    });
  }

  updateAccess(patch: AccessPatch): Observable<AccessSettings> {
    return this.http.patch<AccessSettings>(
      `${DATA_MASKING_URL}/access`,
      patch,
      { context: toastOff() }
    );
  }

  masks(): Observable<MaskSetting[]> {
    return this.http
      .get<ListResponse<MaskSetting>>(`${DATA_MASKING_URL}/mask`, {
        context: toastOff(),
      })
      .pipe(map(r => r?.resource ?? []));
  }

  setMask(cls: string, format: MaskFormat): Observable<MaskSetting[]> {
    return this.http
      .patch<
        ListResponse<MaskSetting>
      >(`${DATA_MASKING_URL}/mask`, { resource: [{ class: cls, format }] }, { context: toastOff() })
      .pipe(map(r => r?.resource ?? []));
  }

  /** `quiet`: a background re-read that keeps what it had on failure. */
  rules(quiet = false): Observable<DetectionRule[]> {
    const options = { context: quiet ? silent() : toastOff() };
    return this.http
      .get<ListResponse<DetectionRule>>(`${DATA_MASKING_URL}/rule`, options)
      .pipe(map(r => r?.resource ?? []));
  }

  builtInRules(): Observable<BuiltInRules> {
    return this.http.get<BuiltInRules>(`${DATA_MASKING_URL}/rule/builtin`, {
      context: toastOff(),
    });
  }

  addRule(
    rule: Pick<DetectionRule, 'match' | 'pattern' | 'class'>
  ): Observable<CreatedRule> {
    return this.http.post<CreatedRule>(`${DATA_MASKING_URL}/rule`, rule, {
      context: toastOff(),
    });
  }

  deleteRule(id: number): Observable<unknown> {
    return this.http.delete(`${DATA_MASKING_URL}/rule/${id}`, {
      context: toastOff(),
    });
  }

  testRule(
    rule: Pick<DetectionRule, 'match' | 'pattern'>
  ): Observable<RuleTestResult> {
    return this.http.post<RuleTestResult>(
      `${DATA_MASKING_URL}/rule/test`,
      rule,
      { context: toastOff() }
    );
  }

  /** Puts back what an entry of the activity had changed; `whole`: with
   *  everything else that the same press wrote. */
  undoActivity(id: number, whole = false, reason = ''): Observable<unknown> {
    return this.http.post(
      `${DATA_MASKING_URL}/activity/${id}/undo`,
      reason ? { reason } : {},
      { context: toastOff(), ...(whole && { params: { whole: true } }) }
    );
  }

  /** One page of activity, filtered and paged by the server. */
  activity(q: ActivityQuery = {}, quiet = false): Observable<ActivityPage> {
    let params = new HttpParams();
    if (q.kinds?.length) params = params.set('kind', q.kinds.join(','));
    if (q.limit) params = params.set('limit', q.limit);
    if (q.before) params = params.set('before', q.before);
    params = params.set('undo', true);
    if (q.grouped) params = params.set('grouped', true);
    return this.http
      .get<ListResponse<ActivityEvent>>(`${DATA_MASKING_URL}/activity`, {
        params,
        context: quiet ? silent() : toastOff(),
      })
      .pipe(map(r => ({ events: r?.resource ?? [], hasMore: !!r?.hasMore })));
  }
}
