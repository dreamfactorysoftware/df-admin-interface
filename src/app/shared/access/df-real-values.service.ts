import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, Injector, inject } from '@angular/core';
import {
  Observable,
  catchError,
  concat,
  defer,
  forkJoin,
  from,
  last,
  map,
  of,
  switchMap,
  tap,
  throwError,
  timeout,
} from 'rxjs';
import {
  DATA_MASKING_URL,
  DfDataMaskingApiService,
} from 'src/app/adf-data-masking/data-masking-api.service';
import {
  AccessPatch,
  AccessSettings,
  MaskingOverview,
} from 'src/app/adf-data-masking/data-masking.types';
import { DfUserDataService } from '../services/df-user-data.service';
import { DfCallsService } from '../calls/df-calls.service';
import { pressId } from '../interceptors/change-id.interceptor';
import { silent, toastOff } from '../utilities/http-contexts';
import { DfDecisionsService } from '../decisions/df-decisions.service';
import type { FormatChange, Watched } from '../rehearsal/rehearsal.types';
import type { Decided } from '../decisions/decisions.logic';
import { Kept } from '../state/kept';
import { DfScanFirstService } from './df-scan-first.service';
import type { OlderFacts } from './older-values';
import {
  NOTHING_MASKS,
  Previous,
  RealValues,
  Values,
  ValuesCaller,
  ValuesChange,
  ValuesChanged,
  ValuesRequest,
} from './real-values';

export * from './real-values';
export * from './values-state';

const CALLERS_URL = `${DATA_MASKING_URL}/callers`;
const KEEP_MS = 30_000;
const READ_MS = 20_000;
/** This part is not installed or not in the license. */
const ABSENT = [404, 501];
interface CallersReply {
  newKeys: Values;
  scripts: Values;
  callers: ValuesCaller[];
  version: string;
  defaults?: { ask?: boolean };
  newKeysColumns?: RealValues['newKeysColumns'];
  alsoChanged?: ValuesChanged['alsoChanged'];
  previous?: Previous | null;
}

/**
 * Who gets real values. Every page asks here, and nothing else works it out:
 * the server decides, this keeps its answer until something that decides is
 * changed.
 */
@Injectable({ providedIn: 'root' })
export class DfRealValuesService {
  private http = inject(HttpClient);
  private api = inject(DfDataMaskingApiService);
  private injector = inject(Injector);
  private decisions = inject(DfDecisionsService);
  private scanFirst = inject(DfScanFirstService);
  /** What was decided before a change, to go back to with it. */
  private decidedBefore = new WeakMap<Previous, Decided>();
  private formatsBefore = new WeakMap<Previous, FormatChange[]>();
  /** The press that wrote it, as the history knows it. */
  private pressOf = new WeakMap<Previous, string>();
  private kept = new Kept(() => this.ask(), KEEP_MS, 'values');

  /** Something was written that can change an answer: read again. */
  readonly changes$: Observable<unknown> = this.kept.changes$;
  /** Read again after every change, by whomever on this page. */
  readonly live$: Observable<RealValues | null> = this.kept.live$;

  constructor() {
    inject(DfUserDataService).userData$.subscribe(() => this.kept.forget());
  }

  /** Null when it could not be read, which is not the same as masked. */
  read(fresh = false): Observable<RealValues | null> {
    return this.kept.get(fresh);
  }

  /** All of the changes or none. Fails with the reason of the server. */
  set(
    changes: ValuesChange[],
    more: Omit<ValuesRequest, 'changes'> = {}
  ): Observable<ValuesChanged> {
    return defer(() => {
      const press = pressId();
      return this.setAll(changes, more).pipe(
        tap(({ previous }) => previous && this.pressOf.set(previous, press))
      );
    });
  }

  private setAll(
    changes: ValuesChange[],
    { seenAll, formats = [], watch, ...more }: Omit<ValuesRequest, 'changes'>
  ): Observable<ValuesChanged> {
    if (!formats.length) return this.setValues(changes, seenAll, more, watch);
    // The forms first: nobody gets a value in one that was not agreed to.
    return this.setFormats(formats, 'format').pipe(
      switchMap(() =>
        changes.length || Object.keys(more).some(key => key !== 'version')
          ? this.setValues(changes, seenAll, more, watch)
          : this.read(true).pipe(
              map(now => {
                if (!now) throw new Error('giveAccess.values.notSet');
                return {
                  now,
                  alsoChanged: [],
                  previous: { onlyFormats: true },
                  watched: watch ?? null,
                };
              })
            )
      ),
      tap(({ previous }) => {
        if (previous) this.formatsBefore.set(previous, formats);
      }),
      catchError((error: unknown) =>
        this.setFormats(formats, 'was').pipe(
          catchError(() => of(null)),
          switchMap(() => throwError(() => error))
        )
      )
    );
  }

