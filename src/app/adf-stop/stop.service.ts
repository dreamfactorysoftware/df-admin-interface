import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  Observable,
  catchError,
  forkJoin,
  map,
  of,
  switchMap,
  take,
  throwError,
} from 'rxjs';
import {
  DfKeyAgentsService,
  StoppedAgent,
} from '../adf-apps/key-control/df-key-agents.service';
import { DfKeyControlService } from '../adf-apps/key-control/df-key-control.service';
import {
  KeyTry,
  isOn,
  replacedIn,
  stopIn,
} from '../adf-apps/key-control/key-state';
import { type AccessRow, canCall } from '../shared/access/access-rule';
import type { Caller } from '../shared/access/access.types';
import { DfCallersService } from '../shared/access/df-callers.service';
import type { Call, LoggedChange } from '../shared/calls/calls.types';
import { countOf } from '../shared/calls/call-counts';
import { recordedSince } from '../shared/calls/call-words';
import { daysAgo } from '../shared/calls/df-call-counts.service';
import { DfCallsService } from '../shared/calls/df-calls.service';
import { URLS } from '../shared/constants/urls';
import {
  DfKeyLinksService,
  KeyLink,
  LinkTime,
  NewKeyLink,
} from '../shared/key-link/df-key-links.service';
import { Contact, DfPeopleService } from '../shared/rules/people.service';
import type { Api } from '../shared/rules/rules.types';
import { DfSystemConfigDataService } from '../shared/services/df-system-config-data.service';
import { DfUserDataService } from '../shared/services/df-user-data.service';
import { whoIs } from '../shared/shell/who';
import { parseDfDate } from '../shared/utilities/access-usage';
import { generateApiKey } from '../shared/utilities/hash';
import { silent } from '../shared/utilities/http-contexts';

export const LINK_TIME: LinkTime = '24h';
const WEEK = 7;
/** Enough to say who tries; how often is said as "at least". */
const READ = 100;
const DAY_MS = 86_400_000;
/** What happened to a key stays on its page for so long. */
export const HISTORY_MS = 14 * DAY_MS;

/** Calls that came with a key that no longer works. */
export interface Tried {
  calls: number;
  atLeast: boolean;
  lastAt: Date | null;
  from: string[];
}

/** Where the calls of a week came from. */
export interface From {
  /** All of them; null where only those with an address are counted. */
  calls: number | null;
  /** Those with a recorded address. */
  placed: number;
  addresses: string[];
  /** Other keys call from there too. */
  shared: boolean;
}

/** Something somebody did to the key. */
export interface Turn {
  what: 'stopped' | 'started' | 'newKey';
  at: Date;
}

/** How a key was used before it was stopped. */
export interface Before {
  /** In the 24 hours before; null where that is not counted. */
  day: Tally24 | null;
  last: Date | null;
}
interface Tally24 {
  calls: number;
  atLeast: boolean;
}

export interface KeyNow {
  key: Caller;
  /** Who owns it, with a deputy. Null: nobody is entered, or not kept here. */
  owner: Contact | null;
  deputy: Contact | null;
  /** The change that stopped it, or that stopped the key before this one. */
  stop: LoggedChange | null;
  replaced: LoggedChange | null;
  link: KeyLink | null;
  /** Every link to the new key, oldest first. */
  links: KeyLink[];
  /** What was done to it lately, oldest first. */
  turns: Turn[];
  /** Tries from these pages that were refused, the first after each time it was
   *  stopped or replaced, as the server wrote them down. */
  proofs: KeyTry[];
  /** The first time these pages tried the key it has now, and it was let in. */
  answered: KeyTry | null;
  /** AI agents that come in with it and are stopped. */
  agents: StoppedAgent[];
  /** The names of those that run and come in with it. */
  running: string[];
  /** With the old or the stopped key. Null: no log. */
  tried: Tried | null;
  /** The first answered call with the new key. */
  called: Date | null;
  /** What could not be read, so that nobody is told there is none. */
  unread?: ReadonlyArray<'calls' | 'links'>;
}

/** What replacing a key came to. The new key itself is only in the link. */
export interface Replacement {
  link: NewKeyLink | null;
  mailed: number[];
  notMailed: number[];
  /** Without a link: to copy, on this page only. */
  apiKey?: string;
}

interface ReplaceAnswer {
  link: NewKeyLink;
  mailed?: number[];
  notMailed?: number[];
}

