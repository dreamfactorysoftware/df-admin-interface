import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, Injector, NgZone, inject, signal } from '@angular/core';
import {
  Observable,
  catchError,
  forkJoin,
  fromEvent,
  map,
  merge,
  of,
  shareReplay,
  switchMap,
  take,
} from 'rxjs';
import {
  Kept,
  isKept,
  needsLook,
  nowFor,
  relatedOf,
  turnedDown,
  recordedSince,
} from '../calls/call-words';
import { Call, LoggedChange, Used } from '../calls/calls.types';
import { DfCallContextService } from '../calls/df-call-context.service';
import { inText } from '../calls/when';
import { daysAgo } from '../calls/df-call-counts.service';
import { DfCallsService } from '../calls/df-calls.service';
import { isFailing } from 'src/app/adf-alerts/alert-basics';
import type { AlertChannel } from 'src/app/adf-alerts/df-alert-channels.service';
import { SERVICE_GROUPS } from '../constants/serviceGroups';
import { BASE_URL } from '../constants/urls';
import { withoutOwnCalls } from '../live/own-calls';
import { DfRealValuesService } from '../access/df-real-values.service';
import { DfAccessUsageService } from '../services/df-access-usage.service';
import { DfSystemConfigDataService } from '../services/df-system-config-data.service';
import { DfUserDataService } from '../services/df-user-data.service';
import { ROUTES } from '../types/routes';
import { parseDfDate } from '../utilities/access-usage';
import { getAllRecords } from '../utilities/all-records';
import { silent } from '../utilities/http-contexts';
import { filterUserServices } from '../utilities/user-services';
import {
  AlertLogRow,
  Names,
  ServiceReportRow,
  StampedRecord,
  MaskingEvent,
  authorOf,
  changesFromChangeLog,
  changesFromLog,
  changesFromMasking,
  changesFromRecords,
  changesFromReport,
  creditKeys,
  mergeChanges,
  withoutDeadLinks,
  inOrder,
  newsFromChanges,
  stillThere,
} from './news.logic';
import {
  Answer,
  ApiAnswer,
  ApiUse,
  Change,
  ChangeAnswer,
  KeyUse,
  News,
  NewsItem,
  RecordType,
} from './news.types';
import {
  Period,
  Proof,
  Rights,
  Trouble,
  causeOf,
  isMissing,
  joinRefusals,
  periodOf,
  startedAt,
  stopOf,
  troubleNews,
  troubles,
  unseen,
} from './news-calls';
import { Ticked, isTicked, tickedIn, withTick } from './ticked';
import { VisitRecord, stepVisit } from './visit';

const DAY = 86_400_000;
const FRESH_MS = 20_000;
/** How often the end of the visit is noted while somebody works. */
const NOTE_MS = 5 * 60_000;
const VISIT_NAME = 'ui_visit';
const TICKED_NAME = 'ui_notices';
const FIRST_LOOK_DAYS = 7;
const BUILT_IN_KEYS = ['admin', 'api_docs', 'file_manager'];
/** The apps this interface signs in with, as the statistics call them. */
const OWN_APPS = ['admin_ui', 'builtin_key'];
const PAGE = 100;
/** The table of APIs counts the same days. */
const COUNT_DAYS = 7;
/** Whether a refusal matters depends on what came before. */
const LOOK_BACK_DAYS = 30;
/** Read from the logs for one look at Home or at the changes. */
const MAX_CALLS = 600;
const MAX_CHANGES = 1000;
/** Lines on Home whose cause is looked up. */
const MAX_LOOKED_AT = 8;

const STAMPS = 'created_date,last_modified_date';
const AUTHORS = 'created_by_id,last_modified_by_id';
/** What is read per kind of record: the fields that exist there, no more. */
const SOURCES: Array<[type: RecordType, resource: string, fields: string]> = [
  ['role', 'role', `id,name,is_active,${STAMPS},${AUTHORS}`],
  ['api', 'service', `id,name,is_active,${STAMPS},${AUTHORS}`],
  ['key', 'app', `id,name,is_active,role_id,${STAMPS},${AUTHORS}`],
  ['limit', 'limit', `id,name,is_active,${STAMPS}`],
  [
    'user',
    'user',
    `id,name,email,is_active,last_login_date,${STAMPS},${AUTHORS}`,
  ],
  [
    'admin',
    'admin',
    `id,name,email,is_active,last_login_date,${STAMPS},${AUTHORS}`,
  ],
  ['script', 'event_script', `name,is_active,${STAMPS},${AUTHORS}`],
  ['task', 'scheduler', `id,name,is_active,${STAMPS},${AUTHORS}`],
  ['cors', 'cors', `id,path,${STAMPS},${AUTHORS}`],
  ['lookup', 'lookup', `id,name,${STAMPS},${AUTHORS}`],
  ['template', 'email_template', `id,name,${STAMPS},${AUTHORS}`],
];

interface ServiceRow {
  id: number;
  name: string;
  label?: string;
  type: string;
  createdById?: number | null;
}
interface AppRow extends StampedRecord {
  id: number;
  name: string;
}
interface RoleRow {
  id: number;
  isActive?: boolean;
  roleServiceAccessByRoleId?: Array<{
    serviceId: number | null;
    component: string | null;
    verbMask: number;
    requestorMask: number;
  }>;
}
interface StatRow {
  day: number;
  serviceName: string;
  status?: number | string;
  appClass?: string;
  value: number;
}
interface Services {
  rows: ServiceRow[];
  find: Names['service'];
}
/** A read that did not work out: `gone` = not there for this admin. */
interface Failed {
  failed: 'gone' | 'error';
}