  private setFormats(
    formats: FormatChange[],
    to: 'format' | 'was'
  ): Observable<unknown> {
    return concat(
      ...formats.map(change =>
        (to === 'format'
          ? this.api.setFormat(change.id, change.format, change.decides)
          : this.api
              .setFormat(change.id, change.was)
              .pipe(
                switchMap(done =>
                  change.decides ? this.api.undecide(change.id) : of(done)
                )
              )
        ).pipe(timeout(READ_MS))
      )
    ).pipe(last());
  }

  private setValues(
    changes: ValuesChange[],
    seenAll: boolean | undefined,
    more: Omit<ValuesRequest, 'changes'>,
    watch: Watched | undefined
  ): Observable<ValuesChanged> {
    const decided = this.decisions.decided();
    return forkJoin([this.overview(), this.read()]).pipe(
      switchMap(([overview, before]) =>
        (listsCallers(overview)
          ? this.write(overview, {
              ...(changes.length && { changes }),
              ...more,
            })
          : this.older(overview).pipe(
              switchMap(facts =>
                from(import('./older-values')).pipe(
                  switchMap(({ olderPatch, olderValues }) => {
                    const { patch, previous } = olderPatch(
                      changes,
                      facts,
                      olderValues(facts).callers
                    );
                    return this.writeOlder(patch, previous);
                  })
                )
              )
            )
        ).pipe(
          tap(({ now, previous }) => {
            if (previous) this.decidedBefore.set(previous, decided);
            this.decisions.noteValues(
              { changes, seenAll, ...more },
              before,
              now
            );
          }),
          map(done => ({ ...done, watched: watch ?? null }))
        )
      )
    );
  }

  /** For a role that nobody uses yet, so that no caller stands for it. */
  maskRole(roleId: number): Observable<unknown> {
    return this.api
      .updateAccess({
        roles: [
          {
            roleId,
            enabled: false,
            enforce: true,
            scope: 'except_restricted',
          },
        ],
      })
      .pipe(timeout(READ_MS));
  }

  /** Undoes a change; `previous` is what the change answered. */
  takeBack(previous: Previous): Observable<ValuesChanged> {
    return this.injector
      .get(DfCallsService)
      .takeBack(this.pressOf.get(previous), ['masking'], () =>
        this.writeBack(previous)
      )
      .pipe(
        switchMap(done => {
          if (done) return of(done);
          return this.read(true).pipe(
            map(now => {
              if (!now) throw new Error('giveAccess.values.notSet');
              this.noteBack(previous, now);
              return { now, alsoChanged: [], previous: null };
            })
          );
        })
      );
  }

  private noteBack(previous: Previous, now: RealValues): void {
    this.decisions.noteTakenBack(this.decidedBefore.get(previous), now);
  }

  private writeBack(previous: Previous): Observable<ValuesChanged> {
    const formats = this.formatsBefore.get(previous) ?? [];
    if (!formats.length) return this.valuesBack(previous);
    const forms = this.setFormats(formats, 'was');
    return previous['onlyFormats']
      ? forms.pipe(
          switchMap(() => this.read(true)),
          map(now => {
            if (!now) throw new Error('giveAccess.values.notSet');
            return { now, alsoChanged: [], previous: null };
          })
        )
      : this.valuesBack(previous).pipe(
          switchMap(done => forms.pipe(map(() => done)))
        );
  }

  private valuesBack(previous: Previous): Observable<ValuesChanged> {
    const access = previous['access'] as AccessPatch | undefined;
    return (
      access
        ? this.writeOlder(access, null)
        : this.overview().pipe(
            switchMap(overview => this.write(overview, { previous }))
          )
    ).pipe(tap(({ now }) => this.noteBack(previous, now)));
  }