/** Everything the page about a key that has to stop reads and does. */
@Injectable({ providedIn: 'root' })
export class DfStopService {
  private http = inject(HttpClient);
  private callers = inject(DfCallersService);
  private people = inject(DfPeopleService);
  private log = inject(DfCallsService);
  private links = inject(DfKeyLinksService);
  private control = inject(DfKeyControlService);
  private keyAgents = inject(DfKeyAgentsService);
  private users = inject(DfUserDataService);
  private platform = toSignal(
    inject(DfSystemConfigDataService).environment$.pipe(
      map(({ platform }) => platform)
    )
  );

  /** One press makes the new key and its link. */
  readonly inOne = computed(() => !!this.platform()?.rules?.replaceKey);
  readonly mails = computed(() => this.platform()?.rules?.mail === 'ready');

  /** Everything that is known of a key now. Null: no such key. */
  look(id: number, fresh = false): Observable<KeyNow | null> {
    return this.callers.all(fresh).pipe(
      take(1),
      switchMap(callers => {
        const key = callers.find(({ keyId }) => keyId === id);
        return key ? this.about(key) : of(null);
      })
    );
  }

  private about(key: Caller): Observable<KeyNow> {
    const id = key.keyId;
    const made = key.createdAt;
    return forkJoin({
      changes: this.log
        .changes({
          type: 'key',
          recordId: id,
          limit: 50,
          ...(made && { since: made }),
        })
        .pipe(catchError(() => of(undefined))),
      people: this.people.all().pipe(
        take(1),
        catchError(() => of([]))
      ),
      links: this.links.known()
        ? this.links.list(id).pipe(catchError(() => of(null)))
        : of([]),
    }).pipe(
      switchMap(({ changes, people, links }) => {
        const rows = changes?.rows ?? [];
        const replaced = replacedIn(rows);
        const stop = key.active ? stopBefore(rows, replaced) : stopIn(rows);
        const owner = people.find(({ apps }) => apps.includes(id)) ?? null;
        // A number may have belonged to another key.
        const own = (links ?? [])
          .filter(({ madeAt }) => {
            const at = parseDfDate(madeAt);
            return !made || !at || at >= made;
          })
          .sort((a, b) => a.id - b.id);
        const known = {
          key,
          owner,
          deputy: people.find(one => one.id === owner?.deputy?.id) ?? null,
          stop,
          replaced,
          link: own[own.length - 1] ?? null,
          links: own,
          turns: turnsOf(rows),
        };
        const since = (key.active ? replaced : stop)?.at;
        // A copy of a stopped key was never stopped itself.
        const over = [
          ...known.turns.map(({ at }) => at),
          stop?.at ?? (key.active ? null : made),
          replaced?.at,
        ].filter((at): at is Date => !!at);
        return forkJoin({
          calls: since
            ? this.after(key, since)
            : of({
                tried: null,
                called: null,
                unread: changes ? [] : this.notRead(changes),
              }),
          tries: over.length
            ? this.tries(id, over, key.active ? (replaced?.at ?? null) : null)
            : of({ proofs: [], answered: null }),
          agents: this.keyAgents.stopped(id),
          running: this.keyAgents.running(id),
        }).pipe(
          map(({ calls, tries, ...rest }) => ({
            ...known,
            ...rest,
            ...calls,
            ...tries,
            unread: [
              ...(calls.unread ?? []),
              ...(links ? [] : ['links' as const]),
            ],
          }))
        );
      })
    );
  }

  /** Null instead of a log is a server that keeps none, but only for whoever
   *  may see all of it; undefined is one that did not answer. */
  private notRead(log: null | undefined): Array<'calls'> {
    return log === null && whoIs(this.users.userData) === 'admin'
      ? []
      : ['calls'];
  }

  /** Who called since it was stopped or replaced; tests are left out. */
  private after(
    key: Caller,
    since: Date
  ): Observable<Pick<KeyNow, 'tried' | 'called' | 'unread'>> {
    const nothing = (page?: null) => ({
      tried: null,
      called: null,
      unread: this.notRead(page),
    });
    return this.log
      .calls({ appId: key.keyId, since, console: false, limit: READ })
      .pipe(
        map(page => {
          if (!page) return nothing(page);
          const ended = ({ reason }: Call) =>
            reason === 'old_key' || reason === 'key_off';
          return {
            tried: triedIn(page.rows.filter(ended), page.before !== null),
            called:
              page.rows
                .filter(call => !ended(call) && call.outcome === 'ok')
                .map(({ at }) => at)
                .sort((a, b) => +a - +b)[0] ?? null,
          };
        }),
        catchError(() => of(nothing()))
      );
  }

