import {
  HttpClient,
  HttpErrorResponse,
  HttpResponse,
} from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  Observable,
  catchError,
  forkJoin,
  concatMap,
  first,
  from,
  map,
  of,
  switchMap,
  take,
  timeout,
} from 'rxjs';
import {
  PersonalColumn,
  ReaderSources,
  Sight,
  TableReaders,
  connectionsOf,
  personalColumns,
} from 'src/app/adf-data-explorer/table-readers';
import { whoReadsIn } from 'src/app/shared/access/who-reads.service';
import { readMaskingNotice } from 'src/app/adf-data-explorer/masking-notice';
import { TableReadersService } from 'src/app/adf-data-explorer/services/table-readers.service';
import { McpAgentApiService } from 'src/app/adf-mcp/mcp-agent-api.service';
import {
  emittedDbToolName,
  isVerbServed,
  parseMcpConfig,
} from 'src/app/adf-mcp/mcp-effective';
import {
  clientName,
  rememberedClient,
} from 'src/app/adf-mcp/mcp-client-choice';
import { AccessRow, canCall, reaches } from '../access/access-rule';
import { Caller } from '../access/access.types';
import { DfCallersService } from '../access/df-callers.service';
import { DfRealValuesService } from '../access/df-real-values.service';
import { newKeyGets } from '../access/values-state';
import { Answer, Row } from '../access/one-record';
import { ScannedColumn, withAlike } from '../access/personal-data';
import { BASE_URL, URLS } from '../constants/urls';
import { askAs } from '../live/ask-as';
import { noteOwnCall } from '../live/own-calls';
import { SHARED_READ, VERBATIM_KEYS, silent } from '../utilities/http-contexts';
import {
  Eye,
  MOST_KEYS,
  NewKey,
  Picture,
  Seen,
  Which,
  firstKeys,
  fullest,
  maskedByValue,
  pictureOf,
  queryOf,
  whichRecord,
} from './compare.logic';
import { costsPerUse } from 'src/app/shared/rules/charged';
import { DfWithoutKeyService } from 'src/app/shared/rules/without-key.service';
import { KeyAccess, outsiderOf, rankTables } from './tables';

const READ_MS = 30_000;
export const RECORDS = 10;
/** An agent with more keys than this is no picture any more. */
const MOST_AGENT_KEYS = 2;
const GET_ROWS = 'get_table_data';

export interface CompareKey {
  id: number;
  rows: AccessRow[];
  name: string;
  apiKey: string;
  neverUsed: boolean;
  stopped: boolean;
  someRows?: boolean;
}

/** One way into an AI server: with a key, or signed in as this admin. */
export interface CompareAgent {
  server: string;
  name: string;
  tool: string;
  /** Null: signed in. */
  key: CompareKey | null;
  someRows?: boolean;
  /** The other databases of the server. */
  others: string[];
}

type Scan = ScannedColumn & {
  /** False: the scan could not judge it. Missing on older servers. */
  checked?: boolean;
  source?: string;
  tier?: string | null;
  class?: string | null;
  evidence?: { lines?: Array<{ text: string }> };
};

/** A new table is listed for review as a whole until a scan has read it. */
const isRead = ({ evidence }: Scan): boolean =>
  !evidence?.lines?.some(({ text }) => text.startsWith('Not scanned yet'));

/** Everything that is known about a table before anybody is asked. */
export interface CompareSubject {
  service: string;
  table: string;
  /** The column somebody came from: it stands first, and after it those that
   *  nobody has decided about. */
  column?: string;
  keys: CompareKey[];
  /** A working key of other APIs. On a page to show it is asked where no key
   *  of this API is refused. */
  outside?: CompareKey | null;
  /** Chosen to begin with. */
  first: number[];
  agents: CompareAgent[];
  /** The keys could not be read: that is not the same as no keys. */
  keysFailed: boolean;
  /** The first records, as this admin gets them. */
  own: Answer | null;
  records: Row[];
  /** The columns that find a record again. */
  primary: string[];
  personal: string[];
  /** Fields neither a scan nor a person has judged. */
  unchecked: string[];
  /** Fields that say whose record it is, in a table about people. */
  naming: string[];
  /** Null without a scan of this table. */
  scan: ScannedColumn[] | null;
  readers: TableReaders | null;
  /** What everybody gets; null when that could not be read. */
  values: ReaderSources['values'];
}

