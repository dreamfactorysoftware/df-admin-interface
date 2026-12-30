import { DF_DIALOG } from '../constants/dialog';
import { HttpClient } from '@angular/common/http';
import { Injectable, Injector, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { TranslocoService } from '@ngneat/transloco';
import {
  Observable,
  catchError,
  defer,
  filter,
  forkJoin,
  map,
  of,
  switchMap,
  take,
  throwError,
} from 'rxjs';
import { DfDataMaskingApiService } from 'src/app/adf-data-masking/data-masking-api.service';
import type { MaskedColumn } from 'src/app/adf-data-masking/data-masking.types';
import {
  ConfirmDialogOptions,
  DfConfirmDialogComponent,
} from '../components/df-confirm-dialog/df-confirm-dialog.component';
import { DfCallContextService } from '../calls/df-call-context.service';
import { DfCallsService } from '../calls/df-calls.service';
import { pressId } from '../interceptors/change-id.interceptor';
import type { Leaving } from '../calls/leaving';
import { URLS } from '../constants/urls';
import { DfSnackbarService } from '../services/df-snackbar.service';
import { normalizeError } from '../utilities/app-error';
import { silent } from '../utilities/http-contexts';
import { VERB, Verb } from './access-rule';
import { Caller } from './access.types';
import { rowsToAdd } from './add-grants';
import { RoleRow, rowsToRead } from './allow-table.logic';
import {
  AllowAnswer,
  AllowDialogData,
  DfAllowDialogComponent,
} from './df-allow-dialog.component';
import {
  TableColumns,
  allowWord,
  allowedColumns,
  tableColumns,
} from './allow-columns';
import type { Picks } from './column-picks';
import { DfCallersService } from './df-callers.service';
import { DfPersonalColumnsService } from './df-personal-columns.service';
import {
  DfRealValuesService,
  Previous,
  Values,
  callerOf,
  movesWith,
} from './df-real-values.service';

const RELATED = 'role_service_access_by_role_id';
type RoleReply = { roleServiceAccessByRoleId?: RoleRow[] } | null;

/** Personal data that a yes would let out, and how one can answer. */
export interface AllowChoice {
  keyId: number;
  /** This person may give real values. */
  canGrant: boolean;
  /** The personal columns of the table. */
  columns: string[];
  /** No scan has read the table, so the columns are judged by their names. */
  needsScan: boolean;
  /** What else gets masked with it. */
  alsoMasked: string[];
  /** The key is masked now; real values would count for all it reads. */
  masked: boolean;
  /** Everybody whose values change with those of the key. */
  others: string[];
  /** Chosen until somebody chooses. */
  start: Values;
  /** Where single columns can be set: then only this table changes, and
   *  `alsoMasked` is empty. */
  single?: TableColumns | null;
}

/** An answer to such a choice. */
export interface Chosen {
  values: Values;
  /** Columns that go out otherwise. */
  picks?: Picks;
  choice: AllowChoice;
}

/** Lets an existing key use one more table. */
@Injectable({ providedIn: 'root' })
export class DfAllowTableService {
  private http = inject(HttpClient);
  private injector = inject(Injector);
  private dialog = inject(MatDialog);
  private callers = inject(DfCallersService);
  private values = inject(DfRealValuesService);
  private personal = inject(DfPersonalColumnsService);
  private context = inject(DfCallContextService);
  private masking = inject(DfDataMaskingApiService);
  private snackbar = inject(DfSnackbarService);
  private transloco = inject(TranslocoService);

  /** Asks first. Emits whether the table was added, or completes. */
  allowRead(
    caller: Caller,
    serviceName: string,
    table: string
  ): Observable<boolean> {
    return this.callers.all().pipe(
      take(1),
      catchError(() => of([] as Caller[])),
      switchMap(all =>
        this.context.leaving(serviceName, table, { key: caller.keyId }).pipe(
          switchMap(found => this.choice(caller, serviceName, table, found)),
          catchError(() => of(null)),
          switchMap(choice => this.ask(caller, all, table, choice))
        )
      ),
      filter(Boolean),
      switchMap(({ chosen }: { chosen?: Chosen }) =>
        this.allow(caller.roleId as number, serviceName, table, 'GET', chosen)
      ),
      map(() => true),
      catchError(error => {
        this.snackbar.openSnackBar(normalizeError(error).message, 'error');
        return of(false);
      })
    );
  }

  /** Emits the answer, or undefined when somebody cancelled. */
  private ask(
    caller: Caller,
    all: Caller[],
    table: string,
    choice: AllowChoice | null
  ): Observable<{ chosen?: Chosen } | undefined> {
    const others = all
      .filter(c => c.roleId === caller.roleId && c.keyId !== caller.keyId)
      .map(c => c.name);
    const text = { key: caller.name, table, others: others.join(', ') };
    const t = (key: string) =>
      this.transloco.translate(`liveData.allow.${key}`, text);
    if (choice) {
      return this.dialog
        .open<DfAllowDialogComponent, AllowDialogData, AllowAnswer>(
          DfAllowDialogComponent,
          {
            data: { title: t('title'), name: caller.name, choice },
            ...DF_DIALOG.middle,
          }
        )
        .afterClosed()
        .pipe(map(answer => answer && { chosen: { ...answer, choice } }));
    }
    return this.dialog
      .open<DfConfirmDialogComponent, ConfirmDialogOptions, boolean>(
        DfConfirmDialogComponent,
        {
          data: {
            title: t('title'),
            message: t(others.length ? 'shared' : 'message'),
            confirm: 'liveData.allow.confirm',
            destructive: false,
          },
        }
      )
      .afterClosed()
      .pipe(map(yes => (yes ? {} : undefined)));
  }

  /** What somebody can choose for the personal data of a table. Null where
   *  there is none, or the server cannot set it for a key. */
  choice(
    { keyId, rows }: Caller,
    service: string,
    table: string,
    found: Leaving
  ): Observable<AllowChoice | null> {
    const columns = [...found.clear, ...found.masked, ...found.unsure];
    return forkJoin([
      this.values.read(!!columns.length),
      this.masking
        .columns(undefined, silent())
        .pipe(catchError(() => of([] as MaskedColumn[]))),
    ]).pipe(
      map(([values, scan]): AllowChoice | null => {
        const caller = values && callerOf(values, { key: keyId });
        if (!caller || !values.canSet) return null;
        const masked = caller.values === 'masked';
        const single = values.byColumn
          ? tableColumns(caller, rows ?? [], service, table, columns, scan)
          : null;
        if (!columns.length && !single?.follow.length) return null;
        if (single) {
          return {
            keyId,
            canGrant: values.canGrant,
            columns,
            needsScan: found.source !== 'scan',
            alsoMasked: [],
            masked,
            others: caller.sharedWith,
            start: 'masked',
            single,
          };
        }
        return {
          keyId,
          canGrant: values.canGrant,
          columns,
          needsScan: found.source !== 'scan',
          alsoMasked: caller.reads
            .filter(
              r =>
                (r.service !== service || r.table !== table) &&
                r.columns.some(({ gets }) => gets === 'real')
            )
            .map(r =>
              r.service === service ? r.table : `${r.service}/${r.table}`
            ),
          masked,
          others: movesWith(
            values,
            caller,
            caller.values === 'real' ? 'masked' : 'real'
          ),
          start: caller.sharedWith.length ? caller.values : 'masked',
        };
      })
    );
  }

  /**
   * Allows one method on a table, for a page that has said itself what that
   * means. Emits what takes it back: these rows and no others.
   */
  allow(
    roleId: number,
    serviceName: string,
    table: string,
    verb: Verb = 'GET',
    chosen?: Chosen
  ): Observable<() => Observable<unknown>> {
    return defer(() => {
      const press = pressId();
      return this.allowNow(roleId, serviceName, table, verb, chosen).pipe(
        map(
          back => () =>
            this.values.undoLogged(
              this.injector
                .get(DfCallsService)
                .takeBack<unknown>(press, ['role', 'masking'], back)
            )
        )
      );
    });
  }

  private allowNow(
    roleId: number,
    serviceName: string,
    table: string,
    verb: Verb,
    chosen?: Chosen
  ): Observable<() => Observable<unknown>> {
    if (!chosen) return this.addRows(roleId, serviceName, table, verb);
    const { values, choice } = chosen;
    if (choice.single) {
      return this.allowColumns(
        roleId,
        serviceName,
        table,
        verb,
        chosen,
        choice.single
      );
    }
    const add = () => this.addRows(roleId, serviceName, table, verb);
    const set = () =>
      this.values.set([{ kind: 'key', id: `${choice.keyId}`, values }]);
    const restore = (previous: Previous | null): Observable<unknown> =>
      previous ? this.values.takeBack(previous) : of(null);
    // After the way back the table is closed before the mask changes.
    const both =
      (rows: () => Observable<unknown>, previous: Previous | null) => () =>
        rows().pipe(switchMap(() => restore(previous)));

    if (values === 'real') {
      if (!choice.masked) return add();
      return add().pipe(
        switchMap(rows =>
          set().pipe(
            map(({ previous }) => both(rows, previous)),
            // Nobody got what was asked for, so nothing changes.
            catchError(error =>
              rows().pipe(
                catchError(() => of(null)),
                switchMap(() => throwError(() => error))
              )
            )
          )
        )
      );
    }
    const known: Observable<unknown> = choice.needsScan
      ? this.scan(choice, serviceName, table)
      : of(undefined);
    return known.pipe(
      switchMap(() =>
        choice.masked
          ? add()
          : set().pipe(
              switchMap(({ previous }) =>
                add().pipe(
                  map(rows => both(rows, previous)),
                  catchError(error => this.closedAgain(previous, error))
                )
              )
            )
      )
    );
  }

  /** Sets the columns of this table and no others, then opens it. */
  private allowColumns(
    roleId: number,
    serviceName: string,
    table: string,
    verb: Verb,
    { values, picks = new Map(), choice }: Chosen,
    single: TableColumns
  ): Observable<() => Observable<unknown>> {
    const scans =
      choice.needsScan && allowWord(choice, values, picks) !== 'real';
    return (
      scans ? this.scan(choice, serviceName, table) : of([] as string[])
    ).pipe(
      switchMap(found => {
        const columns = allowedColumns(single, values, picks, found);
        return this.values.set([
          { kind: 'key', id: `${choice.keyId}`, columns },
        ]);
      }),
      switchMap(({ previous }) =>
        this.addRows(roleId, serviceName, table, verb).pipe(
          // After the way back the table is closed before the masks change.
          map(
            rows => () =>
              rows().pipe(
                switchMap(() =>
                  previous ? this.values.takeBack(previous) : of(null)
                )
              )
          ),
          catchError(error => this.closedAgain(previous, error))
        )
      )
    );
  }

  /** The table was refused, so the masks go back. Without a clear answer it
   *  may be open, and then they stay. */
  private closedAgain(
    previous: Previous | null,
    error: unknown
  ): Observable<never> {
    const { kind } = normalizeError(error);
    const back: Observable<unknown> =
      !previous || kind === 'network' || kind === 'server'
        ? of(null)
        : this.values.takeBack(previous).pipe(catchError(() => of(null)));
    return back.pipe(switchMap(() => throwError(() => error)));
  }

  /** Emits every personal column of the table. Fails when one of those that
   *  were named is not among them. */
  private scan(
    { columns, keyId }: AllowChoice,
    serviceName: string,
    table: string
  ): Observable<string[]> {
    return this.personal.scan(serviceName).pipe(
      switchMap(() => this.context.leaving(serviceName, table, { key: keyId })),
      map(({ clear, masked, unsure }) => {
        const now = [...clear, ...masked, ...unsure];
        if (columns.some(column => !now.includes(column))) {
          throw new Error('giveAccess.values.scanMissed');
        }
        return now;
      })
    );
  }

  private addRows(
    roleId: number,
    serviceName: string,
    table: string,
    verb: Verb
  ): Observable<() => Observable<unknown>> {
    return forkJoin({
      services: this.http.get<{ resource?: Array<{ id: number }> }>(
        URLS.SYSTEM_SERVICE,
        {
          params: { fields: 'id', filter: `name='${serviceName}'` },
          context: silent(),
        }
      ),
      role: this.http.get<RoleReply>(`${URLS.ROLES}/${roleId}`, {
        params: { related: RELATED },
        context: silent(),
      }),
    }).pipe(
      switchMap(({ services, role }) => {
        const serviceId = services.resource?.[0]?.id;
        if (!serviceId) throw new Error('errors.unknown');
        const before = role?.roleServiceAccessByRoleId ?? [];
        const changes =
          verb === 'GET'
            ? rowsToRead(before, serviceId, serviceName, table)
            : rowsToAdd(before, [
                {
                  service_id: serviceId,
                  component: `_table/${table}/*`,
                  verb_mask: VERB[verb],
                  requestor_mask: 3,
                  filters: [],
                  filter_op: 'AND',
                },
              ]);
        if (!changes) throw new Error('liveData.allow.byHand');
        return this.save(roleId, changes).pipe(
          map(
            after => () => this.save(roleId, takenBack(before, changes, after))
          )
        );
      })
    );
  }

  /** Only what is sent changes; the other rows stay. */
  private save(
    roleId: number,
    rows: Array<Record<string, unknown>>
  ): Observable<RoleReply> {
    if (!rows.length) return of(null);
    return this.http.patch<RoleReply>(
      `${URLS.ROLES}/${roleId}`,
      { [RELATED]: rows },
      { params: { related: RELATED }, context: silent() }
    );
  }
}

/** The rows that undo `changes`; without a role a row goes. */
function takenBack(
  before: RoleRow[],
  changes: Array<Record<string, unknown>>,
  after: RoleReply
): Array<Record<string, unknown>> {
  const masks = new Map(before.map(row => [row.id, row.verbMask]));
  const isNew = (row: RoleRow) =>
    !masks.has(row.id) &&
    changes.some(
      c => c['component'] === row.component && c['service_id'] === row.serviceId
    );
  return [
    ...changes
      .map(({ id }) => id as number)
      .filter(id => masks.has(id))
      .map(id => ({ id, verb_mask: masks.get(id) })),
    ...(after?.roleServiceAccessByRoleId ?? [])
      .filter(isNew)
      .map(({ id }) => ({ id, role_id: null })),
  ];
}