const failed = (r: unknown): r is Failed =>
  !!r && typeof r === 'object' && 'failed' in r;

/** What happened on the instance. */
@Injectable({ providedIn: 'root' })
export class DfNewsService {
  private http = inject(HttpClient);
  private zone = inject(NgZone);
  private injector = inject(Injector);
  private usage = inject(DfAccessUsageService);
  private userData = inject(DfUserDataService);
  private systemConfig = inject(DfSystemConfigDataService);
  private calls = inject(DfCallsService);
  private context = inject(DfCallContextService);

  private cache = new Map<string, { at: number; read: Observable<unknown> }>();
  private userId?: number;
  private visit: VisitRecord | null = null;
  /** Notices this person has dealt with. */
  private readonly ticked = signal<Ticked>([]);
  private notedAt = 0;
  private listening = false;

  constructor() {
    this.userData.userData$.subscribe(user => {
      if (user?.id === this.userId) return;
      this.userId = user?.id;
      this.visit = null;
      this.ticked.set([]);
      this.notedAt = 0;
      this.cache.clear();
    });
  }

  /**
   * What went wrong, stopped keys that are still used, and what was changed.
   * Without a date: the last seven days, for an admin who is here for the
   * first time.
   */
  since(from: Date | null): Observable<News> {
    const start = from ?? new Date(Date.now() - FIRST_LOOK_DAYS * DAY);
    // Whole minutes, so that a first look asks the same question twice.
    const slot = Math.floor(start.getTime() / 60_000);
    return this.once(`since-${slot}`, () =>
      forkJoin({
        keys: this.keys(),
        changes: this.changes(start),
        log: this.alertLog(),
        channels: this.get<AlertChannel>('/_internal/alerts/channels'),
        read: this.troubleSince(start).pipe(
          catchError(() => of('unread' as const))
        ),
      }).pipe(
        switchMap(({ keys, changes, log, channels, read }) => {
          const calls = read === 'unread' ? null : read;
          // The log says it better, and without what was tried from here.
          const known = calls && (calls.since ?? new Date());
          const early = keys.rows.filter(
            ({ others }) =>
              !known || (others.lastDeniedAt && others.lastDeniedAt < known)
          );
          return this.refusedBy(
            early.map(k => ({ ...k, ...k.others })),
            start
          ).pipe(
            map((refusing): News => {
              const items = inOrder([
                ...(calls?.items ?? []),
                ...newsOfKeys(
                  early.filter(key => !calls?.keys.has(key.id)),
                  start,
                  refusing
                ),
                ...newsFromChanges(changes.rows, this.userData.userData?.email),
                ...newsOfAlerts(
                  failed(log) ? [] : log,
                  start,
                  failed(channels) ? [] : channels
                ),
              ]).map(item => sinceThen(item, start));
              // Nothing found is only good news when everything was read.
              if (
                !items.length &&
                (keys.missing.length ||
                  changes.missing.length ||
                  read === 'unread' ||
                  calls?.whole === false ||
                  (failed(log) && log.failed === 'error'))
              ) {
                throw new Error('news');
              }
              return {
                items,
                recorded: !!calls,
                callsSince: known && known > start ? known : null,
                changesSince: changes.since ?? null,
              };
            })
          );
        })
      )
    );
  }

  /** When this admin was last here (before this visit), or null. */
  lastVisit(): Observable<Date | null> {
    return this.note().pipe(
      map(visit => (visit?.previous ? new Date(visit.previous) : null))
    );
  }

  /** Every key and what it did. */
  keys(): Observable<Answer<KeyUse> & { counted: boolean }> {
    return this.once('keys', () =>
      forkJoin({
        usage: this.usage.load('app', { own: true }),
        apps: this.apps(),
        roles: this.get<StampedRecord>(
          'system/role?fields=id,is_active,last_modified_date'
        ),
        services: this.services(),
      }).pipe(
        map(({ usage, apps, roles, services }) => {
          if (!usage.available) {
            return { rows: [], missing: ['Calls of keys'], counted: false };
          }
          const app = new Map(
            (failed(apps) ? [] : apps).map(a => [a.id, a] as const)
          );
          const roleEdit = new Map(
            (failed(roles) ? [] : roles).map(r => [
              r.id,
              parseDfDate(r.lastModifiedDate),
            ])
          );
          const off = new Set(
            (failed(roles) ? [] : roles)
              .filter(r => r.isActive === false)
              .map(r => r.id)
          );
          const rows = [...usage.rows.values()].map((u): KeyUse => {
            const record = app.get(u.subjectId);
            const clean = withoutOwnCalls(u);
            const denied = parseDfDate(clean.lastDeniedAt);
            const edited = parseDfDate(record?.lastModifiedDate);
            const after = (date: Date | null | undefined) =>
              !!denied && (!date || denied > date);
            return {
              id: u.subjectId,
              name: u.name ?? '',
              active: u.isActive !== false,
              createdAt: parseDfDate(record?.createdDate),
              roleActive: !off.has(record?.roleId ?? 0),
              builtIn: isInstalled({
                name: u.name ?? '',
                createdById: record?.createdById,
              }),
              lastUsedAt: parseDfDate(u.lastUsedAt),
              lastService: u.lastService
                ? services.find(u.lastService).label
                : null,
              lastStatus: u.lastStatus,
              lastDeniedAt: parseDfDate(u.lastDeniedAt),
              // Without the date of the edit nobody can tell whether the call
              // came before or after it.
              calledWhileStopped:
                u.isActive === false && !!edited && after(edited),
              refusalOpen:
                after(edited) && after(roleEdit.get(record?.roleId ?? 0)),
              calls: u.requests30d,
              others: {
                lastUsedAt: parseDfDate(clean.lastUsedAt),
                lastDeniedAt: denied,
                calls: clean.requests30d,
              },
              services: (u.topServices ?? []).map(t => ({
                ...t,
                label: services.find(t.service).label,
              })),
            };
          });
          return {
            rows,
            missing: [],
            counted: usage.meta?.ledgerAvailable !== false,
          };
        })
      )
    );
  }