export interface Compared {
  picture: Picture;
  at: Date;
}

/** A table the page for a meeting could open on. */
interface Candidate {
  id: number;
  service: string;
  table: string;
  personal: boolean;
  difference: number;
  score: number;
}
const MOST_CANDIDATES = 5;

/** Equal ones share a line on the page for a meeting, so more can be asked. */
const MOST_AT_MEETING = 10;

/** An AI server by the client that somebody here chose for it: "ChatGPT (Data
 *  agent)". */
function asCalled<T extends { name: string; label?: string }>(server: T): T {
  const client = rememberedClient(server.name);
  return client && client !== 'json'
    ? {
        ...server,
        label: `${clientName(client)} (${server.label || server.name})`,
      }
    : server;
}

/** Asks for one record as different callers. Every answer is a real one. */
@Injectable({ providedIn: 'root' })
export class DfCompareService {
  private http = inject(HttpClient);
  private callers = inject(DfCallersService);
  private readers = inject(TableReadersService);
  private mcp = inject(McpAgentApiService);
  private values = inject(DfRealValuesService);
  private withoutKey = inject(DfWithoutKeyService);

  read(
    service: string,
    table: string,
    column?: string
  ): Observable<CompareSubject> {
    const path = `${BASE_URL}/${encodeURIComponent(service)}`;
    const name = encodeURIComponent(table);
    return forkJoin({
      callers: this.callers.forService(service).pipe(
        take(1),
        timeout(READ_MS),
        catchError(() => of(null))
      ),
      everybody: this.callers.all().pipe(
        take(1),
        timeout(READ_MS),
        catchError(() => of([] as Caller[]))
      ),
      sources: this.readers.sources().pipe(
        timeout(READ_MS),
        map(sources => ({
          ...sources,
          servers: sources.servers?.map(asCalled) ?? null,
        })),
        catchError(() => of(null))
      ),
      scan: this.http
        .get<{
          resource?: Scan[];
        }>(`${BASE_URL}/system/data_masking/column`, {
          params: { service },
          context: silent(),
        })
        .pipe(
          timeout(READ_MS),
          map(res =>
            // A key that names the same record is masked with it, as wherever
            // access is given.
            withAlike((res?.resource ?? []).filter(isRead)).filter(
              c => c.table === table
            )
          ),
          catchError(() => of([]))
        ),
      primary: this.http
        .get<{
          field?: Array<{ name: string; isPrimaryKey?: boolean }>;
        }>(`${path}/_schema/${name}`, { context: silent() })
        .pipe(
          timeout(READ_MS),
          map(res =>
            (res?.field ?? []).filter(f => f.isPrimaryKey).map(f => f.name)
          ),
          catchError(() => of([]))
        ),
      own: this.http
        .get<{ resource?: Row[] }>(`${path}/_table/${name}?limit=${RECORDS}`, {
          context: silent().set(VERBATIM_KEYS, true).set(SHARED_READ, true),
          observe: 'response',
        })
        .pipe(timeout(READ_MS), catchError(asResponse)),
    }).pipe(
      switchMap(({ callers, everybody, sources, scan, primary, own }) => {
        const records = recordsIn(own);
        const answer = answerOf(own, records[0] ?? null);
        const scanned = scan.length ? scan : null;
        const found: PersonalColumn[] = scanned
          ? scanned
              .filter(c => c.verdict !== 'clear')
              .map(c => ({
                name: c.column,
                tier: c.tier ?? null,
                class: c.class,
                ...(c.verdict === 'review' && { waits: true }),
              }))
          : personalColumns(null, table, Object.keys(records[0] ?? {}));
        const personal = found.map(({ name }) => name);
        const readers = sources && whoReadsIn(sources)(service, table, found);
        const keys = (callers ?? []).filter(c => !!c.apiKey);
        const sights = keys.map(c => ({
          id: c.keyId,
          sight: sightOf(c, service, table, readers),
        }));
        return this.agents(service, table, sources, callers, readers).pipe(
          map(
            (agents): CompareSubject => ({
              service,
              table,
              ...(column && { column }),
              keys: keys.map(c => ({
                ...keyOf(c),
                someRows: readers?.keys?.find(({ id }) => id === c.keyId)
                  ?.someRows,
              })),
              outside: outsideOf(everybody, service),
              first: firstKeys(
                // The key of the assistant shows the same twice, unless it is
                // the only one that shows anything.
                sights.filter(
                  ({ id }) =>
                    keys.length <= MOST_KEYS ||
                    !agents.some(({ key }) => key?.id === id) ||
                    !sights.some(s => s.id !== id && s.sight !== 'refused')
                )
              ),
              agents,
              keysFailed: !callers,
              own: answer,
              records,
              primary,
              personal,
              unchecked: uncheckedIn(records[0], scanned),
              naming: personal.length ? namingIn(records[0], primary) : [],
              scan: scanned,
              readers,
              values: sources?.values ?? null,
            })
          )
        );
      })
    );
  }