  /** Undoes an entry of a log. What is masked again is no longer meant to go
   *  out as stored; what goes out again was not decided by that. */
  undoLogged(undo$: Observable<unknown>): Observable<unknown> {
    return undo$.pipe(
      tap(() =>
        this.read(true).subscribe(now => {
          if (now?.present) this.decisions.noteTakenBack(undefined, now);
        })
      )
    );
  }

  private write(
    overview: MaskingOverview,
    body: Record<string, unknown>
  ): Observable<ValuesChanged> {
    const changes = (body['changes'] ?? []) as ValuesChange[];
    return this.http
      .patch<CallersReply>(CALLERS_URL, body, { context: toastOff() })
      .pipe(
        timeout(READ_MS),
        this.scanFirst.offer(
          changes.flatMap(({ columns = [] }) =>
            columns.map(({ service }) => service)
          )
        ),
        switchMap(reply =>
          this.api.access(true).pipe(
            catchError(() => of(null)),
            map(access => ({
              now: listed(overview, reply, access),
              alsoChanged: reply.alsoChanged ?? [],
              previous: reply.previous ?? null,
            }))
          )
        ),
        tap(({ now }) => this.kept.put(now))
      );
  }

  private writeOlder(
    patch: AccessPatch,
    previous: Previous | null
  ): Observable<ValuesChanged> {
    return this.api.updateAccess(patch).pipe(
      timeout(READ_MS),
      switchMap(({ roles }) => {
        const kept = patch.roles?.every(asked =>
          roles.some(
            r =>
              r.roleId === asked.roleId &&
              r.enabled === asked.enabled &&
              !!r.enforce === !!asked.enforce
          )
        );
        if (!kept) throw new Error('giveAccess.values.notSet');
        return this.read(true);
      }),
      map(now => {
        if (!now) throw new Error('giveAccess.values.notSet');
        return { now, alsoChanged: [], previous };
      })
    );
  }

  private overview(): Observable<MaskingOverview> {
    return this.api.overview(true).pipe(timeout(READ_MS));
  }

  private ask(): Observable<RealValues | null> {
    return this.overview().pipe(
      switchMap(overview =>
        listsCallers(overview)
          ? forkJoin([
              this.http.get<CallersReply>(CALLERS_URL, { context: silent() }),
              this.api.access(true).pipe(catchError(() => of(null))),
            ]).pipe(
              timeout(READ_MS),
              map(([reply, access]) => listed(overview, reply, access))
            )
          : this.older(overview).pipe(
              switchMap(facts =>
                from(import('./older-values')).pipe(
                  map(({ olderValues }) => olderValues(facts))
                )
              )
            )
      ),
      catchError((error: unknown) =>
        of(
          error instanceof HttpErrorResponse && ABSENT.includes(error.status)
            ? NOTHING_MASKS
            : null
        )
      )
    );
  }

  private older(overview: MaskingOverview): Observable<OlderFacts> {
    return forkJoin({
      overview: of(overview),
      access: this.api.access(true),
      sources: from(
        import('src/app/adf-data-explorer/services/table-readers.service')
      ).pipe(
        switchMap(({ TableReadersService }) =>
          this.injector.get(TableReadersService).rights()
        )
      ),
      columns: this.api.columns(undefined, silent()),
    }).pipe(timeout(READ_MS));
  }
}

const listsCallers = ({ features }: MaskingOverview) =>
  !!features?.includes('callers');

function listed(
  { you, features }: MaskingOverview,
  {
    newKeys,
    scripts,
    callers,
    version,
    defaults,
    newKeysColumns,
  }: CallersReply,
  access: AccessSettings | null
): RealValues {
  return {
    present: true,
    newKeys,
    scripts,
    callers,
    version,
    byCaller: true,
    toolsSay: !!features?.includes('mcp_masked_fields'),
    canSet: true,
    canGrant: !!you?.canGrant,
    byColumn: ['caller_columns', 'callers_preview'].every(name =>
      features?.includes(name)
    ),
    decides: !!features?.includes('caller_decides'),
    ...(features?.includes('column_new_keys') && {
      columnNewKeys: true,
      newKeysColumns: newKeysColumns ?? [],
    }),
    ask: !!defaults?.ask,
    setRoles: access?.roles.filter(isSet).map(({ roleId }) => roleId) ?? null,
  };
}

const isSet = ({
  enabled,
  enforce,
  enforceAi,
  applyAlways,
}: AccessSettings['roles'][number]) =>
  enabled || !!enforce || !!enforceAi || !!applyAlways;