  /**
   * Who changed what, newest first, this admin's own changes included. Where
   * the server has a log of changes that is the only source, so that this and
   * the list of changes say the same; else it is what records still tell.
   */
  changes(from: Date): Observable<ChangeAnswer> {
    const slot = Math.floor(from.getTime() / 60_000);
    return this.once(`changes-${slot}`, () =>
      this.calls
        .collect(
          paging => this.calls.changes({ since: from, ...paging }),
          MAX_CHANGES
        )
        .pipe(
          catchError(() => of('unread' as const)),
          switchMap((log): Observable<ChangeAnswer> => {
            if (!log) return this.tracesOfChanges(from);
            if (log === 'unread') return of({ rows: [], missing: ['changes'] });
            const { rows, since } = log;
            const byCaller = rows.some(({ type }) => type === 'masking')
              ? this.injector
                  .get(DfRealValuesService)
                  .read()
                  .pipe(map(values => !!values?.byCaller))
              : of(false);
            return forkJoin([this.names(), byCaller]).pipe(
              map(([names, is]) => ({
                rows: withoutDeadLinks(
                  changesFromChangeLog(stillThere(rows), {
                    ...names,
                    byCaller: is,
                  })
                ),
                missing: [],
                since: since && since > from ? since : null,
              }))
            );
          })
        )
    );
  }

  /** Without a change log. */
  private tracesOfChanges(from: Date): Observable<Answer<Change>> {
    const slot = Math.floor(from.getTime() / 60_000);
    const since = stamp(from);
    return this.once(`traces-${slot}`, () =>
      this.resources().pipe(
        switchMap(known => {
          const there = (name: string) => !known.size || known.has(name);
          return forkJoin({
            log: this.alertLog(),
            report: there('service_report')
              ? this.get<ServiceReportRow>(
                  `system/service_report?filter=created_date>'${since}'&order=id desc&limit=${PAGE}`
                )
              : of<Failed>({ failed: 'gone' }),
            admins: this.get<StampedRecord>(
              'system/admin?fields=id,name,email,created_date'
            ),
            masking: this.get<MaskingEvent>(
              'system/data_masking/activity?kind=mode,decision,rule,access,baseline&limit=200'
            ),
            services: this.services(),
            apps: this.apps(),
            records: forkJoin(
              SOURCES.map(([type, resource, fields]) =>
                (there(resource)
                  ? this.get<StampedRecord>(
                      `system/${resource}?filter=last_modified_date>'${since}'` +
                        `&fields=${fields}&order=last_modified_date desc&limit=${PAGE}`
                    )
                  : of<Failed>({ failed: 'gone' })
                ).pipe(map(rows => [type, rows] as const))
              )
            ),
          });
        }),
        switchMap(read =>
          this.people(read.admins, read.records).pipe(
            map(people => ({ ...read, people }))
          )
        ),
        map(read => {
          const { log, report, admins, services, apps, records, people } = read;
          const names = namesOf(people, services);
          const missing: string[] = [];
          const rowsOf = <T>(r: T[] | Failed, what: string): T[] => {
            if (!failed(r)) return r;
            if (r.failed === 'error') missing.push(what);
            return [];
          };
          const changes = mergeChanges([
            changesFromLog(rowsOf(log, 'the alert log'), names),
            changesFromReport(rowsOf(report, 'API changes'), names),
            changesFromMasking(
              rowsOf(read.masking, 'data masking changes'),
              name => {
                const p = [...people.values()].find(p => p.name === name);
                return { ref: p?.email ?? name, name };
              }
            ),
            ...records.map(([type, rows]) =>
              changesFromRecords(
                type,
                rowsOf(rows, `${WORDS[type] ?? type} changes`),
                names
              )
            ),
          ]);
          creditKeys(
            changes,
            new Map(
              (failed(apps) ? [] : apps).map(a => [a.name, a.roleId ?? 0])
            )
          );
          const installed = Math.min(
            ...[
              ...(failed(admins) ? [] : admins),
              ...(failed(apps) ? [] : apps),
            ].map(r => parseDfDate(r.createdDate)?.getTime() ?? Infinity)
          );
          return {
            rows: changes.filter(
              c =>
                c.at >= from &&
                // What the installer made is no news.
                (c.by ||
                  installed === Infinity ||
                  c.at.getTime() > installed + 2 * 60_000)
            ),
            missing: [...new Set(missing)],
          };
        })
      )
    );
  }