  /** For the page for a meeting: everybody who really reads it, not only one
   *  of each kind. */
  forMeeting(
    subject: CompareSubject,
    at = fullest(subject.records, subject.personal)
  ): Observable<Compared> {
    const reading = new Set(subject.readers?.keys?.map(({ id }) => id));
    const working = subject.keys
      .filter(({ id, stopped }) => !stopped && reading.has(id))
      .map(({ id }) => id);
    const ids = [...new Set([...subject.first, ...working])].slice(
      0,
      MOST_AT_MEETING
    );
    const { outside, keys } = subject;
    // Who is refused is half of what such a page shows.
    if (!outside || !working.length || ids.some(id => !reading.has(id))) {
      return this.compare(subject, ids, at);
    }
    return this.compare(
      { ...subject, keys: [...keys, outside] },
      [...ids.slice(0, MOST_AT_MEETING - 1), outside.id],
      at
    );
  }

  /** `at`: the place of the record in the list of the subject. */
  compare(
    subject: CompareSubject,
    keyIds: number[],
    at: number
  ): Observable<Compared> {
    const { service, table, records, own, agents } = subject;
    const row = records[at] ?? null;
    const mine: Answer | null = own && { ...own, row };
    if (!row || !mine) {
      return of({
        picture: pictureOf([{ ...YOU, answer: mine }], [], true),
        at: new Date(),
      });
    }
    const which = whichRecord(row, mine.masked, subject.primary, at);
    const place: Which = { id: null, at };
    const url = (by: Which) =>
      `${BASE_URL}/${encodeURIComponent(service)}/_table/${encodeURIComponent(table)}?${queryOf(by)}`;
    // By its key, and by its place where that does not find it.
    const twice = (ask: (by: Which) => Observable<Answer | null>) =>
      ask(which).pipe(
        switchMap(answer =>
          which.id !== null && notFound(answer)
            ? ask(place).pipe(
                map(other =>
                  other?.row
                    ? { answer: other, byPlace: true }
                    : { answer, byPlace: false }
                )
              )
            : of({ answer, byPlace: false })
        )
      );
    const asked: Observable<Seen>[] = [
      of({ ...YOU, answer: mine }),
      ...subject.keys
        .filter(({ id }) => keyIds.includes(id))
        .sort((a, b) => keyIds.indexOf(a.id) - keyIds.indexOf(b.id))
        .map(key =>
          twice(by => this.ask(url(by), key)).pipe(
            map(got => ({
              id: `key-${key.id}`,
              kind: 'key' as const,
              name: key.name,
              stopped: key.stopped,
              someRows: key.someRows,
              ...got,
            }))
          )
        ),
      ...agents.map(agent =>
        twice(by => this.askAgent(agent, subject, by, mine)).pipe(
          map(got => ({
            id: `agent-${agent.key ? agent.key.id : 'admin'}`,
            kind: 'agent' as const,
            name: agent.name,
            via: agent.key?.name,
            someRows: agent.someRows,
            ...got,
          }))
        )
      ),
      this.ask(url(which), null).pipe(
        map(answer => {
          this.withoutKey.note(service, answer?.status ?? 0);
          return { id: 'none', kind: 'none' as const, name: '', answer };
        })
      ),
    ];
    return forkJoin(asked).pipe(
      map(seen => ({
        picture: pictureOf(
          seen,
          subject.personal,
          which.id !== null,
          [...(subject.unchecked ?? []), ...(subject.naming ?? [])],
          subject.naming?.length ? [] : subject.primary,
          newKeyOf(subject),
          askedIn(subject)
        ),
        at: new Date(),
      }))
    );
  }

