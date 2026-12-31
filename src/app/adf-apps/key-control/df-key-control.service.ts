import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { TranslocoService } from '@ngneat/transloco';
import {
  Observable,
  catchError,
  filter,
  firstValueFrom,
  forkJoin,
  map,
  of,
  switchMap,
  take,
  tap,
  throwError,
  timeout,
} from 'rxjs';
import { DfAiAgentsService } from 'src/app/shared/access/df-ai-agents.service';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { listed } from 'src/app/shared/news/news.logic';
import { DfRehearsalService } from 'src/app/shared/rehearsal/df-rehearsal.service';
import { concernsSomebody } from 'src/app/shared/rehearsal/rehearsal.logic';
import type {
  RehearsalRequest,
  Watched,
} from 'src/app/shared/rehearsal/rehearsal.types';
import { LoggedChange } from 'src/app/shared/calls/calls.types';
import { consoleMark } from 'src/app/shared/calls/console-mark';
import { daysAgo } from 'src/app/shared/calls/df-call-counts.service';
import { DfCallsService } from 'src/app/shared/calls/df-calls.service';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { API_KEY_HEADER } from 'src/app/shared/constants/http-headers';
import { APP_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { environment } from '../../../../environments/environment';
import { BASE_URL, URLS } from 'src/app/shared/constants/urls';
import { silent, toastOff } from 'src/app/shared/utilities/http-contexts';
import { parseDfDate } from 'src/app/shared/utilities/access-usage';
import { DfApiLookupService } from 'src/app/shared/components/df-scope-map/api-lookup.service';
import { countOf, countText } from 'src/app/shared/calls/call-counts';
import { recordedSince } from 'src/app/shared/calls/call-words';
import {
  DeleteKeyChoice,
  DeleteKeyData,
  DfDeleteKeyDialogComponent,
} from './df-delete-key-dialog.component';
import {
  DfReplaceKeyDialogComponent,
  ReplaceKeyChoice,
  ReplaceKeyData,
} from './df-replace-key-dialog.component';
import {
  RoleAlone,
  RoleAloneService,
} from 'src/app/adf-services/delete-question/role-alone.service';
import { noteOwnCall } from 'src/app/shared/live/own-calls';
import { AppType } from 'src/app/shared/types/apps';
import {
  GenericCreateResponse,
  GenericListResponse,
} from 'src/app/shared/types/generic-http';
import {
  DfKeyCallsService,
  onlyTested,
  sinceKey,
} from '../df-manage-apps/key-calls.service';
import { DF_DIALOG } from 'src/app/shared/constants/dialog';
import { dialogOpener } from 'src/app/shared/utilities/dialog-opener';
import { generateApiKey } from 'src/app/shared/utilities/hash';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import {
  DfDuplicateKeyDialogComponent,
  DuplicateKeyChoice,
  DuplicateKeyData,
} from './df-duplicate-key-dialog.component';
import { DfKeyAgentsService } from './df-key-agents.service';
import { DfRoleCopyService, RoleSource } from './df-role-copy.service';
import {
  DfStartKeyDialogComponent,
  StartKeyChoice,
  StartKeyData,
} from './df-start-key-dialog.component';
import {
  DfStopKeyDialogComponent,
  StopKeyChoice,
  StopKeyData,
} from './df-stop-key-dialog.component';
import {
  KeyUse,
  LastUse,
  OldKey,
  dayAndTime,
  isSameReplacement,
  newKeyCalled,
  replacedIn,
  triesIn,
  KeyReplaced,
  stopIn,
  useIn,
  whoStopped,
} from './key-state';

const MONTH = 30;
/** Answers any key that is let in. */
const ANY_CALL = 'api_docs';
/** The question comes up at once; the calls it names may not take long. */
const FACTS_MS = 1500;
/** Changes of one key to look through for the one that stopped it. */
const CHANGES_READ = 50;
/** A server may give a new key the number of a deleted one. */
const changesOf = (id: number, made?: Date | null) => ({
  type: 'key',
  recordId: id,
  limit: CHANGES_READ,
  ...(made && { since: made }),
});
/** Tests since a key was replaced, for the first ones. */
const TRIES_READ = 200;

interface OldKeyReply {
  resource?: Array<{
    id: number;
    works: boolean;
    ended: boolean;
    replacedAt?: string | null;
    endsAt: string | null;
    lastCallAt: string | null;
    lastCallFrom: string | null;
    newKeyFirstCallAt: string | null;
  }>;
}

const oldKeysIn = ({ resource }: OldKeyReply): OldKey[] =>
  (resource ?? []).map(row => ({
    id: row.id,
    works: row.works,
    ended: row.ended,
    replacedAt: parseDfDate(row.replacedAt ?? null),
    endsAt: parseDfDate(row.endsAt),
    lastAt: parseDfDate(row.lastCallAt),
    from: row.lastCallFrom ?? '',
    newAt: parseDfDate(row.newKeyFirstCallAt),
  }));

/** Stops and starts keys, and checks what a key gets. */
@Injectable({ providedIn: 'root' })
export class DfKeyControlService {
  private apps = inject(APP_SERVICE_TOKEN);
  private callers = inject(DfCallersService);
  private dialog = inject(MatDialog);
  private transloco = inject(TranslocoService);
  private log = inject(DfCallsService);
  private roleCopy = inject(DfRoleCopyService);
  private snackbar = inject(DfSnackbarService);
  private http = inject(HttpClient);
  private user = inject(DfUserDataService);
  private keyCalls = inject(DfKeyCallsService);
  private aloneRoles = inject(RoleAloneService);
  private apis = inject(DfApiLookupService);
  private agents = inject(DfAiAgentsService);
  private keyAgents = inject(DfKeyAgentsService);
  private rehearsal = inject(DfRehearsalService);

  /** What refusing this key does to whoever calls with it: null where the
   *  server cannot say, 'nobody' where it is noticed by none. */
  private ending(id: number): Observable<RehearsalRequest | 'nobody' | null> {
    const change = { stop: [id] };
    return this.rehearsal.rehearse(change, true).pipe(
      map(answer =>
        !answer ? null : concernsSomebody(answer) ? change : ('nobody' as const)
      ),
      // It takes its time, and the dialog says that it is still looking.
      timeout({ first: FACTS_MS, with: () => of(change) }),
      catchError(() => of(null))
    );
  }

  /** Asks first, unless no program calls with the key: it can be started
   *  again where it was stopped. Emits once the server has stopped the key,
   *  and nothing when the answer was no. */
  stop(key: { id: number; name: string; apiKey: string }): Observable<void> {
    return this.stopAndWatch(key).pipe(map(() => undefined));
  }

  /** The same, with whose calls to watch from then on. */
  stopAndWatch(key: {
    id: number;
    name: string;
    apiKey: string;
  }): Observable<Watched | null> {
    const restoreFocus = dialogOpener();
    const ownKey = key.apiKey === environment.dfAdminApiKey;
    return this.ending(key.id).pipe(
      switchMap(change =>
        (change === 'nobody' && !ownKey
          ? this.set(key.id, false)
          : this.askToStop(
              key,
              ownKey,
              change === 'nobody' ? null : change,
              restoreFocus
            )
        ).pipe(
          map(() =>
            change
              ? {
                  at: this.rehearsal.now(),
                  callers: [{ id: `key|${key.id}`, name: key.name }],
                }
              : null
          )
        )
      )
    );
  }

  private askToStop(
    key: { id: number; name: string },
    ownKey: boolean,
    change: RehearsalRequest | null,
    restoreFocus: ReturnType<typeof dialogOpener>
  ): Observable<void> {
    return forkJoin({
      use: this.useOf(key.id).pipe(
        timeout({ first: FACTS_MS, with: () => of(undefined) }),
        catchError(() => of(undefined))
      ),
      servers: this.agents.all().pipe(
        map(agents =>
          listed(
            (agents ?? [])
              .filter(
                ({ kind, active, keyIds }) =>
                  kind === 'server' && active && keyIds.includes(key.id)
              )
              .map(({ name }) => name)
          )
        ),
        timeout({ first: FACTS_MS, with: () => of('') }),
        catchError(() => of(''))
      ),
      // Only a server that keeps notes sends the field.
      canNote: this.log.changes({ limit: 1 }).pipe(
        map(page => !!page?.rows.some(({ note }) => note !== undefined)),
        timeout({ first: FACTS_MS, with: () => of(false) }),
        catchError(() => of(false))
      ),
      day: this.lastDay(key.id),
      labels: this.apis.apis().pipe(
        map(apis => new Map(apis.map(({ name, label }) => [name, label]))),
        timeout({ first: FACTS_MS, with: () => of(undefined) }),
        catchError(() => of(undefined))
      ),
    }).pipe(
      switchMap(({ use, canNote, servers, day, labels }) =>
        this.dialog
          .open<DfStopKeyDialogComponent, StopKeyData, StopKeyChoice>(
            DfStopKeyDialogComponent,
            {
              data: {
                name: key.name,
                use,
                canNote,
                servers,
                ownKey,
                day,
                change,
                labels,
              },
              ...(change ? DF_DIALOG.middle : DF_DIALOG.small),
              restoreFocus,
            }
          )
          .afterClosed()
      ),
      filter(Boolean),
      switchMap(({ note }) => this.set(key.id, false, note))
    );
  }

  /** Its calls in the last 24 hours, which midnight does not cut. */
  lastDay(id: number): Observable<string | undefined> {
    const day = daysAgo(1);
    return this.callers.all().pipe(
      take(1),
      switchMap(callers => {
        // A server may give a new key the number of a deleted one.
        const since = sinceKey(
          day,
          callers.find(({ keyId }) => keyId === id)?.createdAt
        );
        return this.log.summary({ appId: id, since });
      }),
      map(log => {
        const known = log && recordedSince(log);
        return log && known && known <= day
          ? countText(countOf(log.rows).calls, !!log.truncated)
          : undefined;
      }),
      timeout({ first: FACTS_MS, with: () => of(undefined) }),
      catchError(() => of(undefined))
    );
  }

  /** The log knows tests from calls; older servers only have the sums. */
  private useOf(id: number): Observable<KeyUse | undefined> {
    return forkJoin({
      callers: this.callers.all().pipe(take(1)),
      apis: this.apis.apis().pipe(catchError(() => of([]))),
    }).pipe(
      switchMap(({ callers, apis }) => {
        const caller = callers.find(({ keyId }) => keyId === id);
        const from = sinceKey(daysAgo(MONTH), caller?.createdAt);
        const labels = new Map(apis.map(({ name, label }) => [name, label]));
        return this.log.summary({ appId: id, since: from }).pipe(
          map(log => useIn(caller, log, from)),
          map(
            use =>
              use && {
                ...use,
                apis: use.apis.map(({ service, calls }) => ({
                  service: labels.get(service) || service,
                  calls,
                })),
              }
          )
        );
      })
    );
  }

  /** The change that stopped the key. Null when nobody knows. */
  stopOf(id: number, made?: Date | null): Observable<LoggedChange | null> {
    return this.log.changes(changesOf(id, made)).pipe(
      map(page => page && stopIn(page.rows)),
      catchError(() => of(null))
    );
  }

  /** When the key was last replaced, whether its new one has called since, and
   *  how these pages tried both. Null where nobody knows. */
  replacedOf(id: number, made?: Date | null): Observable<KeyReplaced | null> {
    return this.log.changes(changesOf(id, made)).pipe(
      switchMap(page => {
        const change = page && replacedIn(page.rows);
        if (!change) return of(null);
        const after = { appId: id, since: change.at };
        return forkJoin([
          this.log.calls({ ...after, console: false, limit: CHANGES_READ }),
          this.log.calls({ ...after, console: true, limit: TRIES_READ }),
        ]).pipe(
          switchMap(([calls, tries]) => {
            if (!calls) return of(null);
            const got = calls.rows
              .filter(({ reason }) => reason !== 'old_key')
              .map(({ at }) => at);
            return (got.length ? this.readOldKeys(id) : of([])).pipe(
              map(keys => ({
                change,
                called: newKeyCalled(
                  got,
                  keys.find(old => isSameReplacement(old, change.at))
                ),
                tries: triesIn(tries?.rows ?? []),
              }))
            );
          })
        );
      }),
      catchError(() => of(null))
    );
  }

  /** Who called last and how much, for whoever replaces the key. */
  private lastUseOf(id: number): Observable<LastUse | undefined> {
    return forkJoin({
      callers: this.callers.all().pipe(take(1)),
      week: this.keyCalls.read(new Date(), id),
      last: this.log.calls({ appId: id, console: false, limit: 1 }),
    }).pipe(
      map(({ callers, week, last }) => {
        const caller = callers.find(({ keyId }) => keyId === id);
        // A call from before the key was made is one of an earlier key.
        const made = caller?.createdAt;
        const newest = last?.rows[0];
        const call = newest && made && newest.at < made ? null : newest;
        // The older statistics count a test like any other call.
        const counted = caller?.lastUsedAt ?? null;
        const lastAt =
          [
            call?.at,
            week?.last.get(id),
            onlyTested(week, id, counted) ? null : counted,
          ].find(at => at && !(made && at < made)) ?? null;
        return {
          lastAt,
          from: call?.clientIp ?? '',
          calls: week
            ? countText(week.counts.get(id)?.calls ?? 0, week.atLeast)
            : '',
          unused: !lastAt && (!!week || !!caller?.usageKnown),
        };
      }),
      timeout({ first: FACTS_MS, with: () => of(undefined) }),
      catchError(() => of(undefined))
    );
  }

  /** The one question before a key is replaced, on whatever page. `overlap`:
   *  the old key can go on for a while, unless it is stopped. Emits nothing
   *  when the answer was no. */
  askReplace(key: {
    id: number;
    name: string;
    active: boolean;
    overlap: boolean;
    leaked?: boolean;
  }): Observable<ReplaceKeyChoice> {
    const { id, ...about } = key;
    const restoreFocus = dialogOpener();
    return forkJoin([
      this.lastUseOf(id),
      key.active ? this.ending(id) : of(null),
    ]).pipe(
      switchMap(([use, ending]) =>
        this.dialog
          .open<DfReplaceKeyDialogComponent, ReplaceKeyData, ReplaceKeyChoice>(
            DfReplaceKeyDialogComponent,
            {
              data: {
                ...about,
                overlap: key.overlap && key.active,
                use,
                change: ending === 'nobody' ? null : ending,
              },
              ...DF_DIALOG.middle,
              autoFocus: 'dialog',
              restoreFocus,
            }
          )
          .afterClosed()
      ),
      filter(Boolean)
    );
  }

  /** Asks how long the old key goes on, then gives the app a new one, which
   *  works at once, also where the old one was stopped. Emits the new key, and
   *  nothing when the answer was no. */
  replace(
    app: AppType,
    leaked = false
  ): Observable<{ apiKey: string; hours: number }> {
    return this.askReplace({
      id: app.id,
      name: app.name,
      active: app.isActive,
      overlap: app.oldKeyUntil !== undefined,
      ...(leaked && { leaked }),
    }).pipe(
      switchMap(({ hours }) => {
        const apiKey = generateApiKey();
        return this.apps
          .patch(
            app.id,
            { apiKey, ...(!app.isActive && { isActive: true }) },
            {
              snackbarSuccess: 'apps.key.replaced',
              ...(hours && {
                additionalParams: [{ key: 'old_key_hours', value: hours }],
              }),
            }
          )
          .pipe(map(() => ({ apiKey, hours })));
      })
    );
  }

  /** The keys before this one, newest first. Empty when that is not known. */
  oldKeys(id: number): Observable<OldKey[]> {
    return this.readOldKeys(id).pipe(catchError(() => of([])));
  }

  /** The same for whoever has to be sure: it fails when that could not be
   *  read. A server that does not know old keys has none. */
  private readOldKeys(id: number): Observable<OldKey[]> {
    return this.http
      .get<OldKeyReply>(`${URLS.APP}/${id}/old_key`, { context: silent() })
      .pipe(
        map(oldKeysIn),
        catchError(error =>
          normalizeError(error).status === 404
            ? of([])
            : throwError(() => error)
        )
      );
  }

  /** From now on the old key is refused. */
  endOldKey(id: number): Observable<OldKey[]> {
    return this.http
      .patch<OldKeyReply>(
        `${URLS.APP}/${id}/old_key`,
        { hours: 0 },
        { context: toastOff() }
      )
      .pipe(map(oldKeysIn));
  }

  /** Asks, and offers to delete the role as well when nothing else uses it,
   *  or to stop the key instead. Emits which of the two was done, and nothing
   *  when the answer was no. */
  delete(key: {
    id: number;
    name: string;
    apiKey: string;
    active: boolean;
  }): Observable<'deleted' | 'stopped'> {
    const restoreFocus = dialogOpener();
    const ownKey = key.apiKey === environment.dfAdminApiKey;
    return forkJoin([
      this.lastUseOf(key.id),
      key.active ? this.ending(key.id) : of(null),
    ]).pipe(
      switchMap(([use, ending]) =>
        this.dialog
          .open<DfDeleteKeyDialogComponent, DeleteKeyData, DeleteKeyChoice>(
            DfDeleteKeyDialogComponent,
            {
              data: {
                name: key.name,
                canStop: key.active && !ownKey,
                ownKey,
                use,
                change: ending === 'nobody' ? null : ending,
                role: this.aloneRoles
                  .of([key.id])
                  .pipe(map(roles => roles.get(key.id) ?? null)),
              },
              ...(ending && ending !== 'nobody'
                ? DF_DIALOG.middle
                : DF_DIALOG.small),
              restoreFocus,
            }
          )
          .afterClosed()
      ),
      filter(Boolean),
      switchMap(({ stop, role }) =>
        stop
          ? this.set(key.id, false).pipe(map(() => 'stopped' as const))
          : this.remove(key.id, role)
      )
    );
  }

  private remove(id: number, role: RoleAlone | null): Observable<'deleted'> {
    return this.apps.delete(id, { snackbarSuccess: 'apps.deleteSuccess' }).pipe(
      switchMap(() => (role ? this.aloneRoles.remove(role.id) : of(true))),
      tap(done => {
        if (done || !role) return;
        this.snackbar.openSnackBar(
          this.transloco.translate('keysLeft.stillRunning', {
            names: role.name,
          }),
          'error'
        );
      }),
      tap(() => this.callers.all(true).subscribe({ error: () => undefined })),
      map(() => 'deleted' as const)
    );
  }

  /** Asks once when somebody stopped it. Emits what was chosen: a new key in
   *  its place is for the page of the key. `replaced`: it already has one. The
   *  agents that were stopped in the same press start with it. */
  start(
    key: { id: number; name?: string },
    { replaced = false } = {}
  ): Observable<StartKeyChoice> {
    const start = () =>
      this.keyAgents.stopped(key.id).pipe(
        switchMap(agents =>
          this.set(key.id, true).pipe(
            switchMap(() =>
              this.keyAgents.start(agents.filter(({ together }) => together))
            ),
            map(left => [
              ...agents.filter(({ together }) => !together),
              ...left,
            ])
          )
        ),
        tap(down => {
          if (!down.length) return;
          this.snackbar.openSnackBar(
            this.transloco.translate('apps.stop.agentsDown', {
              names: listed(down.map(({ name }) => name)),
            }),
            'warning'
          );
        }),
        map(() => 'start' as const)
      );
    if (replaced) return start();
    const restoreFocus = dialogOpener();
    return this.stopOf(key.id).pipe(
      timeout({ first: FACTS_MS, with: () => of(null) }),
      switchMap(change =>
        (change
          ? this.dialog
              .open<DfStartKeyDialogComponent, StartKeyData, StartKeyChoice>(
                DfStartKeyDialogComponent,
                {
                  data: {
                    name: key.name ?? change.name,
                    note: change.note ?? '',
                    by: {
                      ...whoStopped(change, this.user.userData?.id),
                      when: dayAndTime(
                        change.at,
                        new Date(),
                        this.transloco.getActiveLang() || 'en'
                      ),
                    },
                  },
                  ...DF_DIALOG.small,
                  restoreFocus,
                }
              )
              .afterClosed()
          : of('start' as const)
        ).pipe(
          filter(Boolean),
          switchMap(choice => (choice === 'start' ? start() : of(choice)))
        )
      )
    );
  }

  private set(id: number, active: boolean, note = ''): Observable<void> {
    return this.apps
      .patch(
        id,
        { isActive: active },
        {
          snackbarSuccess: active ? 'apps.stop.started' : 'apps.stop.stopped',
          ...(note && {
            additionalParams: [{ key: 'change_note', value: note }],
          }),
        }
      )
      .pipe(
        // Whoever asks next must not see the state from before.
        tap(() => this.callers.all(true).subscribe({ error: () => undefined })),
        map(() => undefined)
      );
  }

  /** Asks for a name and whether the two share a role, then makes a key with
   *  the same settings. Emits the id of the new one, and nothing when it was
   *  called off. */
  duplicate(id: number): Observable<number> {
    const restoreFocus = dialogOpener();
    return forkJoin({
      app: this.apps.get<AppType>(id, { related: 'role_by_role_id' }),
      all: this.apps.getAll<GenericListResponse<AppType>>({
        limit: 1000,
        fields: 'name',
      }),
    }).pipe(
      switchMap(({ app, all }) =>
        (app.roleId ? this.roleCopy.read(app.roleId) : of(null)).pipe(
          switchMap(source =>
            this.dialog
              .open<
                DfDuplicateKeyDialogComponent,
                DuplicateKeyData,
                DuplicateKeyChoice
              >(DfDuplicateKeyDialogComponent, {
                ...DF_DIALOG.middle,
                data: {
                  name: app.name,
                  names: all.resource.map(({ name }) => name),
                  active: app.isActive,
                  role: app.roleId
                    ? (app.roleByRoleId?.name ?? `#${app.roleId}`)
                    : null,
                  roleId: app.roleId ?? null,
                  ownRole: source,
                },
                restoreFocus,
              })
              .afterClosed()
              .pipe(
                filter(Boolean),
                switchMap(({ name, ownRole, readOnly, masked }) =>
                  ownRole && source
                    ? this.withOwnRole(app, name, source, {
                        readOnly,
                        masked,
                      })
                    : this.copyOf(app, name)
                )
              )
          )
        )
      ),
      map(({ resource }) => resource[0].id),
      tap(() => this.callers.all(true).subscribe({ error: () => undefined }))
    );
  }

  private withOwnRole(
    app: AppType,
    name: string,
    source: RoleSource,
    less: { readOnly?: boolean; masked?: boolean }
  ) {
    return this.roleCopy.create(source, name, less).pipe(
      catchError(err => {
        this.snackbar.openError(normalizeError(err));
        return throwError(() => err);
      }),
      switchMap(roleId =>
        this.copyOf({ ...app, roleId }, name).pipe(
          switchMap(made => {
            const [{ id }] = made.resource;
            return (
              less.masked ? of(null) : this.roleCopy.maskColumns(source, id)
            ).pipe(
              map(() => made),
              // Better no copy than one that gets more than the first.
              catchError(err => {
                this.snackbar.openError(normalizeError(err));
                return this.apps.delete(id, { errorHandling: 'silent' }).pipe(
                  catchError(() => of(null)),
                  switchMap(() => throwError(() => err))
                );
              })
            );
          }),
          // Nobody would know what the role is for.
          catchError(err =>
            this.roleCopy
              .remove(roleId)
              .pipe(switchMap(() => throwError(() => err)))
          )
        )
      )
    );
  }

  private copyOf(app: AppType, name: string) {
    return this.apps.create<GenericCreateResponse>(
      {
        resource: [
          {
            name,
            description: app.description,
            api_key: generateApiKey(),
            is_active: app.isActive,
            type: app.type,
            role_id: app.roleId || null,
            url: app.url || null,
            storage_service_id: app.storageServiceId || null,
            storage_container: app.storageContainer || null,
            path: app.path || null,
            requires_fullscreen: app.requiresFullscreen,
            allow_fullscreen_toggle: app.allowFullscreenToggle,
            toggle_location: app.toggleLocation,
          },
        ],
      },
      {
        snackbarSuccess: 'apps.alerts.duplicateSuccess',
        fields: '*',
        related: 'role_by_role_id',
      }
    );
  }

  /** What a key that was replaced gets. The server no longer knows whose it
   *  was, so the call is not one of any key. */
  async tryOld(apiKey: string, path: string): Promise<number | null> {
    try {
      return (await this.fetch(apiKey, path)).status;
    } catch {
      return null;
    }
  }

  // Not through HttpClient, which would add the session of this person.
  private async fetch(apiKey: string, path: string): Promise<Response> {
    return fetch(`${BASE_URL}/${path}`, {
      headers: {
        ...(await firstValueFrom(consoleMark())),
        [API_KEY_HEADER]: apiKey,
      },
      credentials: 'omit',
      cache: 'no-store',
    });
  }

  /** One call with the key alone, as an app makes it: the HTTP status, or null
   *  when no answer came. */
  async call(
    key: { id: number; apiKey: string },
    path: string | null
  ): Promise<number | null> {
    try {
      const { status } = await this.fetch(key.apiKey, path ?? ANY_CALL);
      noteOwnCall(key.id, status);
      return status;
    } catch {
      return null;
    }
  }
}