  /** Calls per API and day from the statistics, for a server without a log of
   *  calls; see DfCallCountsService. */
  apiCalls(days: number): Observable<ApiAnswer> {
    return this.once(`calls-${days}`, () => {
      const today = Date.now();
      const dates = Array.from(
        { length: days },
        (_, i) => new Date(today - (days - 1 - i) * DAY)
      );
      const range = `from=${isoDay(dates[0])}&to=${isoDay(dates[days - 1])}`;
      const read = (view: string, group: string) =>
        this.get<StatRow>(
          `system/statistics/daily?${range}&view=${view}&group_by=${group}`
        );
      return forkJoin({
        // An answer from 400 up is in both when the call got as far as the API.
        calls: read('calls', 'service,status,app_class'),
        failures: read('failed', 'service,status,app_class'),
        services: this.services(),
      }).pipe(
        map(({ calls, failures, services }) => {
          const missing: string[] = [];
          if (failed(calls)) {
            const gone = calls.failed === 'gone';
            return {
              rows: [],
              missing: gone ? [] : ['Calls of APIs'],
              dates,
              counted: !gone,
            };
          }
          if (failed(failures)) missing.push('Refused calls of APIs');
          const own = filterUserServices(services.rows);
          const column = new Map(dates.map((d, i) => [dayNumber(d), i]));
          const rows = new Map(
            own.map(s => [
              s.name,
              {
                name: s.name,
                ...services.find(s.name),
                days: dates.map(() => 0),
                calls: 0,
                refused: 0,
                errors: 0,
              } as ApiUse,
            ])
          );
          const all = failed(failures)
            ? calls
            : [...calls.filter(row => !isFailure(row)), ...failures];
          for (const row of all) {
            const api = rows.get(row.serviceName);
            const at = column.get(Number(row.day));
            if (
              !api ||
              at === undefined ||
              OWN_APPS.includes(row.appClass ?? '')
            ) {
              continue;
            }
            const n = Number(row.value);
            api.days[at] += n;
            api.calls += n;
            if (isRefusal(row)) api.refused += n;
            else if (isFailure(row)) api.errors += n;
          }
          return {
            rows: [...rows.values()].sort(
              (a, b) => b.calls - a.calls || a.label.localeCompare(b.label)
            ),
            missing,
            dates,
            counted: true,
          };
        })
      );
    });
  }

  /** Every API by name, as the pages call it. */
  apiNames(): Observable<Array<{ name: string; label: string }>> {
    return this.services().pipe(
      map(({ rows }) =>
        filterUserServices(rows)
          .map(({ name, label }) => ({ name, label: label || name }))
          .sort((a, b) => a.label.localeCompare(b.label))
      )
    );
  }

  /** Where the page of an API is, by its name. */
  apiLinks(): Observable<(name: string) => string | null> {
    return this.services().pipe(
      map(
        ({ find }) =>
          name =>
            find(name).link
      )
    );
  }

  /** Read everything again the next time. */
  forget(): void {
    this.cache.clear();
  }

  // ─── News ─────────────────────────────────────────────────────────────

  /** Calls that got no answer, from the log; null where there is none. */
  private troubleSince(from: Date): Observable<{
    items: NewsItem[];
    /** The keys they are about. */
    keys: Set<number | null>;
    since: Date | null;
    /** Nothing is left out. */
    whole: boolean;
  } | null> {
    return this.calls
      .collect(
        paging =>
          this.calls.calls({
            since: from,
            outcome: ['refused', 'limited', 'failed'],
            console: false,
            ...paging,
          }),
        MAX_CALLS
      )
      .pipe(
        switchMap(page => {
          if (!page) return of(null);
          const complete = page.before === null;
          const since = recordedSince(page);
          return forkJoin({
            keys: this.keys(),
            apps: this.apps(),
            services: this.services(),
            further: complete
              ? of({ rows: page.rows, whole: true })
              : this.further(page.rows, from),
          }).pipe(
            switchMap(({ keys, apps, services, further }) => {
              const { rows, whole } = further;
              const told = (items: NewsItem[]) => ({
                items,
                keys: new Set(rows.map(call => call.appId)),
                since,
                whole,
              });
              // The list of keys says how they are, also without any usage.
              const now = failed(apps)
                ? new Map(keys.rows.map(k => [k.id, k]))
                : new Map(
                    apps.map(a => [
                      a.id,
                      {
                        name: a.name,
                        active: a.isActive !== false,
                        builtIn: isInstalled(a),
                        createdAt: parseDfDate(a.createdDate),
                      },
                    ])
                  );
              // Without the list nobody can tell that a key is gone.
              const gone = (id: number | null) =>
                id !== null && !failed(apps) && !apps.some(a => a.id === id);
              const found = troubles(
                rows,
                complete,
                now,
                this.userData.userData?.id
              ).filter(
                // What a deleted key ran into is over, unless it still calls.
                t =>
                  !(gone(t.appId) || t.until) || t.calls[0].reason === 'old_key'
              );
              if (!found.length) return of(told([]));
              return forkJoin([this.rights(found), this.period(from)]).pipe(
                switchMap(([rights, period]) =>
                  forkJoin(
                    found.map((t, i) =>
                      // More than are shown need no closer look.
                      (i < MAX_LOOKED_AT
                        ? this.proofOf(t, period, rights)
                        : of<Proof>({})
                      ).pipe(
                        map(proof => ({
                          trouble: t,
                          item: troubleNews(
                            t,
                            proof,
                            services.find(t.service).label,
                            t.until ? undefined : now.get(t.appId ?? 0),
                            period,
                            gone(t.appId) || !!t.until
                          ),
                        }))
                      )
                    )
                  ).pipe(map(lines => told(joinRefusals(lines, period))))
                )
              );
            })
          );
        })
      );
  }