  /**
   * The table that shows the most: where callers get the greatest difference,
   * or else one with personal data that somebody may read. Null when there is
   * neither. Never one whose rows cost money to read, unless it is the API that
   * was asked for.
   */
  suggest(
    only?: string
  ): Observable<{ id: number; service: string; table: string } | null> {
    return forkJoin({
      // Without masking there is no such list.
      columns: this.list<ScannedColumn & { service: string }>(
        `${BASE_URL}/system/data_masking/column`,
        {}
      ).pipe(catchError(() => of([]))),
      services: this.list<{ id: number; name: string; type: string }>(
        URLS.SYSTEM_SERVICE,
        { fields: 'id,name,type', filter: 'is_active=1' }
      ).pipe(
        map(services =>
          services.filter(({ name, type }) =>
            only ? name === only : !costsPerUse({ type })
          )
        )
      ),
      callers: this.callers.all().pipe(
        take(1),
        catchError(() => of([] as Caller[]))
      ),
      values: this.values.read().pipe(catchError(() => of(null))),
    }).pipe(
      timeout(READ_MS),
      switchMap(({ columns, services, callers, values }) => {
        const ids = new Map(services.map(({ id, name }) => [name, id]));
        const working = callers.filter(
          c => c.active && c.roleActive && c.rows.length
        );
        const found = new Map<string, Candidate>();
        const at = (service: string, table: string): Candidate | null => {
          const id = ids.get(service);
          if (!id) return null;
          const name = `${service}/${table}`.toLowerCase();
          const one = found.get(name) ?? {
            id,
            service,
            table,
            personal: false,
            difference: 0,
            score: 0,
          };
          found.set(name, one);
          return one;
        };
        for (const { service, table, verdict } of columns) {
          if (verdict === 'clear') continue;
          const one = at(service, table);
          if (!one) continue;
          if (!one.personal) {
            one.personal = true;
            const read = working.some(c =>
              canCall(c.rows, service, 'GET', `_table/${table}`)
            );
            one.score += read ? 100_000 : 0;
          }
          // What a scan or a person is sure of shows more than a guess.
          one.score += verdict === 'review' ? 1 : 100;
        }
        const access = working.map(
          ({ keyId, rows }): KeyAccess => ({ id: keyId, rows })
        );
        for (const { difference, ...one } of rankTables(values, only, access)) {
          const candidate = difference && at(one.service, one.table);
          if (candidate) candidate.difference = difference;
        }
        const best = [...found.values()].sort(
          (a, b) => b.difference - a.difference || b.score - a.score
        );
        return from(best.slice(0, MOST_CANDIDATES)).pipe(
          concatMap(one =>
            this.isThere(one).pipe(map(there => (there ? one : null)))
          ),
          first(one => !!one, null),
          map(
            one => one && { id: one.id, service: one.service, table: one.table }
          )
        );
      }),
      catchError(() => of(null))
    );
  }

  /** A role can still name a table that is gone; a scan has seen its own. */
  private isThere({
    service,
    table,
    personal,
  }: Candidate): Observable<boolean> {
    return personal
      ? of(true)
      : this.http
          .get(
            `${BASE_URL}/${encodeURIComponent(service)}/_schema/${encodeURIComponent(table)}`,
            { params: { fields: 'name' }, context: silent() }
          )
          .pipe(
            map(() => true),
            catchError(() => of(false))
          );
  }

