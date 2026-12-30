import type { Watched } from '../shared/rehearsal/rehearsal.types';
/**
 * State for the Compliance page. The page provides one instance. Baselines
 * load as a list; a baseline's checks load on selection and are cached.
 * Apply changes instance-wide settings, so after it every other baseline's
 * score is stale: the list reloads and the other cached details drop.
 */
import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, Injector, OnDestroy, inject } from '@angular/core';
import { TranslocoService } from '@ngneat/transloco';
import {
  Observable,
  Subscription,
  catchError,
  concat,
  concatMap,
  finalize,
  forkJoin,
  from,
  map,
  of,
  switchMap,
  mergeMap,
  tap,
  throwError,
  timer,
  toArray,
} from 'rxjs';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { isAppError, normalizeError } from 'src/app/shared/utilities/app-error';
import { saveRawAsFile } from 'src/app/shared/utilities/file';
import { DfDataMaskingApiService } from 'src/app/adf-data-masking/data-masking-api.service';
import {
  ActivityEvent,
  ActivityKind,
  MaskingMode,
  MaskingOverview,
  ServiceTables,
} from 'src/app/adf-data-masking/data-masking.types';
import {
  DfMaskingImpactService,
  MaskingFacts,
} from 'src/app/adf-data-masking/masking-impact.service';
import {
  groupCounts,
  toCheckAmong,
  namesIn,
  reasonMissing,
  twinOf,
} from 'src/app/adf-data-masking/column-state';
import { maskingImpact } from 'src/app/adf-data-masking/masking-impact';
import { newKeysBut, valuesSaid } from 'src/app/shared/access/values-state';
import {
  Previous,
  RealValues,
  ValuesCaller,
  ValuesRequest,
  readersOf,
} from 'src/app/shared/access/real-values';
import { getsReal, toCheckIn } from 'src/app/shared/access/values-state';
import { Said } from 'src/app/shared/record/read-period';
import { DfRealValuesService } from 'src/app/shared/access/df-real-values.service';
import { DfCallsService } from 'src/app/shared/calls/df-calls.service';
import { pressId } from 'src/app/shared/interceptors/change-id.interceptor';
import { DfUndoToastService } from 'src/app/shared/components/df-undo-toast/df-undo-toast.component';
import { TableReadersService } from 'src/app/adf-data-explorer/services/table-readers.service';
import { ReaderSources } from 'src/app/adf-data-explorer/table-readers';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import {
  ADMIN_CHECKS,
  CheckFix,
  backTo,
  countLater,
  isOnServer,
} from './check-fix';
import { maskingState, readDatabases } from './masking-state';
import { DfComplianceApiService, incompleteIn } from './compliance-api.service';
import {
  CheckCounts,
  DatabaseState,
  ExportFacts,
  MaskingState,
  countChecks,
  exportCsv,
  exportJson,
  trueDetail,
} from './compliance-truth';
import {
  Asked,
  RequestLog,
  askedAbout,
  isLost,
  levelOf,
  logWords,
  plainWords,
  saysLog,
  stamp,
  withAsked,
} from './compliance-words';
import { FindingReaders, hasReaders } from './finding-readers';
import type { ChecksAfter } from './df-compliance/df-compliance-readers-dialog.component';
import {
  REPORT_PARTS,
  ReportPart,
  allReaders,
  askedTwice,
  triedApart,
} from './report-parts';
import {
  ReportReaders,
  clearedByHand,
  reportReaders,
  uncheckedColumns,
  ReaderChanges,
} from './report-readers';
import { verticalOrder } from './compliance.catalog';
import { knownBaseline, rememberBaseline } from './baseline-choice';
import {
  BaselineControl,
  BaselineDetail,
  BaselineRule,
  BaselineSummary,
  PersonReach,
  ReportFormat,
  ReportReads,
} from './compliance.types';

/** So many columns fit into an address. */
const MOST_LINKED = 20;

export interface VerticalGroup {
  vertical: string;
  baselines: BaselineSummary[];
}

/**
 * Where a control's Fix link goes, as router commands. Only in-app routes
 * are honored ("/api-security/data-masking?tab=access", with or without the
 * leading slash or the "#"); anything with a scheme is dropped.
 */
