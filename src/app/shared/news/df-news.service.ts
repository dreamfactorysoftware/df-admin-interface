import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, NgZone, inject } from '@angular/core';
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
  tap,
} from 'rxjs';
import { SERVICE_GROUPS } from '../constants/serviceGroups';
import { BASE_URL } from '../constants/urls';
import { withoutOwnCalls } from '../live/own-calls';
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
  changesFromLog,
  changesFromMasking,
  changesFromRecords,
  changesFromReport,
  creditKeys,
  listed,
  mergeChanges,
  newestFirst,
  newsFromChanges,
} from './news.logic';
import {
  Answer,
  ApiAnswer,
  ApiUse,
  Change,
  KeyUse,
  NewsItem,
  RecordType,
} from './news.types';
import { VisitRecord, stepVisit } from './visit';

const DAY = 86_400_000;
const FRESH_MS = 20_000;
/** How often the end of the visit is noted while somebody works. */
const NOTE_MS = 5 * 60_000;
const VISIT_NAME = 'ui_visit';
const FIRST_LOOK_DAYS = 7;
const BUILT_IN_KEYS = ['admin', 'api_docs', 'file_manager'];
const PAGE = 100;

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
interface StatRow {
  day: number;
  serviceName: string;
  status?: number | string;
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
  private usage = inject(DfAccessUsageService);
  private userData = inject(DfUserDataService);
  private systemConfig = inject(DfSystemConfigDataService);

  private cache = new Map<string, { at: number; read: Observable<unknown> }>();
  private userId?: number;
  private visit: VisitRecord | null = null;
  private notedAt = 0;
  private listening = false;

  constructor() {
    this.userData.userData$.subscribe(user => {
      if (user?.id === this.userId) return;
      this.userId = user?.id;
      this.visit = null;
      this.notedAt = 0;
      this.cache.clear();
    });
  }