  private tries(
    appId: number,
    over: Date[],
    replaced: Date | null
  ): Observable<Pick<KeyNow, 'proofs' | 'answered'>> {
    const times = over.sort((a, b) => +a - +b);
    return this.log
      .calls({ appId, since: times[0], console: true, limit: READ })
      .pipe(
        map(page => ({
          proofs: proofsIn(page?.rows ?? [], times),
          answered: replaced && answeredIn(page?.rows ?? [], replaced),
        })),
        catchError(() => of({ proofs: [], answered: null }))
      );
  }

  /** Whether anybody needed it: for the report. */
  before(appId: number, stopped: Date): Observable<Before> {
    return forkJoin({
      day: this.log
        .summary({
          appId,
          since: new Date(+stopped - DAY_MS),
          until: stopped,
        })
        .pipe(
          map(log => {
            const known = log && recordedSince(log);
            return log && known && +known <= +stopped - DAY_MS
              ? { calls: countOf(log.rows).calls, atLeast: log.truncated }
              : null;
          }),
          catchError(() => of(null))
        ),
      last: this.log
        .calls({ appId, until: stopped, console: false, limit: 1 })
        .pipe(
          map(page => page?.rows[0]?.at ?? null),
          catchError(() => of(null))
        ),
    });
  }

  /** Where it was called from in seven days. Null: not known here. */
  from(key: Caller): Observable<From | null> {
    const week = daysAgo(WEEK);
    const since =
      key.createdAt && key.createdAt > week ? key.createdAt : undefined;
    const filter = { appId: key.keyId, since: since ?? week };
    return forkJoin({
      rows: this.log.addresses(filter),
      // Not every call has an address, so all of them are counted as well.
      all: this.log.summary(filter).pipe(catchError(() => of(null))),
    }).pipe(
      switchMap(({ rows, all }) => {
        if (!rows) return of(null);
        // Tests from these pages are counted beside the calls, not in them.
        const used = rows.filter(({ calls }) => calls > 0);
        const placed = used.reduce((n, row) => n + row.calls, 0);
        const found: From = {
          // One that came between the two answers is in the second only.
          calls:
            all && !all.truncated
              ? Math.max(countOf(all.rows).calls, placed)
              : null,
          placed,
          addresses: used.map(({ address }) => address),
          shared: false,
        };
        return used.length === 1
          ? this.isShared(key.keyId, found.addresses[0], week).pipe(
              map(shared => ({ ...found, shared }))
            )
          : of(found);
      }),
      catchError(() => of(null))
    );
  }

  private isShared(id: number, clientIp: string, since: Date) {
    return this.log.summary({ clientIp, since }).pipe(
      map(
        log =>
          !!log?.rows.some(
            row =>
              row.appId && row.appId !== id && !row.keyDeleted && !row.builtIn
          )
      ),
      catchError(() => of(false))
    );
  }

  stop(id: number): Observable<unknown> {
    return this.set(id, false);
  }

  /** Starts it, and the agents that were stopped with it. */
  start(id: number, agents: StoppedAgent[] = []): Observable<unknown> {
    return this.set(id, true).pipe(
      switchMap(() =>
        this.startAgents(agents.filter(({ together }) => together))
      )
    );
  }

  /** Emits those that are still stopped. */
  startAgents(agents: StoppedAgent[]): Observable<StoppedAgent[]> {
    return this.keyAgents.start(agents);
  }

  private set(id: number, isActive: boolean): Observable<unknown> {
    return this.http.patch(
      `${URLS.APP}/${id}`,
      { isActive },
      { context: silent() }
    );
  }

  /** What a call with this key gets now, really asked. Null: no answer. It
   *  reaches no database. */
  tryKey(
    key: { id: number; apiKey: string },
    path: string | null = null
  ): Promise<number | null> {
    return this.control.call(key, path);
  }

  /** The key before the one it has now. */
  tryOld(apiKey: string, path: string | null): Promise<number | null> {
    return path ? this.control.tryOld(apiKey, path) : this.tryUnknown(apiKey);
  }

  /** The same for a key that is in no list. Where nobody needs a key it would
   *  get an answer like anybody else, so it is tried where one is needed. The
   *  server answers 400 to a key it does not know. */
  tryUnknown(apiKey: string): Promise<number | null> {
    return this.control.tryOld(apiKey, 'user');
  }

  /** Asks as every page does before a key is replaced. */
  askReplace(key: { id: number; name: string }): Observable<unknown> {
    return this.control.askReplace({
      ...key,
      active: false,
      overlap: false,
    });
  }

