import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  Observable,
  catchError,
  concatMap,
  exhaustMap,
  filter,
  forkJoin,
  from,
  map,
  of,
  reduce,
  switchMap,
  take,
  tap,
  throwError,
  timeout,
  timer,
} from 'rxjs';
import {
  DATA_MASKING_URL,
  DfDataMaskingApiService,
} from 'src/app/adf-data-masking/data-masking-api.service';
import type { MaskFormat } from 'src/app/adf-data-masking/data-masking.catalog';
import { silent } from '../utilities/http-contexts';
import { MaskedPlace, exampleOf } from './answers';
import { linkedKeys } from './column-picks';
import { type Got, wayOf } from './what-arrives';
import { STAND_INS, withAlike } from './personal-data';
import { AccessRow, VERB, tableVerbs } from './access-rule';
import { DfRealValuesService } from './df-real-values.service';
import { RecordTable, ScannedValue, toRecordTable } from './one-record';
import { RealValues, Who, callerOf, columnsFor, rulesOf } from './real-values';
import { URLS } from '../constants/urls';
import { DataSheetAnswer, valuesFrom } from '../rules/rules-from-server';

/** How a column can be said to hold no personal data. */
export interface Decisions {
  /** The server keeps why. */
  reason: boolean;
  /** It can forget a decision again. */
  undo: boolean;
  /** It reads single tables at once, whenever somebody asks. */
  scansTables?: boolean;
  /** No scan of a whole database is on record, which a mask needs. */
  neverScanned?: boolean;
}

/** What a look at single tables found. */
export interface LookedAt {
  columns: ScannedValue[];
  /** Tables that could not be read. */
  failed: string[];
}

interface LookReply {
  tables?: Array<{
    table: string;
    status: 'scanned' | 'known' | 'left' | 'failed';
  }>;
  resource?: ScannedValue[];
}

/** A table with personal data, with the columns somebody gets as they are. */
export interface ReachedTable extends RecordTable {
  service: string;
  /** Name of the API for people. */
  api: string;
  /** Not masked. */
  real: string[];
  /** Those of them that wait for a decision: nobody calls them real values. */
  check: string[];
  /** Nothing of them arrives, or another number: until somebody decides. */
  held: string[];
  /** Nothing of them arrives, as somebody chose. */
  nothing: string[];
}

/** The personal data somebody gets. */
export interface PersonalReach {
  values: RealValues;
  decisions: Decisions;
  tables: ReachedTable[];
  /** Databases that masking covers and that no scan has read. */
  unscanned: string[];
}

/** What scans say about every table, whoever reads it. */
export interface PersonalMap {
  values: RealValues;
  decisions: Decisions;
  /** API -> table -> its columns with personal data. */
  tables: Map<string, Map<string, ScannedValue[]>>;
  labels: Map<string, string>;
  unscanned: string[];
}

/** Names of the columns known to be personal that come as stored, and of those
 *  that do and wait for a decision. */
export const comesAsStored = (
  tables: Array<Pick<ReachedTable, 'real' | 'check'>>
): { real: string[]; check: string[] } => ({
  real: [
    ...new Set(
      tables.flatMap(({ real, check }) => real.filter(c => !check.includes(c)))
    ),
  ],
  check: [...new Set(tables.flatMap(({ check }) => check))],
});