  /** The first server that hands out this database, once for each way in: an
   *  answer depends on who signed in. */
  private agents(
    service: string,
    table: string,
    sources: ReaderSources | null,
    callers: Caller[] | null,
    readers: TableReaders | null
  ): Observable<CompareAgent[]> {
    const servers = (sources?.servers ?? [])
      .filter(server => server.exposes?.includes(service))
      .map(server => {
        const keys = connectionsOf(sources as ReaderSources, server)
          .filter(({ by }) => by === 'key')
          .map(({ id }) => callers?.find(c => c.keyId === id))
          .filter((c): c is Caller => !!c?.apiKey);
        const reads = (c: Caller) =>
          canCall(c.rows, service, 'GET', `_table/${table}`);
        const reading = keys.filter(reads);
        return { server, keys: reading.length ? reading : keys.slice(0, 1) };
      })
      .sort((a, b) => Number(!!b.keys.length) - Number(!!a.keys.length));
    const [found] = servers;
    if (!found) return of([]);
    const { server } = found;
    const ways = readers?.agents?.find(
      ({ link }) => link?.[1] === server.id
    )?.ways;
    // One of each kind first, so that a difference is seen.
    const chosen = firstKeys(
      found.keys.map(c => ({
        id: c.keyId,
        sight: sideOfSight(
          ways?.find(({ by, name }) => by === 'key' && name === c.name)?.sight
        ),
      }))
    ).slice(0, MOST_AGENT_KEYS);
    const keys = found.keys.filter(({ keyId }) => chosen.includes(keyId));
    return this.http
      .get<{
        config?: Record<string, unknown>;
      }>(`${URLS.SYSTEM_SERVICE}/${server.id}`, { context: silent() })
      .pipe(
        timeout(READ_MS),
        map(({ config }) => {
          const parsed = parseMcpConfig(config);
          if (!isVerbServed(parsed, service, GET_ROWS)) return [];
          const merged = parsed.toolStyle === 'merged';
          const agent = {
            server: server.name,
            name: server.label || server.name,
            tool: emittedDbToolName(
              merged ? 'merged' : 'prefixed',
              service,
              GET_ROWS
            ),
            others: merged
              ? parsed.exposedServices.filter(name => name !== service)
              : [],
          };
          return [...keys.map(keyOf), null].map(key => ({
            ...agent,
            key,
            someRows: key
              ? ways?.find(({ by, name }) => by === 'key' && name === key.name)
                  ?.someRows
              : false,
          }));
        }),
        catchError(() => of([]))
      );
  }

  private ask(url: string, key: CompareKey | null): Observable<Answer | null> {
    return askAs(url, key?.apiKey).pipe(
      timeout(READ_MS),
      catchError(asResponse),
      map(res => {
        if (key) noteOwnCall(key.id, res.status, key.neverUsed);
        return answerOf(res, recordsIn(res)[0] ?? null);
      })
    );
  }

  private askAgent(
    agent: CompareAgent,
    { service, table, personal }: CompareSubject,
    { id, at }: Which,
    own: Answer
  ): Observable<Answer | null> {
    const { key, others } = agent;
    const call = (named: boolean) =>
      this.mcp.call(
        agent.server,
        agent.tool,
        {
          ...(named && { service }),
          table_name: table,
          ...(id === null ? { limit: 1, offset: at } : { ids: [id] }),
        },
        key && { keyId: key.id, apiKey: key.apiKey }
      );
    // The tool takes the name of the database only from those who reach more
    // than one. Which of them count is the server's to say, so ask again.
    const named = others.some(name => !key || reaches(key.rows, name));
    return call(named).pipe(
      switchMap(answer =>
        answer.state === 'failed' && answer.status === 200 && others.length
          ? call(!named)
          : of(answer)
      ),
      timeout(READ_MS),
      map(({ state, status, text, masked }): Answer | null => {
        // The tool answers, and says in words that the role may not.
        if (state === 'refused') return { status: 403, row: null, masked: [] };
        const records = state === 'ok' ? recordsOf(text) : null;
        if (!records) {
          return { status: status >= 400 ? status : 0, row: null, masked: [] };
        }
        const row = records[0] ?? null;
        const fields = (masked ?? [])
          .filter(at => !at.table || at.table === table)
          .flatMap(({ fields }) => fields);
        return {
          status,
          row,
          masked: row ? fields : [],
          // Without its key nothing says that both are the same record.
          ...(!masked &&
            (row && id !== null
              ? maskedByValue(row, own, personal)
              : { partial: true as const })),
        };
      }),
      catchError(() => of(null))
    );
  }

  private list<T>(
    url: string,
    params: Record<string, string>
  ): Observable<T[]> {
    return this.http
      .get<{ resource?: T[] }>(url, {
        params: { limit: 0, ...params },
        context: silent(),
      })
      .pipe(map(res => res?.resource ?? []));
  }
}