  /**
   * Newest first, "needs" items on top. Without a date: the last seven days,
   * for an admin who is here for the first time.
   */
  since(from: Date | null): Observable<NewsItem[]> {
    const start = from ?? new Date(Date.now() - FIRST_LOOK_DAYS * DAY);
    // Whole minutes, so that a first look asks the same question twice.
    const slot = Math.floor(start.getTime() / 60_000);
    return this.once(`since-${slot}`, () =>
      forkJoin({
        // Which calls are first ones depends on the visit.
        visit: this.note(),
        keys: this.keys(),
        changes: this.changes(start),
        log: this.alertLog(),
      }).pipe(
        switchMap(({ keys, changes, log }) =>
          this.refusedBy(
            keys.rows.map(k => ({ ...k, ...k.others })),
            start
          ).pipe(
            map(refusing =>
              newestFirst([
                ...this.newsOfKeys(keys.rows, start, refusing),
                ...newsFromChanges(this.byOthers(changes.rows)),
                ...newsOfAlerts(failed(log) ? [] : log, start),
              ])
            )
          )
        ),
        tap(() => this.noteShown())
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
          'system/role?fields=id,last_modified_date'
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
              builtIn:
                BUILT_IN_KEYS.includes(u.name ?? '') &&
                record?.createdById == null,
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

  /** Who changed what, newest first, this admin's own changes included. */
  changes(from: Date): Observable<Answer<Change>> {
    const slot = Math.floor(from.getTime() / 60_000);
    const since = stamp(from);
    return this.once(`changes-${slot}`, () =>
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
          const names: Names = {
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

  /** Calls per API and day. */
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
        calls: read('calls', 'service'),
        failures: read('failed', 'service,status'),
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
          for (const row of calls) {
            const api = rows.get(row.serviceName);
            const at = column.get(Number(row.day));
            if (!api || at === undefined) continue;
            api.days[at] += Number(row.value);
            api.calls += Number(row.value);
          }
          for (const row of failed(failures) ? [] : failures) {
            const api = rows.get(row.serviceName);
            if (api) {
              api[isRefusal(row) ? 'refused' : 'errors'] += Number(row.value);
            }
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

  /** Read everything again the next time. */
  forget(): void {
    this.cache.clear();
  }

  // ─── News ─────────────────────────────────────────────────────────────

  private newsOfKeys(
    keys: KeyUse[],
    from: Date,
    refusing: Map<number, string[]>
  ): NewsItem[] {
    const items: NewsItem[] = [];
    // What had been used when the last visit ended. Another date has no such
    // list, so only keys made since then can be told.
    const visit = this.visit;
    const before =
      visit?.previous === from.getTime() && visit.used
        ? new Set(visit.used)
        : null;
    for (const all of keys) {
      if (all.builtIn) continue;
      const key = { ...all, ...all.others };
      const link = `/api-connections/api-keys/${key.id}`;
      if (key.lastDeniedAt && key.lastDeniedAt > from) {
        const day = dayNumber(key.lastDeniedAt);
        const apis = refusing.get(day) ?? [];
        items.push(
          key.calledWhileStopped
            ? {
                id: `stopped-${key.id}`,
                kind: 'refused',
                tone: 'needs',
                text: `${key.name} is stopped and still being called`,
                at: key.lastDeniedAt,
                link,
              }
            : {
                id: `refused-${key.id}`,
                kind: 'refused',
                tone: key.refusalOpen ? 'needs' : 'plain',
                // The server notes when a key was refused, not where. One API
                // that refused calls that day is a hint, not a fact.
                text:
                  apis.length === 1
                    ? `${key.name} was refused, probably on ${apis[0]}`
                    : `${key.name} was refused`,
                at: key.lastDeniedAt,
                link,
                ...(key.refusalOpen
                  ? { action: 'See why' }
                  : { detail: 'Its access was changed since' }),
              }
        );
      }
      const isFirst = before
        ? !before.has(key.id)
        : !!key.createdAt && key.createdAt > from;
      if (isFirst && key.lastUsedAt && key.lastUsedAt > from) {
        items.push({
          id: `first-${key.id}`,
          kind: 'firstCall',
          tone: 'good',
          text:
            (key.calls ?? 1) > 1
              ? `${key.name} made its first calls, ${key.calls?.toLocaleString('en-US')} so far`
              : `${key.name} made its first call`,
          at: key.lastUsedAt,
          link,
        });
      }
    }
    return items;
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

  /** Own changes are no news. Without an author, one made during this visit
   *  is most likely an own one. */
  private byOthers(changes: Change[]): Change[] {
    const me = this.userData.userData?.email;
    const start = this.visit?.start ?? Date.now();
    return changes.filter(c =>
      c.by ? c.by.ref !== me : c.at.getTime() < start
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
      this.get<{ name: string; value: VisitRecord }>('user/custom').pipe(
        map(rows => {
          if (failed(rows) || user !== this.userId) return this.visit;
          const saved = rows.find(r => r.name === VISIT_NAME)?.value ?? null;
          this.visit = stepVisit(saved, Date.now());
          this.notedAt = Date.now();
          this.save(this.visit);
          return this.visit;
        })
      )
    );
  }

  /** Remembers the keys whose use this admin has seen, so that the next visit
   *  can tell a first call from the rest. */
  private noteShown(): void {
    this.keys().subscribe(({ rows }) => {
      const used = rows.filter(k => k.others.lastUsedAt).map(k => k.id);
      if (this.visit && rows.length && `${this.visit.usedNow}` !== `${used}`) {
        this.visit = { ...this.visit, usedNow: used };
        this.save(this.visit);
      }
    });
  }

  private save(value: VisitRecord): void {
    this.http
      .post(
        `${BASE_URL}/user/custom`,
        { resource: [{ name: VISIT_NAME, value }] },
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
            'id,name,role_id,created_by_id,created_date,last_modified_date',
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

/** Deliveries that failed and have not worked since, and agents that ask. */
function newsOfAlerts(log: AlertLogRow[], from: Date): NewsItem[] {
  const items: NewsItem[] = [];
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
        isNew(row)
      ) {
        items.push({
          id: `alert-${row.channel_id}`,
          kind: 'broken',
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
          kind: 'changed',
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