/** What somebody gets by these rows, which need not be saved yet. */
export function reachOf(
  { values, decisions, tables, labels, unscanned }: PersonalMap,
  who: Who,
  rows: AccessRow[]
): PersonalReach {
  const reads = (service: string, table: string) =>
    !!(tableVerbs(rows, service, table) & VERB.GET);
  const role = rulesOf(values, who);
  // Where a caller stands for the role, masking lists what is to be checked.
  const alone = !callerOf(values, who);
  const told = ({ way, open }: Got) => way !== 'stored' || (alone && !!open);
  // Held back from a role is also what no scan calls personal.
  const all = new Map(
    [...tables].map(([service, found]) => [service, new Map(found)])
  );
  for (const [place, columns] of role ?? []) {
    if (![...columns.values()].some(told)) continue;
    const at = place.indexOf('.');
    const [service, table] = [place.slice(0, at), place.slice(at + 1)];
    const found = all.get(service) ?? new Map<string, ScannedValue[]>();
    if (!found.has(table)) found.set(table, []);
    all.set(service, found);
  }
  return {
    values,
    decisions,
    unscanned: unscanned.filter(name => rows.some(r => r.service === name)),
    tables: [...all].flatMap(([service, found]) =>
      [...found]
        .filter(([table]) => reads(service, table))
        .map(([table, columns]) => {
          const named = columns.map(c => ({ ...c, name: c.column }));
          const gets = columnsFor(values, who, service, table, named);
          // Not known: nothing is said to be masked.
          const real = named.filter(({ name }) => gets.get(name) !== 'masked');
          const said =
            role?.get(`${service}.${table}`) ?? new Map<string, Got>();
          const back = [...said].filter(([, got]) => told(got));
          const open = back.filter(([, one]) => one.open).map(([name]) => name);
          const names = new Set(columns.map(({ column }) => column));
          const known = toRecordTable(table, columns);
          return {
            ...known,
            columns: [
              ...known.columns,
              ...back
                .filter(([name]) => !names.has(name))
                .map(([name, got]) => ({ name, got })),
            ],
            held: back.filter(([, one]) => one.waits).map(([name]) => name),
            nothing: back
              .filter(([, one]) => !one.waits && one.way === 'nothing')
              .map(([name]) => name),
            service,
            api: labels.get(service) ?? service,
            real: [...new Set([...real.map(({ name }) => name), ...open])],
            check: [
              ...new Set([
                ...real
                  .filter(({ verdict }) => verdict === 'review')
                  .map(({ name }) => name),
                ...open,
              ]),
            ],
          };
        })
    ),
  };
}

/** A column as somebody gets it who reads its table. */
export interface GivenColumn {
  table: string;
  name: string;
  /** How it comes where it is masked. */
  format: string | null;
  /** What a program gets, exactly. */
  example?: unknown;
  /** Columns that have the same stand-in for the same record. */
  same?: string[];
  /** Nothing of it arrives. */
  nothing?: true;
}

/** Of one API: what comes masked, and the personal data that does not. */
export interface GivenColumns {
  masked: GivenColumn[];
  real: GivenColumn[];
}

/** By the name of the API; one that is missing has nothing to say. */
export type Given = ReadonlyMap<string, GivenColumns>;

/** What somebody gets by these rows, with the keys that come masked only
 *  because they name the same record as a masked one. */
export function givenIn(map: PersonalMap, who: Who, rows: AccessRow[]): Given {
  const given = new Map<string, GivenColumns>();
  const of = (service: string) => {
    const found = given.get(service) ?? { masked: [], real: [] };
    given.set(service, found);
    return found;
  };
  const listed = callerOf(map.values, who)?.reads ?? [];
  for (const at of reachOf(map, who, rows).tables) {
    const { service, name: table, columns, real, nothing } = at;
    const said = listed.find(r => r.service === service && r.table === table);
    const scanned = map.tables.get(service)?.get(table);
    for (const { name } of columns) {
      const found = scanned?.find(({ column }) => column === name);
      const own = said?.columns.find(c => c.name === name);
      const format = own?.format ?? found?.format ?? null;
      of(service)[real.includes(name) ? 'real' : 'masked'].push({
        table,
        name,
        format,
        example: exampleOf(found?.formats, format),
        ...((nothing.includes(name) ||
          wayOf({
            gets: 'masked',
            format,
            example: own ? own.example : found?.example,
          }) === 'nothing') && { nothing: true as const }),
      });
    }
  }
  for (const { service, table, columns } of listed) {
    if (!(tableVerbs(rows, service, table) & VERB.GET)) continue;
    const { masked, real } = of(service);
    const known = [...masked, ...real].filter(c => c.table === table);
    masked.push(
      ...columns
        .filter(
          ({ name, gets }) =>
            (gets === 'masked' || gets === 'held') &&
            !known.some(c => c.name === name)
        )
        .map(one => ({
          table,
          name: one.name,
          format: one.format,
          ...(wayOf(one) === 'nothing' && { nothing: true as const }),
        }))
    );
  }
  for (const [service, { masked }] of given) {
    const found = [...(map.tables.get(service)?.values() ?? [])].flat();
    linkSame(masked, linkedKeys(found));
  }
  return given;
}

