import { isBuiltIn } from '../../utilities/built-in-key';
import { HttpClient } from '@angular/common/http';
import {
  Injectable,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { TranslocoService } from '@ngneat/transloco';
import {
  Observable,
  catchError,
  finalize,
  forkJoin,
  map,
  of,
  switchMap,
} from 'rxjs';
import { BASE_URL, URLS } from '../../constants/urls';
import { countBy } from '../../calls/call-counts';
import { DfCallsService } from '../../calls/df-calls.service';
import { DfPaidReadsService } from '../../live/paid-reads.service';
import { costsPerUse } from '../../rules/charged';
import { DfAccessUsageService } from '../../services/df-access-usage.service';
import { DfUserDataService } from '../../services/df-user-data.service';
import { DfSetupService } from '../../setup/df-setup.service';
import { ApiRow } from '../../setup/setup.types';
import { ROUTES } from '../../types/routes';
import { parseDfDate } from '../../utilities/access-usage';
import { silent } from '../../utilities/http-contexts';
import { DfMayOpenService } from '../may-open.service';
import { PaletteEntry, PaletteKind } from './palette-index';
import { AskedTable } from './table-question';

const DOCS = `/${ROUTES.API_CONNECTIONS}/${ROUTES.API_DOCS}`;
const EXPLORER = `/${ROUTES.API_CONNECTIONS}/${ROUTES.DATA_EXPLORER}`;
const KEYS = `/${ROUTES.API_CONNECTIONS}/${ROUTES.API_KEYS}`;
const ROLES = `/${ROUTES.API_CONNECTIONS}/${ROUTES.ROLE_BASED_ACCESS}`;
const USERS = `/${ROUTES.ADMIN_SETTINGS}/${ROUTES.USERS}`;
const ADMINS = `/${ROUTES.ADMIN_SETTINGS}/${ROUTES.ADMINS}`;
const LIMITS = `/${ROUTES.API_SECURITY}/${ROUTES.RATE_LIMITING}`;
export const CORS = `/${ROUTES.SYSTEM_SETTINGS}/${ROUTES.CONFIG}/${ROUTES.CORS}`;
const MASKING = `/${ROUTES.API_SECURITY}/${ROUTES.DATA_MASKING}`;
const DATABASES = `/${ROUTES.API_CONNECTIONS}/${ROUTES.API_TYPES}/${ROUTES.DATABASE}/`;

/** Types whose own page is not the API docs. */
const TYPE_PAGE: Record<string, { kind: PaletteKind; page: string }> = {
  mcp: { kind: 'mcp', page: `/${ROUTES.AI}/${ROUTES.AI_MCP}` },
  ai_connection: {
    kind: 'api',
    page: `/${ROUTES.AI}/${ROUTES.AI_CONNECTIONS}`,
  },
  ai_chat: { kind: 'api', page: `/${ROUTES.AI}/${ROUTES.AI_CHAT_SERVICES}` },
};

/** The types that send mail; people look for them by what they do. */
const isMail = (type: string) => /mail|^aws_ses$|sparkpost/.test(type);

/** Databases asked for their table names at most. */
const MAX_DATABASES = 12;

export interface ServiceRecord {
  id: number;
  name: string;
  label?: string;
  type: string;
}
export interface KeyRecord {
  id: number;
  name: string;
  isActive: boolean;
  roleId: number | null;
  createdById?: number | null;
  createdDate?: string | null;
}
interface Named {
  id: number;
  name: string;
  email?: string;
}
interface CorsRecord {
  id: number;
  origin: string;
  path: string;
}
interface Tables {
  service: string;
  tables: Array<{ name: string; columns: string[] }>;
}

/** Records the search finds by name. Kept between openings and read again on
 *  each one, so the search answers at once and still knows what is new. */
@Injectable({ providedIn: 'root' })
export class PaletteRecordsService {
  private http = inject(HttpClient);
  private nav = inject(DfMayOpenService);
  private setup = inject(DfSetupService);
  private transloco = inject(TranslocoService);
  private usage = inject(DfAccessUsageService);
  private calls = inject(DfCallsService);
  private paid = inject(DfPaidReadsService);

  readonly services = signal<ServiceRecord[]>([]);
  readonly keys = signal<KeyRecord[]>([]);
  private roles = signal<Named[]>([]);
  private users = signal<Named[]>([]);
  private admins = signal<Named[]>([]);
  private limits = signal<Named[]>([]);
  readonly cors = signal<CorsRecord[]>([]);
  /** When a key was used last; empty until somebody looks for one to stop. */
  readonly keysUsed = signal(new Map<number, Date>());
  private tables = signal<Tables[]>([]);
  private tablesRead = false;
  private listing = signal(false);
  /** Somebody looks for one, and the databases are not known yet. */
  private wanted = signal(false);
  /** Nothing is said to be missing before it was looked at. */
  readonly readingTables = computed(
    () => this.listing() || (this.wanted() && !this.setup.failure())
  );

  /** The APIs of this instance, without what every install comes with. */
  readonly apis = computed<ApiRow[]>(() => this.setup.state()?.rows ?? []);

  /** Every table with the API it is in. */
  readonly tableNames = computed<AskedTable[]>(() => {
    const label = new Map(this.services().map(s => [s.name, s.label]));
    return this.tables().flatMap(({ service, tables }) =>
      tables.map(({ name, columns }) => ({
        service,
        api: label.get(service) || service,
        table: name,
        columns,
      }))
    );
  });

  readonly entries = computed<PaletteEntry[]>(() => {
    const t = (key: string, params = {}) =>
      this.transloco.translate(`commandPalette.type.${key}`, params);
    const rows = new Map(this.apis().map(row => [row.id, row]));
    const label = new Map(
      this.services().map(s => [s.name, s.label || s.name])
    );
    const named = (
      records: Named[],
      kind: PaletteKind,
      type: string,
      page: string
    ): PaletteEntry[] =>
      records.map(({ id, name, email }) => ({
        id: `${type}.${id}`,
        kind,
        label: name || email || '',
        names: email ? [email] : undefined,
        type: t(type),
        path: `${page}/${id}`,
      }));

    return [
      ...this.services().map(({ id, name, label: text, type }) => {
        const own = TYPE_PAGE[type];
        return {
          id: `service.${id}`,
          kind: own?.kind ?? ('api' as const),
          label: text || name,
          names: [name],
          type: t(own?.kind ?? 'api'),
          words: isMail(type) ? `mail, smtp, mail server, ${type}` : type,
          path:
            rows.get(id)?.link ??
            (own ? `${own.page}/${id}` : `${DOCS}/${encodeURIComponent(name)}`),
          low: !own && !rows.has(id),
        };
      }),
      ...this.keys().map(key => ({
        id: `key.${key.id}`,
        kind: 'key' as const,
        label: key.name,
        type: t(key.isActive ? 'key' : 'keyStopped'),
        path: `${KEYS}/${key.id}`,
        words: isBuiltIn(key) ? undefined : 'app',
        low: isBuiltIn(key),
      })),
      ...named(this.roles(), 'role', 'role', ROLES),
      ...named(this.users(), 'person', 'user', USERS),
      ...named(this.admins(), 'person', 'admin', ADMINS),
      ...named(this.limits(), 'limit', 'limit', LIMITS),
      ...this.cors().map(({ id, origin, path }) => ({
        id: `cors.${id}`,
        kind: 'setting' as const,
        label: origin,
        names: [path],
        type: t('cors', { path }),
        path: `${CORS}/${id}`,
      })),
      ...this.tables().flatMap(({ service, tables }) =>
        tables.flatMap(table => {
          const api = label.get(service) ?? service;
          const query = { service, table: table.name };
          return [
            {
              id: `table.${service}.${table.name}`,
              kind: 'table' as const,
              label: table.name,
              type: t('table', { api }),
              path: EXPLORER,
              query,
            },
            ...table.columns.map(column => ({
              id: `column.${service}.${table.name}.${column}`,
              kind: 'column' as const,
              label: column,
              type: t('column', { table: table.name, api }),
              path: EXPLORER,
              query,
            })),
          ];
        })
      ),
    ];
  });

  constructor() {
    // Another person may not see the same records.
    let user: number | undefined;
    inject(DfUserDataService).userData$.subscribe(data => {
      if (data?.id === user) return;
      user = data?.id;
      this.tablesRead = false;
      [
        this.services,
        this.keys,
        this.roles,
        this.users,
        this.admins,
        this.limits,
        this.cors,
        this.tables,
      ].forEach(list => list.set([]));
      this.keysUsed.set(new Map());
      this.wanted.set(false);
    });
    effect(
      () => {
        if (this.wanted() && this.setup.state()) {
          untracked(() => this.readTables());
        }
      },
      { allowSignalWrites: true }
    );
  }

  refresh(): void {
    const read = <T>(
      page: string,
      url: string,
      fields: string,
      into: { set(rows: T[]): void }
    ) => {
      if (!this.offers(page)) return;
      this.list<T>(url, { fields, limit: 1000 }).subscribe(
        rows => rows && into.set(rows)
      );
    };
    this.list<ServiceRecord>(URLS.SYSTEM_SERVICE, {
      fields: 'id,name,label,type',
      sort: 'label',
      limit: 1000,
    }).subscribe(rows => rows && this.services.set(rows));
    read(
      KEYS,
      URLS.APP,
      'id,name,is_active,role_id,created_by_id,created_date',
      this.keys
    );
    read(ROLES, URLS.ROLES, 'id,name', this.roles);
    read(USERS, `${BASE_URL}/system/user`, 'id,name,email', this.users);
    read(ADMINS, `${BASE_URL}/system/admin`, 'id,name,email', this.admins);
    read(LIMITS, `${BASE_URL}/system/limit`, 'id,name', this.limits);
    read(CORS, URLS.SYSTEM_CORS, 'id,origin,path', this.cors);
  }

  /** Their last calls from the log, without tests, as their list says it. The
   *  older statistics only know what was before the log. */
  readKeysUsed(): void {
    forkJoin({
      usage: this.usage.load('app'),
      log: this.calls.summary().pipe(catchError(() => of(null))),
    }).subscribe(({ usage, log }) => {
      const used = new Map<number, Date>();
      const from = log?.since;
      for (const [id, { lastUsedAt }] of usage.rows) {
        const at = parseDfDate(lastUsedAt);
        if (at && (!log || (from && at < from))) used.set(id, at);
      }
      for (const [id, { lastAt }] of countBy(log?.rows ?? [], 'key')) {
        if (lastAt) used.set(id, lastAt);
      }
      this.keysUsed.set(used);
    });
  }

  /** Table and column names, once per session and only when somebody types:
   *  from the scan where there is one, else the names the databases list. */
  readTables(): void {
    if (this.tablesRead || !this.offers(EXPLORER)) return;
    this.wanted.set(!this.setup.state());
    if (this.wanted()) return;
    this.tablesRead = true;
    this.listing.set(true);
    const locked = this.setup.state()?.items.find(i => i.id === 'mask')?.locked;
    const scanned$: Observable<ScannedService[] | null> =
      locked || !this.offers(MASKING)
        ? of(null)
        : this.list<ScannedService>(`${BASE_URL}/system/data_masking/table`);
    scanned$
      .pipe(
        map(services =>
          (services ?? [])
            .filter(({ tables }) => tables?.length)
            .map(({ service, tables = [] }) => ({
              service,
              tables: tables.map(({ name, strip }) => ({
                name,
                columns: (strip ?? []).map(({ column }) => column),
              })),
            }))
        ),
        switchMap(scanned => {
          const known = new Set(scanned.map(({ service }) => service));
          const others = this.apis()
            .filter(
              api =>
                api.link.startsWith(DATABASES) &&
                !known.has(api.name) &&
                // Typing in the line must not cost anybody money.
                (!costsPerUse(api) || this.paid.isAgreed(api.name))
            )
            .slice(0, MAX_DATABASES);
          return others.length
            ? forkJoin(others.map(api => this.namesOf(api.name))).pipe(
                map(more => [...scanned, ...more])
              )
            : of(scanned);
        })
      )
      .pipe(finalize(() => this.listing.set(false)))
      .subscribe(tables => this.tables.set(tables));
  }

  private namesOf(service: string): Observable<Tables> {
    return this.list<string>(
      `${BASE_URL}/${encodeURIComponent(service)}/_schema`,
      { as_list: true }
    ).pipe(
      map(names => ({
        service,
        tables: (names ?? []).map(name => ({ name, columns: [] })),
      }))
    );
  }

  offers(page: string): boolean {
    return this.nav.pages().some(entry => entry.path === page);
  }

  /** null when it cannot be read: this person may not, or it is not there. */
  private list<T>(
    url: string,
    params: Record<string, string | number | boolean> = {}
  ): Observable<T[] | null> {
    return this.http
      .get<{ resource?: T[] }>(url, { params, context: silent() })
      .pipe(
        map(res => res.resource ?? []),
        catchError(() => of(null))
      );
  }
}

interface ScannedService {
  service: string;
  tables?: Array<{ name: string; strip?: Array<{ column: string }> }>;
}