  /** Every line has the numbers of the same time, however long ago the last
   *  visit was. */
  private period(from: Date): Observable<Period> {
    const span = periodOf(from, daysAgo(COUNT_DAYS));
    return this.calls.summary({ since: span.start }).pipe(
      catchError(() => of(null)),
      map(sums => ({
        ...span,
        used: sums && sums.rows,
        atLeast: !!sums?.truncated,
        read: from,
      }))
    );
  }

  /** The newest calls were not all: one of each kind behind them. */
  private further(
    rows: Call[],
    from: Date
  ): Observable<{ rows: Call[]; whole: boolean }> {
    const since = from;
    return this.calls.summary({ since }).pipe(
      switchMap(sums => {
        if (!sums) return of({ rows, whole: false });
        const behind = unseen(sums.rows, rows);
        const asked = behind.slice(0, MAX_LOOKED_AT);
        const whole = !sums.truncated && asked.length === behind.length;
        if (!asked.length) return of({ rows, whole });
        return forkJoin(
          asked.map(({ used, outcome }) =>
            this.calls.calls({
              since,
              appId: used.appId ?? undefined,
              service: used.service,
              table: used.table ?? undefined,
              verb: used.verb,
              outcome: [outcome],
              console: false,
              limit: 1,
            })
          )
        ).pipe(
          map(pages => ({
            rows: [
              ...new Map(
                [...rows, ...pages.flatMap(p => p?.rows ?? [])].map(c => [
                  c.id,
                  c,
                ])
              ).values(),
            ].sort((a, b) => b.id - a.id),
            whole,
          }))
        );
      }),
      catchError(() => of({ rows, whole: false }))
    );
  }

  /** Roles as they are, and what changed in them and in the keys lately. */
  private rights(found: Trouble[]): Observable<{
    now: Rights | null;
    changes: LoggedChange[];
    who: (change: LoggedChange) => string | null;
    active: Set<number>;
    kept: Kept[];
    used: Used[] | null;
  }> {
    const nothing = {
      now: null,
      changes: [],
      who: () => null,
      active: new Set<number>(),
      kept: [],
      used: null,
    };
    if (!found.some(t => ['refused', 'stopped'].includes(t.kind))) {
      return of(nothing);
    }
    return forkJoin({
      page: this.calls.changes({ type: 'role,key', limit: 200 }),
      kept: this.context.loadKept(),
      // As far back as the list of keys looks.
      used: this.calls
        .used({ since: daysAgo(LOOK_BACK_DAYS) })
        .pipe(catchError(() => of(null))),
      names: this.names(),
      services: this.services(),
      apps: this.apps(),
      roles: this.get<RoleRow>(
        'system/role?fields=id,is_active&related=role_service_access_by_role_id'
      ),
    }).pipe(
      map(({ page, names, services, apps, roles, kept, used }) => {
        if (!page) return nothing;
        const me = this.userData.userData?.id;
        const named = new Map(services.rows.map(s => [s.id, s.name]));
        return {
          changes: page.rows,
          kept,
          used,
          active: new Set(
            (failed(apps) ? [] : apps)
              .filter(a => a.isActive !== false)
              .map(a => a.id)
          ),
          who: (change: LoggedChange) =>
            change.actorId !== null && change.actorId === me
              ? 'You'
              : (authorOf(change, names)?.name ?? null),
          now:
            failed(apps) || failed(roles) || !services.rows.length
              ? null
              : {
                  roleOf: new Map(apps.map(a => [a.id, a.roleId ?? null])),
                  roles: new Map(
                    roles.map(r => [
                      r.id,
                      {
                        active: r.isActive !== false,
                        rows: (r.roleServiceAccessByRoleId ?? []).map(row => ({
                          service: row.serviceId
                            ? (named.get(row.serviceId) ?? `#${row.serviceId}`)
                            : null,
                          component: row.component,
                          verbMask: row.verbMask,
                          requestorMask: row.requestorMask,
                        })),
                      },
                    ])
                  ),
                },
        };
      }),
      catchError(() => of(nothing))
    );
  }

  /** Whether it ever worked, what took it away, and whether it exists. */
  private proofOf(
    t: Trouble,
    period: Period,
    {
      now,
      changes,
      who,
      active,
      kept,
      used,
    }: {
      now: Rights | null;
      changes: LoggedChange[];
      who: (change: LoggedChange) => string | null;
      active: Set<number>;
      kept: Kept[];
      used: Used[] | null;
    }
  ): Observable<Proof> {
    const [last] = t.calls;
    if (t.kind === 'stopped') {
      if (t.appId === null) return of({});
      const { appId } = t;
      return this.calls
        .collect(
          paging =>
            this.calls.calls({
              appId,
              outcome: ['refused'],
              since: period.start,
              console: false,
              ...paging,
            }),
          MAX_CALLS
        )
        .pipe(
          catchError(() => of(null)),
          map(off => ({
            off,
            cause: stopOf(appId, changes, who),
            deletedAt: changes.find(
              ({ type, action, recordId }) =>
                type === 'key' &&
                action === 'deleted' &&
                Number(recordId) === appId
            )?.at,
          }))
        );
    }
    if (t.appId === null || !['refused', 'failed'].includes(t.kind)) {
      return of({});
    }
    const { table } = t;
    // The table that was turned down, which can be a related one.
    const at = t.kind === 'refused' ? turnedDown(last) : null;
    const related = relatedOf(last);
    return forkJoin({
      answered: this.calls
        .collect(
          paging =>
            this.calls.calls({
              appId: t.appId ?? undefined,
              service: t.service,
              table: table ?? undefined,
              verb: last.verb,
              outcome: ['ok'],
              ...paging,
            }),
          1,
          {
            only: call =>
              !call.console &&
              call.table === table &&
              // Without the related records it was another question.
              (!related || relatedOf(call) === related),
            pages: 1,
          }
        )
        .pipe(
          map(page => page?.rows[0] ?? null),
          catchError(() => of(null))
        ),
      tables: at?.table
        ? this.services().pipe(
            // A deleted API has no tables to ask for.
            switchMap(({ rows }) =>
              rows.some(({ name }) => name === at.service)
                ? this.get<string>(
                    `${encodeURIComponent(at.service)}/_table?as_list=true`
                  )
                : of(null)
            )
          )
        : of(null),
    }).pipe(
      map(({ answered, tables }) => ({
        answered,
        tables: !tables || failed(tables) ? null : tables,
        look: this.needsLook(
          t,
          answered,
          !tables || failed(tables) || !at?.table
            ? null
            : !isMissing(at.table, tables),
          now,
          active,
          kept,
          used
        ),
        cause:
          answered && now && t.kind === 'refused' && answered.id < last.id
            ? causeOf(
                at ?? last,
                answered.at,
                startedAt(t, answered),
                now,
                changes,
                who
              )
            : null,
      }))
    );
  }