function linkSame(masked: GivenColumn[], linked: Map<string, string[]>) {
  const placed = new Map(masked.map(c => [`${c.table}.${c.name}`, c]));
  for (const [place, column] of placed) {
    if (!STAND_INS.includes(column.format ?? '')) continue;
    const same = (linked.get(place) ?? []).filter(
      other => placed.get(other)?.format === column.format
    );
    if (!same.length) continue;
    column.same = same;
    // One that is only masked with the other has no example of its own.
    column.example ??= placed.get(same[0])?.example;
  }
}

/** For a text: the masked ones with what a program gets. */
export const maskedOf = (columns: GivenColumn[] = []): MaskedPlace[] =>
  columns.map(({ table, name, example, same, nothing }) => ({
    place: `${table}.${name}`,
    example,
    same,
    ...(nothing && { nothing }),
  }));

/** "members.ssn" */
export const placesOf = (columns: GivenColumn[] = []): string[] =>
  columns.map(({ table, name }) => `${table}.${name}`);

const POLL_MS = 1_000;
const SCAN_MS = 10 * 60_000;
const READ_MS = 15_000;
/** Tables that the server looks at in one go. */
const TABLES_AT_ONCE = 50;

/** What is personal: found by scans, decided by people. */
@Injectable({ providedIn: 'root' })
export class DfPersonalColumnsService {
  private http = inject(HttpClient);
  private api = inject(DfDataMaskingApiService);
  private values = inject(DfRealValuesService);

  /** What this server can do with a column; null where nothing masks. */
  decisions(): Observable<Decisions | null> {
    return this.api.overview(true).pipe(
      timeout(READ_MS),
      map(({ features, scan }) => ({
        reason: !!features?.includes('reason'),
        undo: !!features?.includes('undecide'),
        scansTables: !!features?.includes('scan_tables'),
        neverScanned: !!scan && scan.finishedAt === null,
      })),
      catchError(() => of(null))
    );
  }

  /** The personal data of every database that was scanned. Null where nothing
   *  masks, or that could not be read. */
  map(): Observable<PersonalMap | null> {
    return forkJoin([
      this.values.read(),
      this.decisions(),
      this.api.tables(silent()),
      this.api.columns(undefined, silent()),
      this.ofRoles(),
    ]).pipe(
      timeout(READ_MS),
      map(([known, decisions, services, columns, ofRole]) => {
        const values = known && { ...known, ...(ofRole && { ofRole }) };
        if (!values?.present || !decisions) return null;
        const tables: PersonalMap['tables'] = new Map();
        for (const column of withAlike(columns as ScannedValue[])) {
          if (column.verdict === 'clear') continue;
          const { service = '', table } = column;
          const found = tables.get(service) ?? new Map();
          found.set(table, [...(found.get(table) ?? []), column]);
          tables.set(service, found);
        }
        return {
          values,
          decisions,
          tables,
          labels: new Map(services.map(s => [s.service, s.label || s.service])),
          unscanned: services
            .filter(s => !s.scannedAt && !s.scanUnknown)
            .map(s => s.service),
        };
      }),
      catchError(() => of(null))
    );
  }

  /** The sheet that Rules is made of, for roles that nobody uses yet; null
   *  where the server has none. */
  private ofRoles(): Observable<RealValues['ofRole'] | null> {
    return this.api.overview(true).pipe(
      switchMap(({ features }) =>
        features?.includes('data_sheet')
          ? this.http.get<DataSheetAnswer>(`${URLS.SYSTEM}/data_sheet`, {
              context: silent(),
            })
          : of(null)
      ),
      map(answer => {
        if (!answer) return null;
        const book = valuesFrom(answer);
        return (role: number) =>
          new Map(
            answer.tables.map(({ service, table }) => [
              `${service}.${table}`,
              new Map(
                (book.columns?.(service, table) ?? []).flatMap(
                  ({ column, kind, settled, gets }): Array<[string, Got]> => {
                    const got = gets(`role:${role}`);
                    const open = !kind && !settled && got?.way === 'stored';
                    return got ? [[column, open ? { ...got, open } : got]] : [];
                  }
                )
              ),
            ])
          );
      }),
      catchError(() => of(null))
    );
  }