  /** A new key and a link to it. The key before this one is over for good. */
  replace(id: number, mailTo: number[]): Observable<Replacement> {
    if (this.inOne()) {
      return this.http
        .post<ReplaceAnswer>(
          `${URLS.SYSTEM}/key_replace`,
          { appId: id, validFor: LINK_TIME, mailTo },
          { context: silent() }
        )
        .pipe(
          map(({ link, mailed, notMailed }) => ({
            link,
            mailed: mailed ?? [],
            notMailed: notMailed ?? [],
          }))
        );
    }
    const apiKey = generateApiKey();
    return this.http
      .patch(
        `${URLS.APP}/${id}`,
        { apiKey, isActive: true },
        { context: silent() }
      )
      .pipe(
        switchMap(() => {
          const alone = { link: null, mailed: [], notMailed: [], apiKey };
          return this.links.on()
            ? this.links.make(id, LINK_TIME).pipe(
                map(link => ({ ...alone, link })),
                // The key is there; without a link it is copied.
                catchError(() => of(alone))
              )
            : of(alone);
        })
      );
  }

  /** The same link to one more person. */
  mail(link: NewKeyLink, contact: number): Observable<unknown> {
    return this.http
      .post<{
        notMailed?: number[];
      }>(
        `${URLS.KEY_LINK}/${link.id}/mail`,
        { token: link.token, mailTo: [contact] },
        { context: silent() }
      )
      .pipe(
        switchMap(answer =>
          answer.notMailed?.length
            ? throwError(() => new HttpErrorResponse({ status: 502 }))
            : of(answer)
        )
      );
  }

  anotherLink(id: number): Observable<NewKeyLink> {
    return this.links.make(id, LINK_TIME);
  }

  addressOf(link: NewKeyLink): string {
    return this.links.addressOf(link.token);
  }

  canLink(): boolean {
    return this.links.on();
  }
}

/** What to call with a key that should be refused: the list of tables of a
 *  database it reads, so that the server writes the refusal down. Were it let
 *  in, no row would come back. Null where it reads none. */
export function pathToTry(
  rows: AccessRow[],
  apis: readonly Api[]
): string | null {
  const api = apis.find(
    ({ name, kind, on, charged }) =>
      kind === 'tables' &&
      on &&
      !charged &&
      canCall(rows, name, 'GET', '_schema')
  );
  return api ? `${api.name}/_schema` : null;
}

/** The first refusal after each of these times, out of the calls from here,
 *  oldest first. */
export function proofsIn(calls: Call[], times: Date[]): KeyTry[] {
  const refused = calls
    .filter(({ reason }) => reason === 'key_off' || reason === 'old_key')
    .sort((a, b) => +a.at - +b.at);
  return times.flatMap((at, i) => {
    const call = refused.find(one => one.at >= at && !(one.at >= times[i + 1]));
    return call ? [{ at: call.at, status: call.status }] : [];
  });
}

/** The first try from here that the key of now got an answer to. */
export function answeredIn(calls: Call[], replaced: Date): KeyTry | null {
  const [first] = calls
    .filter(
      ({ at, outcome, reason }) =>
        at >= replaced && outcome === 'ok' && reason !== 'old_key'
    )
    .sort((a, b) => +a.at - +b.at);
  return first ? { at: first.at, status: first.status } : null;
}

/** What was done to a key lately, oldest first, out of its changes. */
export function turnsOf(rows: LoggedChange[], now = Date.now()): Turn[] {
  return rows
    .filter(({ action, at }) => action === 'changed' && now - +at < HISTORY_MS)
    .flatMap(({ at, changes }): Turn[] => {
      if (changes.some(({ field }) => field === 'api_key')) {
        return [{ what: 'newKey', at }];
      }
      const active = changes.find(({ field }) => field === 'is_active');
      return active
        ? [{ what: isOn(active.new) ? 'started' : 'stopped', at }]
        : [];
    })
    .sort((a, b) => +a.at - +b.at);
}

/** The stop that led to a new key: a day before it at most. */
export function stopBefore(
  rows: LoggedChange[],
  replaced: LoggedChange | null
): LoggedChange | null {
  if (!replaced) return null;
  const found = stopIn(
    rows.filter(
      ({ at, changes }) =>
        at < replaced.at && changes.some(({ field }) => field === 'is_active')
    )
  );
  return found && +replaced.at - +found.at < DAY_MS ? found : null;
}

export function triedIn(calls: Call[], more = false): Tried {
  return {
    calls: calls.length,
    atLeast: more || calls.some(({ sampled }) => sampled),
    lastAt: calls.reduce<Date | null>(
      (last, { at }) => (!last || at > last ? at : last),
      null
    ),
    from: [
      ...new Set(calls.flatMap(({ clientIp }) => (clientIp ? [clientIp] : []))),
    ],
  };
}