  private needsLook(
    t: Trouble,
    answered: Call | null,
    exists: boolean | null,
    now: Rights | null,
    active: Set<number>,
    kept: Kept[],
    used: Used[] | null
  ): boolean {
    const [last] = t.calls;
    const roleId = now?.roleOf.get(t.appId as number) ?? null;
    const role = roleId === null ? undefined : now?.roles.get(roleId);
    return !!needsLook(
      { calls: t.calls, last },
      {
        now: nowFor(last, {
          active: active.has(t.appId as number),
          roleId,
          roleActive: !!role?.active,
          rows: role?.rows ?? [],
          accessKnown: !!now,
        }),
        kept: kept.some(choice => isKept(choice, last)),
        used: [
          ...(used ?? []),
          ...(answered
            ? [
                {
                  ...last,
                  ok: 1,
                  refused: 0,
                  limited: 0,
                  failed: 0,
                  rows: 0,
                  firstAt: answered.at,
                  lastAt: answered.at,
                },
              ]
            : []),
        ],
        exists,
        today: new Date(),
      }
    );
  }

  /** Days (as numbers) with the APIs that refused calls on them. */
  private refusedBy(
    keys: KeyUse[],
    from: Date
  ): Observable<Map<number, string[]>> {
    const wanted = keys.some(
      k =>
        !k.builtIn &&
        !k.calledWhileStopped &&
        k.lastDeniedAt &&
        k.lastDeniedAt > from
    );
    if (!wanted) return of(new Map());
    return forkJoin([
      this.get<StatRow>(
        `system/statistics/daily?from=${isoDay(from)}&to=${isoDay(new Date())}` +
          `&view=failed&group_by=service,status`
      ),
      this.services(),
    ]).pipe(
      map(([rows, services]) => {
        const days = new Map<number, string[]>();
        const own = new Set(filterUserServices(services.rows).map(s => s.name));
        for (const row of failed(rows) ? [] : rows) {
          if (!isRefusal(row) || !own.has(row.serviceName)) continue;
          const { label } = services.find(row.serviceName);
          const names = days.get(Number(row.day)) ?? [];
          if (!names.includes(label)) names.push(label);
          days.set(Number(row.day), names);
        }
        return days;
      })
    );
  }

  // ─── Visits ───────────────────────────────────────────────────────────

  /** Notes that somebody is here and gives the visit as it now stands. */
  private note(): Observable<VisitRecord | null> {
    if (this.visit && Date.now() - this.notedAt < NOTE_MS) {
      return of(this.visit);
    }
    this.listen();
    const user = this.userId;
    // The list, not the record: a missing record is a 404.
    return this.once('visit', () =>
      this.get<{ name: string; value: unknown }>('user/custom').pipe(
        map(rows => {
          if (failed(rows) || user !== this.userId) return this.visit;
          const valueOf = (name: string) =>
            rows.find(r => r.name === name)?.value ?? null;
          this.ticked.set(tickedIn(valueOf(TICKED_NAME)));
          this.visit = stepVisit(
            valueOf(VISIT_NAME) as VisitRecord | null,
            Date.now()
          );
          this.notedAt = Date.now();
          this.save(VISIT_NAME, this.visit);
          return this.visit;
        })
      )
    );
  }

  isTicked = (item: NewsItem): boolean => isTicked(this.ticked(), item);

  /** Dealt with, for this person only. Returns the way back. */
  tick(item: NewsItem): () => void {
    const before = this.ticked();
    const set = (ticked: Ticked) => {
      this.ticked.set(ticked);
      this.save(TICKED_NAME, ticked);
    };
    set(withTick(before, item));
    return () => set(before);
  }

  private save(name: string, value: unknown): void {
    this.http
      .post(
        `${BASE_URL}/user/custom`,
        { resource: [{ name, value }] },
        { context: silent() }
      )
      .pipe(catchError(() => of(null)))
      .subscribe();
  }