  /** The same for whoever has to be sure: null only where nothing masks, and
   *  it fails when that could not be read. */
  known(fresh = false): Observable<PersonalMap | null> {
    return this.values.read(fresh).pipe(
      switchMap(values =>
        values && !values.present
          ? of(null)
          : (values ? this.map() : of(null)).pipe(
              map(found => {
                if (!found) throw new Error('giveAccess.texts.lacks.failed');
                return found;
              })
            )
      )
    );
  }

  /** What somebody gets masked and what not: a text that leaves it out would
   *  read as if nothing were masked. */
  given(who: Who, rows: AccessRow[], fresh = false): Observable<Given> {
    return this.known(fresh).pipe(
      map(found => (found ? givenIn(found, who, rows) : new Map()))
    );
  }

  /** Says for everybody that a column holds no personal data. */
  notPersonal(id: string, reason: string): Observable<unknown> {
    return this.api.decide(id, null, reason || undefined).pipe(
      timeout(READ_MS),
      tap(saved => {
        if (saved.verdict !== 'clear') {
          throw new Error('giveAccess.columns.notSaved');
        }
      })
    );
  }

  /** The column is again what it was: by the scan, or by a person before. */
  personalAgain(id: string, decidedAs?: string | null): Observable<unknown> {
    return (
      decidedAs ? this.api.decide(id, decidedAs) : this.api.undecide(id)
    ).pipe(timeout(READ_MS));
  }

  /** How a column comes, for everybody who gets it masked. */
  setFormat(id: string, format: MaskFormat): Observable<ScannedValue> {
    return this.api
      .setFormat(id, format)
      .pipe(timeout(READ_MS)) as Observable<ScannedValue>;
  }

  /** Looks at single tables now, so that all their columns are known. */
  look(service: string, tables: string[]): Observable<LookedAt> {
    const parts = Array.from(
      { length: Math.ceil(tables.length / TABLES_AT_ONCE) },
      (_, i) => tables.slice(i * TABLES_AT_ONCE, (i + 1) * TABLES_AT_ONCE)
    );
    return from(parts).pipe(
      concatMap(names => this.lookAt(service, names)),
      reduce(
        (all, part) => ({
          columns: [...all.columns, ...part.columns],
          failed: [...all.failed, ...part.failed],
        }),
        { columns: [], failed: [] } as LookedAt
      )
    );
  }

  private lookAt(service: string, tables: string[]): Observable<LookedAt> {
    return this.http
      .post<LookReply>(
        `${DATA_MASKING_URL}/scan`,
        { service, tables },
        { context: silent() }
      )
      .pipe(
        timeout(READ_MS),
        switchMap(({ tables: said = [], resource = [] }) => {
          const that = (status: string) =>
            said.filter(t => t.status === status).map(({ table }) => table);
          const left = that('left');
          // It answers in time and says what is left; without any progress
          // asking again would not end.
          const more =
            left.length && left.length < tables.length
              ? this.lookAt(service, left)
              : of({ columns: [], failed: left });
          return more.pipe(
            map(rest => ({
              columns: [
                ...resource.filter(({ table }) => !left.includes(table)),
                ...rest.columns,
              ],
              failed: [...that('failed'), ...rest.failed],
            }))
          );
        })
      );
  }

  /** Emits once the database was read; fails when it could not be. */
  scan(service: string, again = true, madeUp = false): Observable<void> {
    return this.api.scan(service, madeUp).pipe(
      switchMap(() => timer(POLL_MS, POLL_MS)),
      exhaustMap(() =>
        this.api.overview(true).pipe(catchError(() => of(null)))
      ),
      filter(overview => overview?.scan.status === 'idle'),
      take(1),
      switchMap(() => this.api.tables(silent())),
      switchMap(services => {
        const found = services.find(s => s.service === service);
        if (found?.scannedAt && !found.scanError) return of(undefined);
        // Another scan was running, and this one did not start.
        return again && !found?.scanError
          ? this.scan(service, false, madeUp)
          : throwError(() => new Error('giveAccess.values.scanFailed'));
      }),
      timeout(SCAN_MS)
    );
  }
}