const YOU: Eye = { id: 'you', kind: 'you', name: '', someRows: false };

function outsideOf(callers: Caller[], service: string): CompareKey | null {
  const found = outsiderOf(
    callers.filter(
      c => c.active && c.roleActive && !!c.apiKey && c.accessKnown !== false
    ),
    service
  );
  return found && keyOf(found);
}

/** The keys of a page to show, and what their roles allow. */
export const accessIn = ({
  keys,
  outside,
}: Pick<CompareSubject, 'keys' | 'outside'>): KeyAccess[] =>
  [...keys, ...(outside ? [outside] : [])]
    .filter(({ stopped, rows }) => !stopped && rows.length)
    .map(({ id, rows }) => ({ id, rows }));

const keyOf = (c: Caller): CompareKey => ({
  id: c.keyId,
  rows: c.rows,
  name: c.name,
  apiKey: c.apiKey,
  neverUsed: c.neverUsed,
  stopped: !c.active || !c.roleActive,
});

/** The running number of a record says nothing about a person. */
function uncheckedIn(record: Row | undefined, scan: Scan[] | null): string[] {
  return Object.keys(record ?? {}).filter(name => {
    if (/^id$/i.test(name)) return false;
    const found = scan?.find(({ column }) => column === name);
    return !found || (found.checked === false && found.source !== 'admin');
  });
}

/** The column somebody came from, and those that wait for a decision. */
const askedIn = ({ column, scan }: CompareSubject): string[] =>
  column
    ? [
        column,
        ...(scan ?? [])
          .filter(c =>
            c.stands ? c.stands === 'decide' : c.verdict === 'review'
          )
          .map(one => one.column),
      ]
    : [];

/** The record was not found, which is not the same as being refused. */
const notFound = (answer: Answer | null): boolean =>
  !!answer &&
  (answer.status === 200 ? !answer.row : [400, 404].includes(answer.status));

/** Numbers and codes by which a record, and so a person, is found again. */
const namingIn = (record: Row | undefined, primary: string[]): string[] =>
  Object.keys(record ?? {}).filter(
    name => primary.includes(name) || /(^|_)id$/i.test(name)
  );

/** Known as soon as a scan has read the columns. */
function newKeyOf({
  scan,
  values,
  service,
  table,
}: CompareSubject): NewKey | null {
  if (!scan || !values?.byCaller) return null;
  const masked = scan.filter(
    ({ verdict, column }) =>
      verdict !== 'clear' &&
      newKeyGets(values, { service, table, column }) === 'masked'
  );
  return {
    personal: masked.map(({ column }) => column),
    forms: Object.fromEntries(
      masked.map(({ column, format = null, example = null }) => [
        column,
        { format, example },
      ])
    ),
  };
}

/** What the rights and the masking say; only decides whom to ask first. */
function sightOf(
  c: Caller,
  service: string,
  table: string,
  readers: TableReaders | null
): 'real' | 'masked' | 'refused' {
  if (
    !c.active ||
    !c.roleActive ||
    !canCall(c.rows, service, 'GET', `_table/${table}`)
  ) {
    return 'refused';
  }
  return sideOfSight(readers?.keys?.find(({ id }) => id === c.keyId)?.sight);
}

/** Undecided columns alone are no real values. */
const sideOfSight = (sight?: Sight): 'real' | 'masked' =>
  sight && ['masked', 'check', 'undecided'].includes(sight) ? 'masked' : 'real';

/** An error is an answer too. */
function asResponse(error: unknown): Observable<HttpResponse<unknown>> {
  return of(
    new HttpResponse({
      status: error instanceof HttpErrorResponse ? error.status : 0,
    })
  );
}

function recordsIn(res: HttpResponse<unknown>): Row[] {
  const list = (res.body as { resource?: unknown } | null)?.resource;
  return Array.isArray(list) ? list : [];
}

function recordsOf(text: string): Row[] | null {
  try {
    const list = JSON.parse(text)?.resource;
    return Array.isArray(list) ? list : null;
  } catch {
    return null;
  }
}

function answerOf(res: HttpResponse<unknown>, row: Row | null): Answer {
  const notice = readMaskingNotice(res.headers);
  return {
    status: res.status,
    row,
    masked: notice?.fields ?? [],
    partial: notice?.partial,
  };
}