  private listen(): void {
    if (this.listening) return;
    this.listening = true;
    this.zone.runOutsideAngular(() =>
      merge(
        fromEvent(window, 'pointerdown', { passive: true }),
        fromEvent(window, 'keydown', { passive: true })
      ).subscribe(() => {
        if (this.userId && Date.now() - this.notedAt >= NOTE_MS) {
          this.zone.run(() => this.note().subscribe());
        }
      })
    );
  }

  // ─── Reads ────────────────────────────────────────────────────────────

  private alertLog = () =>
    this.once('log', () => this.get<AlertLogRow>('/_internal/alerts/log'));

  private apps = () =>
    this.once('apps', () =>
      getAllRecords<AppRow>(
        this.http,
        `${BASE_URL}/system/app`,
        {
          fields:
            'id,name,is_active,role_id,created_by_id,created_date,last_modified_date',
        },
        silent()
      ).pipe(catchError(giveUp))
    );

  private services(): Observable<Services> {
    return this.once('services', () =>
      forkJoin([
        this.get<ServiceRow>(
          'system/service?fields=id,name,label,type,created_by_id'
        ),
        this.get<{ name: string; group: string }>(
          'system/service_type?fields=name,group'
        ),
      ]).pipe(
        map(([services, types]) => {
          const rows = failed(services) ? [] : services;
          const groups = new Map(
            (failed(types) ? [] : types).map(t => [t.name, t.group])
          );
          const byName = new Map(rows.map(s => [s.name, s]));
          return {
            rows,
            find: (name: string) => {
              const s = byName.get(name);
              return {
                label: s?.label || name,
                link: s ? serviceLink(s, groups.get(s.type)) : null,
              };
            },
          };
        })
      )
    );
  }

  private names(): Observable<Names> {
    return forkJoin([
      this.get<StampedRecord>('system/admin?fields=id,name,email,created_date'),
      this.services(),
    ]).pipe(
      switchMap(([admins, services]) =>
        this.people(admins, []).pipe(map(people => namesOf(people, services)))
      )
    );
  }

  /** Everybody by id and by address: admins, and the users an edit names. */
  private people(
    admins: StampedRecord[] | Failed,
    records: ReadonlyArray<readonly [RecordType, StampedRecord[] | Failed]>
  ): Observable<Map<number | string, StampedRecord>> {
    const people = new Map<number | string, StampedRecord>();
    const add = (rows: StampedRecord[] | Failed) => {
      for (const p of failed(rows) ? [] : rows) {
        if (p.id) people.set(p.id, p);
        if (p.email) people.set(p.email, p);
      }
    };
    const me = this.userData.userData;
    if (me) add([{ id: me.id, name: me.name, email: me.email }]);
    add(admins);
    const unknown = new Set<number>();
    for (const [type, rows] of records) {
      if (type === 'user') add(rows);
      for (const r of failed(rows) ? [] : rows) {
        for (const id of [r.createdById, r.lastModifiedById]) {
          if (id && !people.has(id)) unknown.add(id);
        }
      }
    }
    return unknown.size
      ? this.get<StampedRecord>(
          `system/user?ids=${[...unknown].join()}&fields=id,name,email&continue=true`
        ).pipe(
          map(rows => {
            add(rows);
            return people;
          })
        )
      : of(people);
  }

  /** What this license and build have; empty when unknown. */
  private resources(): Observable<Set<string>> {
    const known = this.systemConfig.system.resource;
    const read = known.length
      ? of(this.systemConfig.system)
      : this.systemConfig.fetchSystemData().pipe(
          take(1),
          catchError(() => of(null))
        );
    return read.pipe(
      map(system => new Set((system?.resource ?? []).map(r => r.name)))
    );
  }

  private get<T>(path: string): Observable<T[] | Failed> {
    const url = path.startsWith('/') ? path : `${BASE_URL}/${path}`;
    return this.http.get<{ resource?: T[] }>(url, { context: silent() }).pipe(
      map(res => res?.resource ?? []),
      catchError(giveUp)
    );
  }

  /** One request for everybody who asks within a few seconds. */
  private once<T>(key: string, read: () => Observable<T>): Observable<T> {
    const known = this.cache.get(key);
    if (known && Date.now() - known.at < FRESH_MS) {
      return known.read as Observable<T>;
    }
    const shared = read().pipe(shareReplay(1));
    this.cache.set(key, { at: Date.now(), read: shared });
    return shared;
  }
}

const WORDS: Partial<Record<RecordType, string>> = {
  api: 'API',
  limit: 'rate limit',
  script: 'event script',
  task: 'scheduled task',
  cors: 'CORS',
  lookup: 'lookup key',
  template: 'email template',
};

function namesOf(
  people: Map<number | string, StampedRecord>,
  services: Services
): Names {
  return {
    person: ref => {
      const p = people.get(ref);
      if (p?.email) return { ref: p.email, name: p.name || p.email };
      // Only some admins may read who the others are.
      return typeof ref === 'number'
        ? { ref: `#${ref}`, name: 'Another admin' }
        : null;
    },
    service: services.find,
  };
}