export function fixLink(
  route: string | null | undefined
): { path: string; query: Record<string, string> } | null {
  if (!route) return null;
  let r = route.trim();
  if (!r || /^[a-z][a-z0-9+.-]*:/i.test(r) || r.startsWith('//')) return null;
  r = r.replace(/^\/?dreamfactory\/dist\/?/, '').replace(/^#/, '');
  const q = r.indexOf('?');
  const rawPath = q >= 0 ? r.slice(0, q) : r;
  const query: Record<string, string> = {};
  if (q >= 0) {
    new URLSearchParams(r.slice(q + 1)).forEach((v, k) => (query[k] = v));
  }
  const path = `/${rawPath.replace(/^\/+/, '')}`;
  return path === '/' ? null : { path, query };
}

/** yyyy-mm-dd in local time, for report file names. */
export function today(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const MASK_FORMATS = [
  'redact',
  'last4',
  'initial',
  'year',
  'year_month',
  'year_iso',
  'number',
  'token',
  'null',
  'span',
];

/** The baseline opened last in this browser. */
/** So many changes stand in the report, the newest. */
const MOST_CHANGES = 25;
const CHANGES: ActivityKind[] = [
  'mode',
  'decision',
  'access',
  'rule',
  'baseline',
];

/** What the server says about masking as a whole. */
const MODE_CODES = ['ok', 'off', 'preview'];

/** So many people are looked up at the same time. */
const PEOPLE_AT_ONCE = 4;
/** People whose keys and last sign-in are looked up for the report. */
const MOST_PEOPLE = 25;

/** Code of a check that this page does not let pass. */
const TWIN = 'twin_without_reason';

/** Checks that need somebody who knows the data. */
const DECIDED = ['masking.review', 'masking.undecided', 'masking.classes'];

/** How often a running scan is polled for progress. */
export const SCAN_POLL_MS = 2000;

/** A file was asked for while a part of it could not be read. */
class MissingParts extends Error {
  constructor(readonly parts: string[]) {
    super('incomplete');
  }
}

@Injectable()
export class ComplianceStore implements OnDestroy {
  private api = inject(DfComplianceApiService);
  private masking = inject(DfDataMaskingApiService);
  private snackbar = inject(DfSnackbarService);
  private transloco = inject(TranslocoService);
  private injector = inject(Injector);

  baselines: BaselineSummary[] | null = null;
  /** As the server sent them; `detail` is what holds now. */
  readonly details = new Map<string, BaselineDetail>();
  selectedId: string | null = null;

  loading = true;
  loadFailed = false;
  /**
   * The server's reason when the list failed (e.g. 503 "Data Masking is
   * not set up yet. Run: ..."); null for a generic failure.
   */
  loadError: string | null = null;
  detailFailed = false;
  /** Write in flight: apply / stop tracking / export. */
  busy: 'apply' | 'choose' | 'stop' | 'fix' | ReportFormat | null = null;
  /** Masking mode, for the "also turn masking on" choice; null = unknown. */
  maskingMode: MaskingMode | null = null;
  /** The last masking overview read; null = not read (or failed). */
  overview: MaskingOverview | null = null;
  /** Apply started the first scan; shown until polling sees it finish. */
  private scanKicked = false;
  private poll?: Subscription;

  /** Only the latest detail request may land. */
  private detailSeq = 0;

  /**
   * No scan has found anything yet: none has finished, or only scans of
   * empty databases (the server still refuses On, and Apply scans again).
   */
  get neverScanned(): boolean {
    const o = this.overview;
    if (!o) return false;
    const c = o.counts;
    const found =
      (o.scan?.columns ?? 0) > 0 || (!!c && c.masked + c.review + c.clear > 0);
    return !o.scan?.finishedAt || !found;
  }

  /** A scan is running (one Apply started, or one already under way). */
  get scanning(): boolean {
    return this.scanKicked || this.overview?.scan?.status === 'running';
  }

  /** Scan progress 0-100, or null while the server can't say yet. */
  get scanProgress(): number | null {
    const p = this.overview?.scan?.progress;
    return this.overview?.scan?.status === 'running' && typeof p === 'number'
      ? p
      : null;
  }

  t(key: string, params?: Record<string, unknown>): string {
    return this.transloco.translate(`compliance.${key}`, params);
  }

  /** A sentence that several pages share. */
  said(said: Said | null): string {
    return said ? this.transloco.translate(said.key, said.params) : '';
  }

  /** "1 column", "3 columns", in the words of Data Masking. */
  plural(key: string, count: number): string {
    return this.transloco.translate(
      `dataMasking.plural.${key}.${count === 1 ? 'one' : 'other'}`,
      { count }
    );
  }

  className(kind: string): string {
    return this.transloco.translate(`dataMasking.classes.${kind}`);
  }

  get formatNames(): Record<string, string> {
    return Object.fromEntries(
      MASK_FORMATS.map(id => [
        id,
        this.transloco.translate(`dataMasking.formats.${id}`),
      ])
    );
  }

  /** Who gets what: undefined while it is looked up, null when that failed. */
  get values(): RealValues | null | undefined {
    return (
      this.facts?.values ?? (this.facts || this.factsFailed ? null : undefined)
    );
  }

  get selected(): BaselineSummary | undefined {
    return this.baselines?.find(b => b.id === this.selectedId);
  }

  /** What the masking checks depend on; null = could not be read. */
  private get state(): MaskingState | null {
    return maskingState(this.overview, this.databases, this.values);
  }

  private truth = new Map<
    string,
    {
      raw: BaselineDetail;
      overview: unknown;
      databases: unknown;
      values: unknown;
      facts: unknown;
      now: BaselineDetail;
    }
  >();

  /** A baseline's checks with the current masking mode applied. */
  detailOf(id: string): BaselineDetail | undefined {
    const raw = this.details.get(id);
    if (!raw) return undefined;
    let entry = this.truth.get(id);
    const { overview, databases, values, facts } = this;
    if (
      entry?.raw !== raw ||
      entry.overview !== overview ||
      entry.databases !== databases ||
      entry.values !== values ||
      entry.facts !== facts
    ) {
      const now = trueDetail(raw, this.state);
      if (this.byCaller) {
        now.controls = now.controls.map(c => this.byReader(c));
      }
      now.controls = now.controls.map(c => this.withoutTwin(c));
      entry = { raw, overview, databases, values, facts, now };
      this.truth.set(id, entry);
    }
    return entry.now;
  }

  /** Where values are set reader by reader, the page has no masking that is
   *  on or off, so a check says it in the words of Data masking. */
  private byReader(c: BaselineControl): BaselineControl {
    if (c.id === 'masking.mode' && MODE_CODES.includes(c.code ?? '')) {
      const columns = this.values ? newKeysBut(this.values) : '';
      const newKeys = [
        this.t(
          `values.newKeys.${this.maskingMode === 'on' ? 'masked' : 'real'}`
        ),
        columns &&
          this.said({ key: 'giveAccess.values.but', params: { columns } }),
      ]
        .filter(Boolean)
        .join(' ');
      return {
        ...c,
        // Passed by what new keys get, while somebody still gets real values.
        ...(c.status === 'pass' &&
          this.realNames && { title: this.t('values.newKeys.title') }),
        detail:
          c.status === 'pass'
            ? newKeys
            : [newKeys, this.realNames ?? ''].join(' ').trim(),
      };
    }
    return c.code === 'waits_for_masking'
      ? {
          ...c,
          detail: this.t(
            ADMIN_CHECKS.includes(c.id) ? 'values.waitsAdmins' : 'values.waits'
          ),
        }
      : c;
  }

  /** Who gets real values and who masked ones, in the words of every other
   *  page. Null: not known. */
  whoGets(service: string | null = null): string | null {
    const { values } = this;
    return values
      ? valuesSaid(
          values,
          (key, params) => this.transloco.translate(key, params),
          service ?? undefined
        )
      : null;
  }

  /** The same where somebody does get real values. */
  private get realNames(): string | null {
    const { values } = this;
    return values &&
      readersOf(values).some(c => getsReal(c) || !!c.peopleReal?.length)
      ? this.whoGets()
      : null;
  }

  get detail(): BaselineDetail | undefined {
    return this.selectedId ? this.detailOf(this.selectedId) : undefined;
  }

  /**
   * Checks of a baseline that hold now. Null while the masking mode is not
   * known.
   */
  countsOf(b: BaselineSummary): CheckCounts | null {
    const d = this.detailOf(b.id);
    if (d) return countChecks(d.controls);
    // The server does not count that against it.
    if (this.facts?.all.some(one => !!twinOf(one))) return null;
    const { state } = this;
    if (state?.mode !== 'on' || state.columns === 0) return null;
    // The server's own count may hold one of them against the baseline.
    if (state.databases?.some(d => d.empty)) return null;
    const { pass, fail, manual } = b.score;
    return {
      pass,
      fail,
      manual,
      inactive: 0,
      empty: 0,
      checked: pass + fail,
    };
  }

  private rest?: Subscription;

  /** Reads the other baselines, one after the other, for their scores. */
  private loadRest(): void {
    this.rest?.unsubscribe();
    const open = (this.baselines ?? []).filter(
      b => b.id !== this.selectedId && !this.details.has(b.id)
    );
    this.rest = from(open)
      .pipe(
        concatMap(b =>
          this.countsOf(b)
            ? of(null)
            : this.api.get(b.id, true).pipe(catchError(() => of(null)))
        )
      )
      .subscribe(d => {
        if (d) this.details.set(d.id, d);
      });
  }

  // -------------------------------------------------------------- impact

  /** Columns and keys, for the sentences about who reads what. */
  facts: MaskingFacts | null = null;
  factsFailed = false;
  private factsSub?: Subscription;

  loadFacts(): void {
    this.factsSub?.unsubscribe();
    this.factsFailed = false;
    this.factsSub = askedTwice(
      () => this.injector.get(DfMaskingImpactService).load(),
      ({ values }) => !!values
    ).subscribe(facts => {
      this.facts = facts;
      this.factsFailed = !facts;
      this.readers = null;
      if (facts) this.findEmpty(facts);
    });
  }

  /** The databases behind the checks about scanning; null = not known. */
  private databases: DatabaseState[] | null = null;
  private emptySub?: Subscription;

  private findEmpty({ services }: MaskingFacts): void {
    this.emptySub?.unsubscribe();
    this.emptySub = readDatabases(services, name =>
      this.masking.tableCount(name)
    ).subscribe(databases => {
      this.databases = databases;
      if (databases) this.loadRest();
    });
  }

  // ------------------------------------------------- records and requests

  /** The server's log of single calls; null where there is none. */
  requestLog: RequestLog | null = null;
  asked: Asked[] = [];
  /** Both were looked up, found or not. */
  recordsDone = false;

  /** Both are extras: the page of the checks stands without them. */
  loadRecords(): void {
    this.recordsDone = false;
    this.lacks.delete('log');
    const log$ = this.readLog();
    const asked$ = askedTwice(() => this.api.asked());
    forkJoin([log$, asked$]).subscribe(([, asked]) => {
      this.asked = asked ?? this.asked;
      this.recordsDone = true;
    });
  }

  /** `withReal`: for a server whose own report does not count the reads. */
  private readLog(withReal = false): Observable<unknown> {
    return askedTwice(() =>
      this.api.requestLog(withReal).pipe(map(log => ({ log })))
    ).pipe(
      tap(read => {
        this.requestLog = read?.log ?? null;
        if (!read) this.lacks.add('log');
      })
    );
  }

  askedAbout(c: BaselineControl): Asked | null {
    return askedAbout(this.asked, c);
  }

  /** Notes that somebody was asked, or takes the note back with null. */
  noteAsked(c: BaselineControl, who: string | null): void {
    const user = this.injector.get(DfUserDataService).userData;
    const note =
      who === null
        ? null
        : {
            check: c.id,
            title: c.title,
            who: who.trim(),
            at: new Date().toISOString(),
            by: user?.name || user?.email || '',
          };
    this.api
      .keepAsked(asked => withAsked(asked, c, note))
      .subscribe({
        next: asked => (this.asked = asked),
        error: () =>
          this.snackbar.openSnackBar(this.t('ask.notKept'), 'warning'),
      });
  }

  /** "Asked Tom Olsen, Dec 25, 20:41 (Dora Hale)", or null. */
  askedLine(c: BaselineControl): string | null {
    const note = this.askedAbout(c);
    if (!note) return null;
    const line = this.t(note.who ? 'asked.who' : 'asked.copied', {
      who: note.who,
      when: stamp(note.at),
    });
    return note.by ? `${line} (${note.by})` : line;
  }

  /** The server has a check of its own for what nobody decided. */
  private get asksUndecided(): boolean {
    const d = this.selectedId ? this.details.get(this.selectedId) : undefined;
    return !!d?.controls.some(c => c.id === 'masking.undecided');
  }

  /** A column somebody marked as not personal without saying why, while one of
   *  the same name is personal elsewhere. A check with such an exception does
   *  not pass. */
  private withoutTwin(c: BaselineControl): BaselineControl {
    if (c.status !== 'pass' || c.id !== 'masking.classes') return c;
    const twin = this.facts?.all.find(one => twinOf(one));
    if (!twin) return c;
    const names = namesIn(
      twin.suggestions?.find(({ code }) => code === 'same_name')
    );
    return {
      ...c,
      status: 'fail',
      code: TWIN,
      openTitle: this.t('finding.twin'),
      detail: names
        ? this.t('passNote.twin', {
            column: `${twin.table}.${twin.column}`,
            names,
          })
        : twinOf(twin),
    };
  }

  /** The columns that an open check is about: marked as not personal although
   *  the scan recognized them, and nobody said why. */
  unexplainedIn(c: BaselineControl): string[] {
    return c.status === 'fail' && c.id === 'masking.classes'
      ? (this.facts?.all ?? [])
          .filter(reasonMissing)
          .slice(0, MOST_LINKED)
          .map(({ id }) => id)
      : [];
  }

  /**
   * What a passing check about columns leaves out: what people cleared, and
   * what the scan did not recognize. Or who gets real values for a reason.
   */
  passNote(c: BaselineControl): string | null {
    if (c.status === 'pass' && c.code === 'reasons') return c.detail;
    const all = this.facts?.all;
    if (c.status !== 'pass' || !all) return null;
    const count =
      c.id === 'masking.classes'
        ? clearedByHand(all).length
        : c.id === 'masking.review' && !this.asksUndecided
          ? uncheckedColumns(all).length
          : 0;
    return count
      ? this.t(
          `passNote.${c.id === 'masking.classes' ? 'cleared' : 'unchecked'}`,
          {
            columns: this.plural('columns', count),
          }
        )
      : null;
  }

  /** What an open check means, in words that need no manual. */
  plain(c: BaselineControl): string | null {
    if (c.code === TWIN) return null;
    const words = plainWords(c, this.requestLog);
    // Its detail says it in plain words already.
    if (!words || (this.byCaller && c.id === 'masking.mode')) return null;
    const counted = this.countedWords(c);
    if (counted) return counted;
    const text = this.t(words.key, words.params);
    // Why it is open all the same.
    if (saysLog(c)) return text;
    if (c.id === 'platform.audit' && this.requestLog)
      return `${this.t('requestLog.but')} ${text}`;
    if (this.isLater(c)) return `${text} ${c.detail}`;
    return isLost(c) ? `${text} ${this.t('lost')}` : text;
  }

  /** Checks about columns count them in the groups of Data masking. */
  private countedWords(c: BaselineControl): string | null {
    const all = this.facts?.all;
    if (!all || c.status !== 'fail') return null;
    const { review, none } = groupCounts(all);
    const { now, later } = toCheckAmong(all, this.values);
    if (c.id === 'masking.review' && now.length) {
      return this.t('plain.reviewOf', {
        count: now.length,
        later: later.length,
      });
    }
    return c.id === 'masking.undecided' && review + none
      ? this.t('plain.undecidedOf', { review, none })
      : null;
  }

  /** What to do first is part of what an open check says. */
  private isLater = (c: BaselineControl): boolean =>
    this.byCaller && c.code === 'waits_for_masking';

  /** The server's own sentence, where `plain` says it in other words. */
  exact(c: BaselineControl): string | null {
    return this.plain(c) && !this.isLater(c) && !this.countedWords(c)
      ? c.detail
      : null;
  }

  /** "High. The person who runs the server": how much is at stake, and who
   *  can put it right. */
  stake(c: BaselineControl): string {
    const level = this.t(`level.${levelOf(c)}`);
    return this.t('stake', { level, who: this.acts(c) });
  }

  acts = (c: BaselineControl): string => this.t(`acts.${this.actor(c)}`);

  actor(c: BaselineControl): 'server' | 'data' | 'admin' {
    if (isOnServer(c)) return 'server';
    return DECIDED.includes(c.id) ? 'data' : 'admin';
  }

  get logWords(): string | null {
    const words = this.requestLog && logWords(this.requestLog);
    return words && this.t(words.key, words.params);
  }

  // ------------------------------------------------------------- readers

  private sources: ReaderSources | null = null;
  readersDone = false;
  private readers: ReportReaders | null = null;
  private readersSub?: Subscription;

  /** The day of the audit, as it was typed. It stays while the report is made
   *  for another API. */
  auditDay = '';

  /** The report is about this API alone; null for all of them. */
  reportService: string | null = null;
  private scoped?: { of: MaskingFacts; service: string; facts: MaskingFacts };

  /** The APIs a report can be about; none where it always has all of them. */
  get reportServices(): ServiceTables[] {
    const { facts } = this;
    if (!facts || !this.has('report_service')) return [];
    const read = new Set(facts.all.map(({ service }) => service));
    const all = facts.services.filter(({ service }) => read.has(service));
    return all.length > 1 ? all : [];
  }

  setReportService(service: string | null): void {
    if (service === this.reportService) return;
    this.reportService = service;
    this.readers = null;
    if (this.readersSub) this.loadReads();
  }

  /** Columns and readers as far as the report is about them. */
  get reportFacts(): MaskingFacts | null {
    const { facts, reportService: service } = this;
    if (!facts || !service) return facts;
    if (this.scoped?.of !== facts || this.scoped.service !== service) {
      const all = facts.all.filter(c => c.service === service);
      this.scoped = {
        of: facts,
        service,
        facts: {
          ...facts,
          all,
          impact: maskingImpact(all, facts.services, facts.values),
        },
      };
    }
    return this.scoped.facts;
  }

  /** Null: this server does not count them, or could not. */
  reads: ReportReads | null = null;
  /** Who may change or delete rows, from the same report. */
  readerChanges: ReaderChanges[] = [];
  private readsDone = true;
  private readsSub?: Subscription;

  /** Parts that were asked for, also a second time, and did not come. */
  private readonly lacks = new Set<ReportPart>();
  /** The same, as the server says it of its own report. */
  private serverLacks: string[] = [];

  /** Every part of the report has answered, or failed to. */
  get reportRead(): boolean {
    return (
      this.readersDone &&
      this.readsDone &&
      this.changesDone &&
      this.recordsDone &&
      (!!this.facts || this.factsFailed) &&
      (!!this.overview || this.overviewFailed) &&
      (!!this.detail || this.detailFailed)
    );
  }

  /** What the report cannot say. While there is something it is not finished:
   *  no paper and no file. */
  get reportMissing(): ReportPart[] {
    const lacks = new Set<string>([...this.lacks, ...this.serverLacks]);
    if (this.detailFailed && !this.detail) lacks.add('checks');
    if (this.overviewFailed) lacks.add('settings');
    if (this.factsFailed) lacks.add('columns');
    else if (this.facts && !this.facts.values) lacks.add('readers');
    return REPORT_PARTS.filter(part => lacks.has(part));
  }

  /** "Who can read the data, reads": the parts by name. */
  partNames(parts: string[]): string {
    return parts.map(part => this.t(`report.part.${part}`)).join(', ');
  }

  /** Reads those parts again, and nothing else. */
  readMissing(): void {
    const missing = this.reportMissing;
    const lacks = (part: ReportPart) => missing.includes(part);
    if (lacks('checks') && this.selectedId) this.loadDetail(this.selectedId);
    if (this.overviewFailed) this.refreshMaskingMode();
    if (this.factsFailed || (this.facts && !this.facts.values)) {
      this.facts = null;
      this.loadFacts();
    }
    if (this.lacks.has('readers')) this.loadSources();
    else if (this.lacks.has('people')) this.loadReach(this.sources);
    if (this.lacks.has('reads') || this.serverLacks.length) this.loadReads();
    if (this.lacks.has('log')) this.loadRecords();
    if (this.lacks.has('activity')) this.loadChanges();
  }

  private loadReads(): void {
    const id = this.selectedId;
    this.readsSub?.unsubscribe();
    this.reads = null;
    this.readerChanges = [];
    this.readsDone = !id;
    this.lacks.delete('reads');
    this.serverLacks = [];
    if (!id) return;
    // What the server can do is known once its settings are read.
    const known$ = this.overview
      ? of(this.overview)
      : askedTwice(() => this.masking.overview(true));
    this.readsSub = known$
      .pipe(
        switchMap(overview => {
          if (!overview?.features?.includes('report_reads')) {
            return this.readLog(true);
          }
          return askedTwice(
            () => this.api.reads(id, this.reportService),
            ({ incomplete }) => !incomplete.length
          ).pipe(
            tap(answer => {
              this.reads = answer?.reads ?? null;
              this.readerChanges = answer?.changes ?? [];
              this.serverLacks = answer?.incomplete ?? [];
              if (!answer) this.lacks.add('reads');
            })
          );
        })
      )
      .subscribe(() => (this.readsDone = true));
  }

  /** The server can do this. */
  has(feature: string): boolean {
    return !!this.overview?.features?.includes(feature);
  }

  /** The newest changes to masking; null = could not be read. */
  changes: ActivityEvent[] | null = null;
  /** Changes that were taken back within minutes. */
  tried: ActivityEvent[] = [];
  private changesDone = false;
  private changesSub?: Subscription;

  private loadChanges(): void {
    this.changesSub?.unsubscribe();
    this.changesDone = false;
    this.lacks.delete('activity');
    this.changesSub = askedTwice(() =>
      this.masking
        .activity({ kinds: CHANGES, limit: MOST_CHANGES, grouped: true }, true)
        .pipe(
          map(({ events }) => ({ events })),
          // A server without such a list misses nothing.
          catchError(error =>
            error?.status === 404
              ? of({ events: null })
              : throwError(() => error)
          )
        )
    ).subscribe(read => {
      const { changes = null, tried = [] } = read?.events
        ? triedApart(read.events)
        : {};
      this.changes = changes;
      this.tried = tried;
      if (!read) this.lacks.add('activity');
      this.changesDone = true;
    });
  }

  /** Everybody who can read personal data, for the report. */
  loadReaders(): void {
    this.loadReads();
    this.loadChanges();
    this.loadSources();
  }

  private loadSources(): void {
    this.readersSub?.unsubscribe();
    this.readersDone = false;
    this.lacks.delete('readers');
    this.readersSub = askedTwice(
      () => this.injector.get(TableReadersService).sources(true),
      allReaders
    ).subscribe(sources => {
      this.sources = sources;
      this.readers = null;
      if (!sources || !allReaders(sources)) this.lacks.add('readers');
      this.loadReach(sources);
    });
  }

  /** By the id of a person; empty where the server does not say. */
  readonly reach = new Map<number, PersonReach>();

  /** With which keys people read, and when they last signed in. */
  private loadReach(sources: ReaderSources | null): void {
    const ids = [
      ...new Set(
        (sources?.values?.callers ?? [])
          .filter(({ kind }) => kind === 'person')
          .map(({ id }) => parseInt(id, 10))
      ),
    ].slice(0, MOST_PEOPLE);
    this.reachSub?.unsubscribe();
    this.readersDone = false;
    this.lacks.delete('people');
    const [first, ...others] = ids;
    this.reachSub = (first === undefined ? of(null) : this.readReach(first))
      .pipe(
        switchMap(found =>
          // A server that cannot tell one of them cannot tell the others.
          found
            ? from(others).pipe(
                mergeMap(id => this.readReach(id), PEOPLE_AT_ONCE)
              )
            : of(null)
        ),
        finalize(() => (this.readersDone = true))
      )
      .subscribe();
  }

  private readReach(id: number): Observable<PersonReach | null> {
    return askedTwice(() =>
      this.api.reach(id).pipe(map(reach => ({ reach })))
    ).pipe(
      map(read => {
        if (!read) this.lacks.add('people');
        if (read?.reach) this.reach.set(id, read.reach);
        return read?.reach ?? null;
      })
    );
  }

  private reachSub?: Subscription;

  /** Null when they, or the columns, could not be read. */
  get whoReads(): ReportReaders | null {
    const { sources, reportFacts } = this;
    if (!sources || !reportFacts) return null;
    return (this.readers ??= reportReaders(
      sources,
      reportFacts.impact.columns,
      this.reportService ?? undefined
    ));
  }

  /** Baselines grouped by vertical, verticals in catalog order. */
  get groups(): VerticalGroup[] {
    const out = new Map<string, VerticalGroup>();
    const sorted = [...(this.baselines ?? [])].sort(
      (a, b) => verticalOrder(a.vertical) - verticalOrder(b.vertical)
    );
    for (const b of sorted) {
      let g = out.get(b.vertical);
      if (!g) {
        g = {
          vertical: b.vertical,
          baselines: [],
        };
        out.set(b.vertical, g);
      }
      g.baselines.push(b);
    }
    return [...out.values()];
  }

  /**
   * Load the list, then select `preferred` if it exists, by default the one
   * somebody opened here last, else the chosen one, the first tracked baseline, else the first one.
   */
  load(preferred?: string | null): void {
    this.loading = true;
    this.loadFailed = false;
    this.loadError = null;
    this.refreshMaskingMode();
    this.api.list().subscribe({
      next: list => {
        this.baselines = list;
        this.loading = false;
        const pick = knownBaseline(list, preferred);
        this.selectedId = null;
        if (pick) this.select(pick.id);
      },
      error: e => {
        this.loading = false;
        this.loadFailed = true;
        const message = normalizeError(e).message;
        this.loadError = /^(errors|alerts)\./.test(message) ? null : message;
      },
    });
  }

  /** No baseline is followed and none was opened yet: the page asks. */
  get asksKind(): boolean {
    return !!this.baselines?.length && !this.selectedId;
  }

  select(id: string): void {
    if (!this.baselines?.some(b => b.id === id)) return;
    this.selectedId = id;
    this.detailFailed = false;
    this.loadDetail(id);
  }

  /** Somebody picked it: the next visit opens it again. */
  open(id: string): void {
    this.select(id);
    rememberBaseline(id);
  }

  /**
   * (Re)load a baseline's checks; a cached copy stays up meanwhile. Every
   * response is cached under its own id, so a slow one for a baseline the
   * admin already left never shows in place of the selected one.
   */
  loadDetail(id: string): void {
    const n = ++this.detailSeq;
    this.detailFailed = false;
    this.api.get(id).subscribe({
      next: d => {
        this.details.set(id, d);
        this.patchSummary(d);
        this.loadRest();
      },
      error: () => {
        if (n === this.detailSeq && !this.details.has(id)) {
          this.detailFailed = true;
        }
      },
    });
  }

  /** Keep the rail's score and tracking dot in step with a fresh detail. */
  private patchSummary(d: BaselineDetail): void {
    if (!this.baselines) return;
    const counts = { pass: 0, fail: 0, manual: 0, total: d.controls.length };
    for (const c of d.controls) {
      if (c.status === 'pass') counts.pass++;
      else if (c.status === 'fail') counts.fail++;
      else if (c.status === 'manual') counts.manual++;
    }
    this.baselines = this.baselines.map(b =>
      b.id === d.id
        ? { ...b, adopted: d.adopted, chosen: d.chosen, score: counts }
        : b
    );
  }

  private refreshMaskingMode(): void {
    this.overviewFailed = false;
    askedTwice(() => this.masking.overview(true)).subscribe(o => {
      if (o) this.setOverview(o);
      else {
        this.overview = null;
        this.overviewFailed = true;
        this.maskingMode = null;
      }
    });
  }
  private overviewFailed = false;

  private setOverview(o: MaskingOverview): void {
    this.overview = o;
    this.maskingMode = o?.mode ?? null;
    if (o?.scan?.status === 'running') this.watchScan();
  }

  /**
   * Poll the scan until it finishes, then re-read the checks: the scan
   * decides masking.scanned and every count-based check.
   */
  private watchScan(): void {
    if (this.poll) return;
    this.poll = timer(SCAN_POLL_MS, SCAN_POLL_MS)
      .pipe(
        switchMap(() =>
          this.masking.overview(true).pipe(catchError(() => of(null)))
        )
      )
      .subscribe(o => {
        if (!o) return; // transient: keep polling
        this.overview = o;
        this.maskingMode = o.mode ?? null;
        if (o.scan?.status !== 'running') {
          this.stopPolling();
          this.scanKicked = false;
          this.afterScan();
        }
      });
  }

  private stopPolling(): void {
    this.poll?.unsubscribe();
    this.poll = undefined;
  }

  private afterScan(): void {
    const keep = this.selectedId;
    for (const id of [...this.details.keys()]) {
      if (id !== keep) this.details.delete(id);
    }
    this.reloadList();
    if (keep) this.loadDetail(keep);
    if (this.facts || this.factsFailed) this.loadFacts();
  }

  ngOnDestroy(): void {
    this.stopPolling();
    this.rest?.unsubscribe();
    this.factsSub?.unsubscribe();
    this.emptySub?.unsubscribe();
    this.readersSub?.unsubscribe();
    this.readsSub?.unsubscribe();
    this.changesSub?.unsubscribe();
    this.reachSub?.unsubscribe();
  }

  /** The settings moved: every check may read differently now. */
  private settingsChanged(id: string, readFacts = true): void {
    for (const other of [...this.details.keys()]) {
      if (other !== id) this.details.delete(other);
    }
    this.reloadList();
    if (readFacts && (this.facts || this.factsFailed)) this.loadFacts();
  }

  /** What the rules of a baseline match; nothing from a server that cannot
   *  tell. */
  rulesOf(id: string): Observable<BaselineRule[]> | undefined {
    return this.has('rule_preview') ? this.api.rules(id) : undefined;
  }

  startScan(): void {
    if (this.scanning) return;
    this.scanKicked = true;
    this.masking.scan().subscribe({
      next: o => {
        this.overview = o;
        this.watchScan();
      },
      error: e => {
        this.scanKicked = false;
        this.fail(e);
      },
    });
  }

  findingReaders(id: string, control: string): Observable<FindingReaders> {
    return this.api.findingReaders(id, control);
  }

  /** What the checks of a baseline say once exactly this change is stored. The
   *  server is asked for each open one about real values. */
  checksAfter(
    { id, controls }: BaselineDetail,
    control: string,
    change: ValuesRequest
  ): Observable<ChecksAfter> {
    const open = controls.filter(
      c => c.id === control || c.status === 'fail' || c.status === 'inactive'
    );
    const asked = open.filter(c => hasReaders(c.id));
    return forkJoin(
      asked.map(c =>
        this.api
          .openAfter(id, c.id, change)
          .pipe(catchError(() => of(undefined)))
      )
    ).pipe(
      map(answers => {
        const said = new Map(asked.map((c, i) => [c.id, answers[i]]));
        const passes = open.filter(c =>
          hasReaders(c.id)
            ? said.get(c.id) === null
            : // Set already, and waiting for nothing but that.
              c.code === 'waits_for_masking' && change.newKeys === 'masked'
        );
        return {
          open: said.get(control),
          passes: answers.includes(undefined)
            ? null
            : passes.map(({ title }) => title),
        };
      })
    );
  }

  /** Everybody who gets real values today; null: not known. */
  get withReal(): ValuesCaller[] | null {
    const { values } = this;
    return (
      (values &&
        readersOf(values).filter(c => getsReal(c) || !!c.peopleReal?.length)) ??
      null
    );
  }
  /** Some undecided columns go out as they are stored. */
  get undecidedOut(): boolean {
    return !this.values || toCheckIn(this.values).now.length > 0;
  }

  /** Change one setting, then say what the check reads now. */
  runFix(checkId: string, fix: CheckFix): void {
    const access = this.facts?.access ?? null;
    const version = access?.version;
    const back = backTo(fix, access);
    const press = pressId();
    this.change(
      concat(
        ...(fix.access
          ? [this.masking.updateAccess({ ...fix.access, version })]
          : []),
        ...(fix.masks ?? []).map(m => this.masking.setMask(m.class, m.format))
      ).pipe(toArray()),
      () => this.sayState(checkId),
      back || this.has('activity_actions')
        ? () =>
            this.injector
              .get(DfCallsService)
              .takeBack<unknown>(press, null, () =>
                back
                  ? this.masking.updateAccess(back)
                  : throwError(() => new Error('errors.unknown'))
              )
        : null
    );
  }

  /** What was agreed to in the dialog of Data masking. */
  setValues({ changes = [], ...more }: ValuesRequest, then: () => void): void {
    const service = this.injector.get(DfRealValuesService);
    let previous: Previous | null = null;
    this.change(
      service.set(changes, more).pipe(
        tap(done => {
          previous = done.previous;
          this.watched = done.watched ?? null;
        })
      ),
      then,
      () => (previous ? service.takeBack(previous) : of(null))
    );
  }

  /** Whose calls say whether the last change came true. */
  watched: Watched | null = null;

  /** Takes the last change of this page back. */
  private back: (() => Observable<unknown>) | null = null;

  /** Writes, reads everything the page says again, and goes on. */
  private change(
    write: Observable<unknown>,
    then: () => void,
    back: (() => Observable<unknown>) | null = null
  ): void {
    const id = this.selectedId;
    if (!id || this.busy) return;
    this.busy = 'fix';
    this.back = null;
    this.watched = null;
    write
      .pipe(
        switchMap(() =>
          forkJoin([
            this.api.get(id),
            this.masking.overview(true),
            this.injector
              .get(DfMaskingImpactService)
              .load()
              .pipe(catchError(() => of(null))),
          ])
        ),
        finalize(() => (this.busy = null))
      )
      .subscribe({
        next: ([d, overview, facts]) => {
          this.setOverview(overview);
          this.facts = facts;
          this.factsFailed = !facts;
          this.readers = null;
          this.settingsChanged(id, false);
          this.details.set(id, d);
          this.back = back;
          this.busy = null;
          then();
          this.loadRest();
        },
        error: e => {
          this.fail(e);
          // One of several writes may have landed.
          this.loadDetail(id);
          this.loadFacts();
        },
      });
  }

  /** What a check reads after a change, with the way back. */
  sayState(checkId: string): void {
    const d = this.detail;
    const now = d?.controls.find(c => c.id === checkId);
    const passes = now?.status === 'pass' || now?.status === 'inactive';
    const why = now && !passes ? (now.detail ?? '') : '';
    const text = this.t(
      now?.status === 'inactive'
        ? `toast.fixed.${this.byCaller ? 'inactiveNew' : 'inactive'}`
        : `toast.fixed.${passes ? 'pass' : 'open'}`,
      { why }
    ).trim();
    const { back } = this;
    if (!back) {
      this.snackbar.openSnackBar(text, passes ? 'success' : 'warning');
      return;
    }
    this.injector
      .get(DfUndoToastService)
      .open(
        text,
        this.t('undo'),
        () =>
          this.change(back(), () =>
            this.snackbar.openSnackBar(this.t('toast.undone'), 'success')
          ),
        !passes
      );
  }

  /**
   * Apply (and adopt) a baseline. Settings are instance-wide, so every
   * other baseline's checks are stale afterwards.
   */
  apply(id: string): Observable<BaselineDetail> {
    this.busy = 'apply';
    const later = countLater(this.detail?.changes ?? [], this.values).length;
    return this.api.apply(id).pipe(
      tap({
        next: d => {
          const name = d.name || this.nameOf(id);
          this.details.clear();
          this.details.set(id, d);
          this.reloadList();
          this.loadRest();
          if (d.scanStarted) {
            // Apply on a never-scanned instance starts the first scan.
            this.scanKicked = true;
            this.watchScan();
          }
          this.refreshMaskingMode();
          if (this.facts || this.factsFailed) this.loadFacts();
          this.toast(
            d.scanStarted
              ? 'toast.appliedScanning'
              : later
                ? 'toast.appliedLater'
                : 'toast.applied',
            { name }
          );
        },
        error: e => this.fail(e),
      }),
      finalize(() => (this.busy = null))
    );
  }

  /** This server remembers the baseline the instance goes by. */
  get canChoose(): boolean {
    return this.has('baseline_chosen');
  }

  choose(id: string, chosen: boolean): void {
    if (this.busy) return;
    this.busy = 'choose';
    this.api
      .choose(id, chosen)
      .pipe(finalize(() => (this.busy = null)))
      .subscribe({
        next: d => {
          if (chosen) {
            for (const [other, was] of this.details) {
              this.details.set(other, { ...was, chosen: false });
            }
          }
          this.details.set(id, d);
          this.baselines =
            this.baselines?.map(b => ({
              ...b,
              chosen: b.id === id ? !!d.chosen : chosen ? false : b.chosen,
            })) ?? null;
          // Another one may count now, or stopped counting.
          this.reloadList();
          this.toast(chosen ? 'toast.chosen' : 'toast.unchosen', {
            name: this.nameOf(id),
          });
        },
        error: e => this.fail(e),
      });
  }

  stopTracking(id: string): void {
    if (this.busy) return;
    this.busy = 'stop';
    const name = this.nameOf(id);
    this.api
      .stopTracking(id)
      .pipe(finalize(() => (this.busy = null)))
      .subscribe({
        next: () => {
          const d = this.details.get(id);
          if (d) this.details.set(id, { ...d, adopted: false });
          if (this.baselines) {
            this.baselines = this.baselines.map(b =>
              b.id === id ? { ...b, adopted: false } : b
            );
          }
          this.loadDetail(id);
          this.toast('toast.stopped', { name });
        },
        error: e => this.fail(e),
      });
  }

  get byCaller(): boolean {
    return !!this.overview?.features?.includes('callers');
  }

  get inactiveWords(): string {
    // Where values are set caller by caller, new keys decide.
    const mode = this.byCaller
      ? 'newKeys'
      : this.maskingMode === 'off'
        ? 'off'
        : 'preview';
    return this.t(`finding.inactive.${mode}`);
  }

  /** What every file and the report say about where they come from. */
  get exportFacts(): ExportFacts {
    const user = this.injector.get(DfUserDataService).userData;
    return {
      instance: location.host,
      preparedBy: [user?.name, user?.email && `(${user.email})`]
        .filter(Boolean)
        .join(' '),
      mode:
        this.byCaller && this.maskingMode
          ? this.maskingMode === 'on'
            ? 'new keys covered'
            : 'new keys real'
          : this.maskingMode,
      at: new Date().toISOString(),
      inactive: this.inactiveWords,
      empty: this.t('finding.empty'),
      note: c => this.passNote(c),
      cleared: this.facts && clearedByHand(this.facts.all),
    };
  }

  /**
   * Save the checks as this page shows them, in both formats.
   */
  exportReport(id: string, format: ReportFormat): void {
    if (this.busy) return;
    this.busy = format;
    // The mode may have moved since the page opened.
    forkJoin({
      overview: this.masking.overview(true),
      raw: this.api.get(id),
      server: format === 'json' ? this.wholeReport(id) : of(''),
      // They say what a person decided; without them a line would be missing.
      facts: this.facts ? of(this.facts) : this.wholeFacts(),
    })
      .pipe(
        map(({ overview, raw, server, facts }) => {
          this.facts = facts;
          this.factsFailed = false;
          this.setOverview(overview);
          this.details.set(id, raw);
          const d = this.detailOf(id) ?? raw;
          return format === 'json'
            ? exportJson(server, d, this.exportFacts)
            : exportCsv(d, this.exportFacts, this.t('disclaimer'));
        }),
        finalize(() => (this.busy = null))
      )
      .subscribe({
        next: text => {
          const file = `dreamfactory-${id}-baseline-${today()}.${format}`;
          saveRawAsFile(text, file, format);
          this.toast('toast.exported', { file });
        },
        error: e => {
          if (e instanceof MissingParts) {
            const parts = this.partNames(e.parts);
            this.snackbar.openSnackBar(
              this.t('toast.notExported', { parts }),
              'warning'
            );
          } else this.fail(parseTextError(e));
        },
      });
  }

  /** The report of the server; fails while it could not read all of it. */
  private wholeReport(id: string): Observable<string> {
    const lacking = (text: string) => incompleteIn(text).length > 0;
    return this.api.report(id, 'json').pipe(
      switchMap(text =>
        lacking(text) ? this.api.report(id, 'json') : of(text)
      ),
      map(text => {
        if (lacking(text)) throw new MissingParts(incompleteIn(text));
        return text;
      })
    );
  }

  private wholeFacts(): Observable<MaskingFacts> {
    return askedTwice(() =>
      this.injector.get(DfMaskingImpactService).load()
    ).pipe(
      switchMap(facts =>
        facts ? of(facts) : throwError(() => new MissingParts(['columns']))
      )
    );
  }

  private reloadList(): void {
    this.api.list().subscribe({
      next: list => (this.baselines = list),
      error: () => undefined,
    });
  }

  private nameOf(id: string): string {
    return this.baselines?.find(b => b.id === id)?.name ?? id;
  }

  toast(key: string, params?: Record<string, unknown>): void {
    this.snackbar.openSnackBar(this.t(key, params), 'success');
  }

  fail(e: unknown): void {
    this.snackbar.openError(isAppError(e) ? e : normalizeError(e));
  }
}

/**
 * A text-typed request's error body is the raw JSON string. Parse it back
 * into DreamFactory's error envelope so the toast carries the server's
 * message, not a generic status line. Works on the raw HttpErrorResponse
 * and on the AppError the error interceptor already made of it (toast-off
 * requests reach the store normalized, with the string body in `raw`).
 */
export function parseTextError(e: unknown): unknown {
  if (isAppError(e)) {
    const body = typeof e.raw === 'string' ? parseJson(e.raw) : null;
    if (!body) return e;
    const parsed = normalizeError(
      new HttpErrorResponse({ error: body, status: e.status, url: e.url }),
      { url: e.url, method: e.method }
    );
    return parsed.message.startsWith('errors.') ? e : parsed;
  }
  if (!(e instanceof HttpErrorResponse) || typeof e.error !== 'string') {
    return e;
  }
  const body = parseJson(e.error);
  return body
    ? new HttpErrorResponse({
        error: body,
        headers: e.headers,
        status: e.status,
        statusText: e.statusText,
        url: e.url ?? undefined,
      })
    : e;
}

function parseJson(text: string): object | null {
  try {
    const body: unknown = JSON.parse(text);
    return body && typeof body === 'object' ? body : null;
  } catch {
    return null;
  }
}