/** Without a log of calls: a key was refused, but not what it asked for. */
function newsOfKeys(
  keys: KeyUse[],
  from: Date,
  refusing: Map<number, string[]>
): NewsItem[] {
  return keys.flatMap((key): NewsItem[] => {
    const { lastDeniedAt } = key.others;
    if (key.builtIn || !lastDeniedAt || lastDeniedAt <= from) return [];
    const apis = refusing.get(dayNumber(lastDeniedAt)) ?? [];
    const base = {
      tone: 'plain' as const,
      at: lastDeniedAt,
      link: `/api-connections/api-keys/${key.id}`,
    };
    return [
      key.calledWhileStopped
        ? {
            ...base,
            id: `stopped-${key.id}`,
            kind: 'stopped',
            text: `${key.name} is stopped and still being called`,
          }
        : {
            ...base,
            id: `refused-${key.id}`,
            kind: 'refused',
            // The server notes when a key was refused, not where. One API
            // that refused calls that day is a hint, not a fact.
            text:
              apis.length === 1
                ? `${key.name} was refused, probably on ${apis[0]}`
                : `${key.name} was refused`,
            ...(key.active && key.refusalOpen
              ? { action: 'See why' }
              : {
                  detail: key.active
                    ? 'Its access was changed since'
                    : 'Stopped since',
                }),
          },
    ];
  });
}

/** Channels that do not deliver, whenever that began, and agents that ask. */
export function newsOfAlerts(
  log: AlertLogRow[],
  from: Date,
  all: AlertChannel[]
): NewsItem[] {
  const items = all.filter(isFailing).flatMap((channel): NewsItem[] => {
    const { id, name, type, state, last_error } = channel;
    // An older server only has its log to go by.
    if (!state) return [];
    const since = parseDfDate(channel.failing_since);
    const what = type === 'email' ? 'Alert mails' : `Alerts to ${name}`;
    return [
      {
        id: `alert-${id}`,
        kind: 'asks',
        tone: 'needs',
        text:
          state === 'partly'
            ? `${what} do not reach everybody`
            : since
              ? `${what} have not arrived since ${inText(since)}`
              : `${what} do not arrive`,
        at: parseDfDate(channel.last_failed_at),
        link: '/alerts',
        action: 'See why',
        first: true,
        ...(last_error && { detail: last_error }),
      },
    ];
  });
  const isNew = (row: AlertLogRow) =>
    (parseDfDate(row.created_at) ?? from) > from;
  const channels = new Set<number>();
  const requests = new Set<unknown>();
  for (const row of log) {
    // Newest first, so the first delivery of a channel says how it is now.
    if (row.channel_id && ['sent', 'failed'].includes(row.status)) {
      if (
        !channels.has(row.channel_id) &&
        row.status === 'failed' &&
        isNew(row) &&
        !all.some(({ state }) => state)
      ) {
        items.push({
          id: `alert-${row.channel_id}`,
          kind: 'asks',
          tone: 'needs',
          text: 'An alert could not be delivered',
          at: parseDfDate(row.created_at),
          link: '/alerts',
        });
      }
      channels.add(row.channel_id);
    }
    if (row.event_name.startsWith('system.agent.access_')) {
      let p: { agent?: string; services?: string; request_id?: number };
      try {
        p = JSON.parse(row.payload_sent ?? '{}') ?? {};
      } catch {
        continue;
      }
      const asks = row.event_name.endsWith('requested');
      if (asks && !requests.has(p.request_id) && isNew(row)) {
        items.push({
          id: `agent-${p.request_id}`,
          kind: 'asks',
          tone: 'needs',
          text: `${p.agent ?? 'An agent'} asks for access${
            p.services && p.services !== 'unspecified'
              ? ` to ${p.services}`
              : ''
          }`,
          at: parseDfDate(row.created_at),
          link: '/agents',
          action: 'Review',
        });
      }
      requests.add(p.request_id);
    }
  }
  return items;
}

const isInstalled = (key: { name: string; createdById?: number | null }) =>
  BUILT_IN_KEYS.includes(key.name) && key.createdById == null;

function giveUp(err: unknown): Observable<Failed> {
  const status = err instanceof HttpErrorResponse ? err.status : 0;
  return of({
    failed: [401, 403, 404, 501].includes(status) ? 'gone' : 'error',
  });
}

function serviceLink(s: ServiceRow, group?: string): string | null {
  const inGroup = (route: keyof typeof SERVICE_GROUPS) =>
    !!group && SERVICE_GROUPS[route].includes(group);
  const apis = [
    ROUTES.DATABASE,
    ROUTES.SCRIPTING,
    ROUTES.NETWORK,
    ROUTES.FILE,
    ROUTES.UTILITY,
    ROUTES.API_BUILDER,
  ] as const;
  const type = apis.find(inGroup);
  if (type) return `/api-connections/api-types/${type}/${s.id}`;
  if (inGroup(ROUTES.AUTHENTICATION))
    return `/api-security/authentication/${s.id}`;
  const ai = [
    ROUTES.AI_MCP,
    ROUTES.AI_CONNECTIONS,
    ROUTES.AI_CHAT_SERVICES,
  ] as const;
  const agent = ai.find(inGroup);
  return agent ? `/ai/${agent}/${s.id}` : null;
}

function isFailure(row: StatRow): boolean {
  return Number(row.status) >= 400;
}
function isRefusal(row: StatRow): boolean {
  return ['401', '403'].includes(String(row.status));
}
/** The server counts and stamps in UTC. */
function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}
function dayNumber(date: Date): number {
  return Number(isoDay(date).replace(/-/g, ''));
}
function stamp(date: Date): string {
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

/** Activity then shows the time that the news are about. */
function sinceThen(item: NewsItem, start: Date): NewsItem {
  // Calls have the period that they were counted in.
  if (item.link !== '/activity' || item.query?.['view'] !== 'changes') {
    return item;
  }
  const since = `${start.toISOString().slice(0, 19)}Z`;
  // Without a period of its own.
  return { ...item, query: { ...item.query, days: null, since } };
}
