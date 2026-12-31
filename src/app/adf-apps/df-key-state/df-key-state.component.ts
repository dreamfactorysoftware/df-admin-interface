import { NgIf, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  TemplateRef,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import {
  EMPTY,
  Observable,
  Subject,
  Subscription,
  catchError,
  filter,
  finalize,
  firstValueFrom,
  of,
  switchMap,
  take,
  tap,
} from 'rxjs';

import { Caller } from 'src/app/shared/access/access.types';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { Call, LoggedChange } from 'src/app/shared/calls/calls.types';
import { isMade, isTest } from 'src/app/shared/calls/call-words';
import { DfCallsService } from 'src/app/shared/calls/df-calls.service';
import { ROLE_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { ownCalls } from 'src/app/shared/live/own-calls';
import { AppType } from 'src/app/shared/types/apps';
import { ROUTES } from 'src/app/shared/types/routes';
import { isBuiltIn } from 'src/app/shared/utilities/built-in-key';
import {
  formatRelativeTime,
  parseDfDate,
} from 'src/app/shared/utilities/access-usage';
import {
  ConfirmDialogOptions,
  DfConfirmDialogComponent,
} from 'src/app/shared/components/df-confirm-dialog/df-confirm-dialog.component';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { dialogOpener } from 'src/app/shared/utilities/dialog-opener';
import { countText } from 'src/app/shared/calls/call-counts';
import { environment } from '../../../../environments/environment';
import type { KeyLink } from 'src/app/shared/key-link/df-key-links.service';
import { inText, shortTime } from 'src/app/shared/calls/when';
import {
  DfKeyCallsService,
  KeyCalls,
  deniedIn,
  onlyTested,
  weekOf,
} from '../df-manage-apps/key-calls.service';
import { DfKeyControlService } from '../key-control/df-key-control.service';
import {
  KeyFacts,
  KeyTry,
  clock,
  dayAndTime,
  exactTime,
  OldKey,
  isOwnRefusal,
  isSameReplacement,
  keyState,
  whoStopped,
} from '../key-control/key-state';
import { StartKeyChoice } from '../key-control/df-start-key-dialog.component';
import { DfRehearsalSinceComponent } from 'src/app/shared/rehearsal/df-rehearsal-since.component';
import type { Watched } from 'src/app/shared/rehearsal/rehearsal.types';
import { DfKeyWatchComponent } from '../df-key-watch/df-key-watch.component';
import { DfKeyUseComponent } from '../df-key-use/df-key-use.component';
import { DfKeyRefusalComponent } from './df-key-refusal.component';
import { stopDoor } from 'src/app/shared/shell/doors';
import { DfPaidReadsService } from 'src/app/shared/live/paid-reads.service';
import { isRefused, tryChange } from 'src/app/shared/live/tries';
import { DfStatusMeaningComponent } from 'src/app/shared/access/df-status-meaning.component';

/** A call this page made with the key, to show what it gets. */
interface Check {
  status: number | null;
  time: string;
  /** A table it only reads, which it was asked to change. 0: no answer. */
  change?: { table: string; status: number };
  /** Where it may write; that is not tried. */
  may?: string;
}

/** What a test says about changing something. */
export interface Changes {
  /** A table that it reads and may not change in any way. */
  refused: { api: string; table: string } | null;
  /** A table that it may write to. */
  may: string | null;
}

/** After the key was replaced: what the old one gets, and whether the new one
 *  was handed over. */
interface Replaced {
  /** Read from the log later on, when nobody tries the old one any more. */
  by: LoggedChange | null;
  /** Null while it is tried. */
  old: Check | null;
  /** Without a call to try, nothing is said about the answer. */
  tried: boolean;
  /** The first test of the new one, out of the log. */
  fresh?: Check | null;
  copied: boolean;
  /** The new one was called from here. */
  tested?: boolean;
  /** The new key is in use, and only the proof is left to show. */
  called?: boolean;
}

/** The calls of the key in the words of the page. */
export interface KeyFigures {
  calls: string;
  rows: string;
  /** Empty where there are none. */
  refused: string;
  limited: string;
  tests: string;
  since: string;
  /** Empty where there was none since `known`. */
  last: string;
  known: string;
  onlyTested: boolean;
}

function figures(
  log: KeyCalls,
  id: number,
  lastUsedAt: Date | null
): KeyFigures {
  const count = log.counts.get(id);
  const text = (n = 0, atLeast = log.atLeast) =>
    n ? countText(n, atLeast) : '';
  return {
    calls: text(count?.calls) || '0',
    rows: text(count?.rows) || '0',
    refused: text(count?.refused),
    limited: text(count?.limited),
    tests: text(count?.tests, log.tests === 'atLeast'),
    since: log.since,
    last: shortTime(log.last.get(id) ?? null),
    known: log.known,
    onlyTested: onlyTested(log, id, lastUsedAt),
  };
}

/** A test in the log, in words. What it was refused may be what it was sent
 *  for, so only an answer has a light. */
function testedLine(call: Call | null, time: (at: Date) => string) {
  if (!call) return null;
  const { at, outcome, status, verb } = call;
  return {
    key: `last.${outcome}`,
    light: outcome === 'ok' ? 'ok' : 'idle',
    params: {
      time: time(at),
      status,
      what: `${verb} ${call.table ?? call.resource ?? call.service}`,
    },
  };
}

/** Some of them can be what an administrator changed. */
const LOOKED_AT = 20;
const NOTED_MS = 500;
/** An old key that has ended is worth a line for a week. */
const SHOWN_MS = 7 * 86_400_000;

/**
 * How a key is doing, in words, with the one button that stops or starts it.
 * Stopping and starting are proved by a real call with the key.
 */
@Component({
  selector: 'df-key-state',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgIf,
    NgTemplateOutlet,
    MatButtonModule,
    MatDialogModule,
    RouterLink,
    TranslocoPipe,
    DfKeyRefusalComponent,
    DfKeyUseComponent,
    DfKeyWatchComponent,
    DfRehearsalSinceComponent,
    DfStatusMeaningComponent,
  ],
  templateUrl: './df-key-state.component.html',
  styleUrls: ['./df-key-state.component.scss'],
})
export class DfKeyStateComponent implements OnChanges {
  @Input({ required: true }) app!: AppType;
  /** A GET its role allows, below /api/v2. */
  @Input() sample: string | null = null;
  /** The page lists the calls of the key, and what was refused is settled
   *  there. Null while that is not known. */
  @Input() set callsListed(listed: boolean | null) {
    this.listed.set(listed);
    this.readLog();
  }
  /** The page shows `steps` below the key itself, so what comes in late moves
   *  nothing that somebody is about to press. */
  @Input() stepsBelow = false;
  @ViewChild('steps', { static: true }) steps!: TemplateRef<unknown>;
  /** The newest link to the key. */
  @Input() set link(link: KeyLink | null) {
    this.newestLink.set(link);
  }
  private newestLink = signal<KeyLink | null>(null);
  /** The key or its role was changed on the server. */
  @Output() changed = new EventEmitter<void>();
  /** There is a call that the list of calls may not have yet. */
  @Output() called = new EventEmitter<void>();
  /** Leads to the key and the text for whoever has to use it, and says whether
   *  calls with it are answered. */
  @Output() handOver = new EventEmitter<boolean>();
  @Output() replace = new EventEmitter<void>();

  /** What a try of a new key says in its own words. */
  readonly said = new Set(['answered', 'refused']);
  /** These words say it all. */
  readonly plain = new Set(['working', 'waiting']);
  readonly rolesRoute = ['/', ROUTES.API_CONNECTIONS, ROUTES.ROLE_BASED_ACCESS];
  readonly caller = signal<Caller | null>(null);
  /** The keys could not be read. */
  private unread = signal(false);
  /** The rate limits on its role: null while they are read, undefined when they
   *  could not be. */
  readonly limits = computed(() => {
    const caller = this.caller();
    return caller ? caller.limits : this.unread() ? undefined : null;
  });
  /** What is known about its calls has been read. */
  private settled = signal(false);
  /** The key before this one, as long as the server lets it in, or shortly
   *  after. Null where none is, and then nothing more was asked. */
  readonly oldKey = signal<OldKey | null>(null);
  readonly listed = signal<boolean | null>(null);
  /** What the log says of the key. Null where there is none, and only then
   *  the older count is shown. */
  readonly log = signal<KeyFigures | null>(null);
  private keyLog = signal<KeyCalls | null | undefined>(undefined);
  /** When a call was last refused, tests left out where the log knows them.
   *  Nothing is said before it was read. */
  readonly denied = computed(() => {
    const [log, caller] = [this.keyLog(), this.caller()];
    return !caller || (log === undefined && this.listed() !== false)
      ? null
      : deniedIn(log, caller.keyId, caller.lastDeniedAt);
  });
  private week = signal<KeyFacts['week']>(undefined);
  /** One of them needs somebody. */
  private look = signal(false);
  readonly callers = signal<Caller[]>([]);
  readonly busy = signal(false);
  readonly check = signal<Check | 'sending' | null>(null);
  /** The last call was asked for with the test button, which stands elsewhere
   *  on the page. */
  readonly tested = signal(false);
  /** The last test that the server wrote down, from whatever page. */
  private lastTest = signal<Call | null>(null);
  readonly testLine = computed(() =>
    this.tested()
      ? this.checkLine()
      : this.check() || this.proof()
        ? null
        : testedLine(this.lastTest(), date => this.timeOf(date))
  );
  readonly replaced = signal<Replaced | null>(null);
  /** The change that gave the key another secret, also long after. */
  private lastChange = signal<LoggedChange | null>(null);
  /** What was handed out before is of no use since. */
  readonly replacedAt = computed(() => this.lastChange()?.at ?? null);
  /** The change that stopped the key, where the server keeps such a log. */
  private stop = signal<LoggedChange | null>(null);
  private stopRead = signal(false);
  /** Calls in the last 24 hours; undefined where they are not counted. */
  private day = signal<string | undefined>(undefined);
  private shown = signal<AppType | null>(null);

  private service = inject(DfCallersService);
  private control = inject(DfKeyControlService);
  private roles = inject(ROLE_SERVICE_TOKEN);
  private transloco = inject(TranslocoService);
  private destroyRef = inject(DestroyRef);
  private paid = inject(DfPaidReadsService);
  private dialog = inject(MatDialog);
  private user = inject(DfUserDataService);
  private snackbar = inject(DfSnackbarService);
  private keyCalls = inject(DfKeyCallsService);
  private calls = inject(DfCallsService);
  private testing = new Subscription();
  private read = new Subject<boolean>();
  private stopped = new Subject<AppType>();
  private asked = new Subject<AppType>();
  /** Raised with every read, for what is counted beside it. */
  readonly logVersion = signal(0);
  private counting = new Subscription();
  private replacing = new Subscription();
  /** Whether it was replaced has been looked up. */
  private replacedRead = signal(false);
  /** The last change of the key that the log is known to have. */
  private lastReplaced: number | null = null;

  readonly state = computed(() => {
    const app = this.shown();
    const caller = this.caller();
    if (!app) return null;
    const log = this.log();
    const state = keyState(
      {
        active: app.isActive,
        roleId: app.roleId ?? null,
        roleActive: app.roleByRoleId?.isActive !== false,
        builtIn: isBuiltIn(app),
        usageKnown: !!caller?.usageKnown || (!!log && !log.last),
        lastUsedAt: caller?.lastUsedAt ?? null,
        lastDeniedAt: this.denied(),
        changedAt: parseDfDate(app.lastModifiedDate),
        roleChangedAt: parseDfDate(app.roleByRoleId?.lastModifiedDate),
        ownRefusalAt: ownCalls(app.id, this.denied()).refusedAt,
        look: this.listed() ? this.look() : null,
        tested: !!log?.onlyTested,
        week: this.weekSoFar(),
      },
      Date.now()
    );
    // Nothing is called working before anybody has looked.
    const looked = this.settled() && (!this.listed() || this.replacedRead());
    return looked || state.word !== 'working' ? state : null;
  });

  /** From the moment it is replaced, what the old key did is not about it. */
  private weekSoFar(): KeyFacts['week'] {
    const week = this.week();
    if (!this.way()) return week;
    return {
      ok: 0,
      refused: 0,
      atLeast: false,
      ...week,
      fresh: this.replaced()?.tested ? 'tested' : 'waiting',
    };
  }

  readonly stoppedBy = computed(() => {
    const change = this.stop();
    if (!change || this.shown()?.isActive !== false) return null;
    const locale = this.transloco.getActiveLang() || 'en';
    return {
      ...whoStopped(change, this.user.userData?.id),
      when: dayAndTime(change.at, new Date(), locale),
      note: change.note ?? '',
    };
  });

  /** What the old key gets, in the same words for every way it can go. */
  readonly oldLine = computed(() => {
    const replaced = this.replaced();
    if (!replaced || this.oldKey()?.works) return null;
    const { old, tried } = replaced;
    if (replaced.by && !old && !tried) return null;
    if (!tried) return { key: 'untried', light: 'idle' };
    if (!old) return { key: 'sending', light: 'warn' };
    const { status } = old;
    if (status === null) return { key: 'noAnswer', light: 'warn' };
    // A key the server does not know is not a call with a key at all: 400.
    return [400, 401, 403].includes(status)
      ? { key: 'refused', light: 'ok' }
      : { key: 'answered', light: 'open' };
  });

  /** The same in one line, for whoever comes back to it. */
  readonly replacedBy = computed(() => {
    const replaced = this.replaced();
    if (!replaced) return null;
    const { by } = replaced;
    const locale = this.transloco.getActiveLang() || 'en';
    return {
      // Without an entry it was replaced on this page.
      ...(by
        ? whoStopped(by, this.user.userData?.id)
        : { key: 'you', params: {} }),
      when: dayAndTime(by?.at ?? new Date(), new Date(), locale),
    };
  });

  /** On the way to a new key. Null once an app calls with it. */
  readonly way = computed(() => {
    const replaced = this.replaced();
    return replaced?.called ? null : replaced;
  });

  /** When the link to the new key was opened. */
  readonly openedAt = computed(() => {
    const link = this.newestLink();
    const at = link?.state === 'opened' ? parseDfDate(link.openedAt) : null;
    const made = parseDfDate(link?.madeAt);
    const since = this.replaced()?.by?.at;
    // One from before led to the old key.
    return at && made && since && +made >= +since ? inText(at) : '';
  });
  /** How far the new key got on its way. A link that is open leads to it: with
   *  another key it is none any more. */
  readonly handed = computed(() => {
    if (this.openedAt()) return 'linkOpened';
    if (this.newestLink()?.state === 'open') return 'linkOpen';
    return this.way()?.copied ? 'copied' : null;
  });

  private stoppedHere = signal(false);
  /** Since it was stopped here: whether something still calls. */
  readonly watched = signal<Watched | null>(null);
  /** It was replaced while it was stopped, so starting the new one is the next
   *  step. One that was stopped after that is stopped like any other. */
  readonly startsNext = computed(() => {
    const way = this.way();
    if (!way || this.shown()?.isActive !== false || this.stoppedHere()) {
      return false;
    }
    const stop = this.stop();
    return !(stop && way.by && stop.at > way.by.at);
  });

  /** A copy that nobody has started or called yet: starting it is the next
   *  step, and nothing of it can have been used. */
  readonly startsNew = computed(() => {
    const app = this.shown();
    if (!app || app.isActive || isBuiltIn(app) || this.stoppedHere()) {
      return false;
    }
    if (!this.settled() || this.way() || this.oldKey() || this.lastChange()) {
      return false;
    }
    const [caller, log] = [this.caller(), this.log()];
    const called = log ? !!log.last || log.calls !== '0' : !caller?.neverUsed;
    return (
      this.stopRead() &&
      !this.stop() &&
      !called &&
      !caller?.lastUsedAt &&
      !this.denied()
    );
  });

  /** Stopped, and neither a new key nor a copy waits to be started. */
  goesOn(): boolean {
    return (
      !this.app.isActive &&
      !this.startsNext() &&
      !this.startsNew() &&
      this.replaceable
    );
  }

  /** What it was used for just before, for whoever has just stopped it. */
  readonly stoppedUse = computed(() => {
    const log = this.log();
    if (this.shown()?.isActive !== false || !log || this.startsNew()) return '';
    const day = this.day();
    const last = this.keyLog()?.last.get(this.shown()?.id ?? 0);
    const t = (key: string, params: Record<string, unknown>) =>
      this.transloco.translate<string>(key, params);
    return [
      ...(day === undefined || !last
        ? []
        : [t('apps.stop.day', { count: day })]),
      last
        ? t('apps.key.lastCall', { when: inText(last) })
        : t('apps.key.noCall', { since: log.known }),
    ].join(' ');
  });

  /** That it is refused, out of the log, for whoever comes back. */
  private proof = computed(() => {
    const [stop, test] = [this.stop(), this.lastTest()];
    return this.shown()?.isActive === false &&
      stop &&
      test &&
      test.at >= stop.at
      ? this.checkOf(test)
      : null;
  });
  readonly checkLine = computed(() =>
    this.lineOf(this.check() ?? this.proof())
  );
  /** The last test of the new key, or the one it had when it was new. */
  readonly newLine = computed(() => {
    const replaced = this.replaced();
    // The proof is from the time when it was on.
    const active = this.shown()?.isActive !== false;
    const proof = this.lineOf((active && replaced?.fresh) || null);
    return replaced?.called ? proof : (this.checkLine() ?? proof);
  });

  private lineOf(check: Check | 'sending' | null) {
    if (!check) return null;
    if (check === 'sending')
      return { key: 'sending', light: 'warn', params: {} };
    const { status, time } = check;
    const params = { status, time };
    if (status === null) return { key: 'noAnswer', light: 'warn', params };
    const stopped = this.shown()?.isActive === false;
    if (status === 401 || status === 403) {
      const expected = stopped || this.state()?.word === 'roleOff';
      return {
        key: 'refused',
        light: expected ? 'idle' : 'open',
        params,
        why: { status, sent: stopped ? ('off' as const) : ('key' as const) },
      };
    }
    if (stopped) return { key: 'stillWorks', light: 'open', params };
    if (check.change?.status && status < 400) {
      const { table, status: got } = check.change;
      const said = { ...params, table, write: got };
      return isRefused(got)
        ? {
            key: 'writeRefused',
            light: 'ok',
            params: said,
            why: { status: got, sent: 'key' as const },
          }
        : { key: 'writeOpen', light: 'open', params: said };
    }
    if (check.may && status < 400) {
      return {
        key: 'mayWrite',
        light: 'ok',
        params: { ...params, table: check.may },
      };
    }
    return status < 400
      ? { key: 'answered', light: 'ok', params }
      : { key: 'arrived', light: 'warn', params };
  }

  /** Answered calls these pages made with the key; Activity counts them. */
  readonly ownCount = computed(() => {
    this.caller();
    this.check();
    return ownCalls(this.app.id).counted;
  });

  /** The refusals this page caused are no news. */
  readonly refusedAt = computed(() => {
    const at = this.caller()?.lastDeniedAt ?? null;
    this.check();
    const own = ownCalls(this.app.id, at).refusedAt;
    return at && own && isOwnRefusal(at, own) ? null : at;
  });

  constructor() {
    this.read
      .pipe(
        switchMap(fresh =>
          this.service.all(fresh).pipe(
            tap(callers => {
              this.unread.set(false);
              this.callers.set(callers);
              if (!callers.some(({ keyId }) => keyId === this.app.id)) {
                this.settled.set(true);
              }
            }),
            switchMap(() => this.service.watch(this.app.id)),
            catchError(() => {
              this.settled.set(true);
              this.unread.set(true);
              return EMPTY;
            })
          )
        ),
        takeUntilDestroyed()
      )
      .subscribe(caller => {
        const seen = this.caller()?.keyId === caller.keyId;
        this.caller.set(caller);
        this.settled.set(true);
        if (seen) this.called.emit();
        this.readLog();
      });
    this.stopped
      .pipe(
        switchMap(({ id, isActive, createdDate }) =>
          isActive
            ? of(null)
            : this.control.stopOf(id, parseDfDate(createdDate))
        ),
        takeUntilDestroyed()
      )
      .subscribe(change => {
        this.stop.set(change);
        this.stopRead.set(true);
      });
    this.asked
      .pipe(
        switchMap(({ id, oldKeyUntil }) =>
          oldKeyUntil ? this.control.oldKeys(id) : of([])
        ),
        takeUntilDestroyed()
      )
      .subscribe(keys => this.showOld(keys));
  }

  private showOld(keys: OldKey[]): void {
    const [last] = keys;
    const recent =
      last &&
      (!last.ended ||
        (last.endsAt && Date.now() - last.endsAt.getTime() < SHOWN_MS));
    this.oldKey.set(recent ? last : null);
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (!changes['app']) return;
    const before: AppType | undefined = changes['app'].previousValue;
    // What another key got says nothing about this one.
    if (before && before.apiKey !== this.app.apiKey) this.check.set(null);
    if (before && before.id !== this.app.id) {
      this.replaced.set(null);
      this.lastChange.set(null);
      this.oldKey.set(null);
      this.stoppedHere.set(false);
      this.settled.set(false);
      this.keyLog.set(undefined);
      this.stopRead.set(false);
      this.day.set(undefined);
      this.lastReplaced = null;
      this.replacedRead.set(false);
      this.lastTest.set(null);
    }
    // Stopped or started elsewhere: the last call was one of before.
    if (this.shown()?.isActive !== this.app.isActive) this.check.set(null);
    if (this.app.isActive) {
      this.stoppedHere.set(false);
      this.watched.set(null);
    }
    this.shown.set(this.app);
    this.stopped.next(this.app);
    this.asked.next(this.app);
    this.read.next(!changes['app'].firstChange);
  }

  /** What the list of keys says about this one, from the same place. */
  readLog(): void {
    if (!this.listed() || !this.app) return;
    const { id } = this.app;
    this.counting.unsubscribe();
    this.counting = this.keyCalls
      .read(new Date(), id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(log => {
        this.log.set(
          log && figures(log, id, this.caller()?.lastUsedAt ?? null)
        );
        this.keyLog.set(log);
        this.look.set(!!log?.look.has(id));
        this.week.set(weekOf(log, id));
        this.logVersion.update(n => n + 1);
      });
    if (!this.app.isActive) {
      this.counting.add(
        this.control
          .lastDay(id)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe(day => this.day.set(day))
      );
    }
    this.readReplaced(id);
    this.readTest(id);
  }

  private readTest(id: number): void {
    this.testing.unsubscribe();
    this.testing = this.calls
      .calls({
        appId: id,
        console: true,
        lookup: false,
        limit: LOOKED_AT,
        // An earlier key can have had this number.
        since: parseDfDate(this.app.createdDate) ?? undefined,
      })
      .pipe(
        catchError(() => of(null)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(page =>
        this.lastTest.set(
          page?.rows.find(
            call =>
              isTest(call) &&
              !isMade(call) &&
              // It works again: that it was refused while it was off is past.
              !(this.app.isActive && call.reason === 'key_off')
          ) ?? null
        )
      );
  }

  /** "21:43", or with its day when that was not today. */
  private timeOf(at: Date): string {
    if (at.toDateString() === new Date().toDateString()) return clock(at);
    const { key, params } = dayAndTime(
      at,
      new Date(),
      this.transloco.getActiveLang() || 'en'
    );
    return this.transloco.translate(key, params);
  }

  /** The new key has to reach every app, so this stays until one calls. */
  private readReplaced(id: number): void {
    this.replacing.unsubscribe();
    this.replacing = this.control
      .replacedOf(id, parseDfDate(this.app.createdDate))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(found => {
        this.replacedRead.set(true);
        this.lastChange.set(found?.change ?? null);
        // What is shown may be newer than what the log had.
        if (!found || found.change.id === this.lastReplaced) return;
        const { change, called, tries } = found;
        const old = this.checkOf(tries.old);
        const fresh = this.checkOf(tries.fresh);
        const recent = Date.now() - change.at.getTime() < SHOWN_MS;
        if (called && !(recent && (old || fresh))) this.replaced.set(null);
        else {
          this.replaced.update(shown => ({
            by: change,
            old: old ?? shown?.old ?? null,
            tried: !!old || !!shown?.tried,
            fresh,
            tested: !!fresh || !!shown?.tested,
            copied: !!shown?.copied,
            called,
          }));
        }
      });
  }

  private checkOf(tried: KeyTry | null): Check | null {
    if (!tried) return null;
    const { status, at } = tried;
    const today = at.toDateString() === new Date().toDateString();
    const { key, params } = dayAndTime(
      at,
      new Date(),
      this.transloco.getActiveLang() || 'en'
    );
    return {
      status,
      time: today ? clock(at, true) : this.transloco.translate(key, params),
    };
  }

  /** The head of the summary, with names and dates that hold elsewhere. */
  readonly about = computed((): string[] => {
    const app = this.shown();
    if (!app) return [];
    const t = (key: string, params = {}) =>
      this.transloco.translate<string>(key, params);
    const said = (what: string, change: LoggedChange | null) => {
      if (!change) return [];
      const { key, params } = whoStopped(change);
      return [
        t(`apps.${what}.${key}`, { ...params, when: exactTime(change.at) }),
      ];
    };
    const stop = app.isActive ? null : this.stop();
    const word = this.state()?.word;
    const test = testedLine(this.lastTest(), exactTime);
    return [
      t('apps.summary.key', { name: app.name, when: exactTime(new Date()) }),
      ...(stop
        ? said('stoppedBy', stop)
        : word
          ? [t(`apps.state.${word}.word`, { n: this.state()?.refused })]
          : []),
      ...(stop?.note ? [`"${stop.note}"`] : []),
      ...said('replacedBy', this.lastChange()),
      ...(test ? [t(`apps.check.${test.key}`, test.params)] : []),
    ];
  });

  ago(date: Date): string {
    return formatRelativeTime(
      date,
      Date.now(),
      this.transloco.getActiveLang() || 'en'
    );
  }

  toggle(): void {
    if (this.busy()) return;
    const { app } = this;
    const stop = app.isActive;
    const next = this.startsNext() || this.startsNew();
    const asked: Observable<Watched | null | StartKeyChoice> = stop
      ? this.control.stopAndWatch(app)
      : this.control.start(app, { replaced: next });
    asked
      .pipe(
        filter(choice => {
          if (choice === 'replace') this.replace.emit();
          return choice !== 'replace';
        }),
        tap(() => this.busy.set(true)),
        take(1),
        finalize(() => this.busy.set(false)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: done => {
          this.stoppedHere.set(stop);
          this.watched.set(typeof done === 'string' ? null : done);
          this.shown.set({
            ...app,
            isActive: !stop,
            // Until the page has read the key again.
            lastModifiedDate: new Date().toISOString(),
          });
          // Every key is let in to its sample; without one nothing is proved.
          if (stop || this.sample) this.send(this.sample);
          this.changed.emit();
          // One step: whoever has to use it can do so from now on.
          if (next) this.handOver.emit(true);
        },
        // The interceptor has said what went wrong.
        error: () => undefined,
      });
  }

  /** One call with the key, as an app makes it. Before it, a table that the
   *  key only reads is asked to change, to see that this is refused. */
  async send(
    path: string | null,
    tested = false,
    changes: Changes | null = null
  ): Promise<void> {
    const { app } = this;
    // A stopped key is turned away before any database is asked.
    const [, api] = /^([^/]+)\/_table\//.exec(path ?? '') ?? [];
    if (api && app.isActive && !this.stoppedHere()) {
      const may$ = this.paid.ask([decodeURIComponent(api)]);
      if (!(await firstValueFrom(may$))) return this.check.set(null);
    }
    this.tested.set(tested);
    this.check.set('sending');
    const { refused, may } = changes ?? {};
    const change =
      refused && app.isActive
        ? await firstValueFrom(
            tryChange(
              { id: app.id, value: app.apiKey },
              refused.api,
              refused.table
            )
          )
        : undefined;
    const status = await this.control.call(app, path);
    // Replaced in the meantime: the answer was for the old key.
    if (app.apiKey !== this.app.apiKey) return;
    this.check.set({
      status,
      time: clock(new Date(), true),
      change,
      ...(may && { may }),
    });
    // The server writes a call down after it has answered.
    setTimeout(() => this.called.emit(), NOTED_MS);
  }

  /** The page shows the new key; tries the old one once, then the new one. An
   *  old key that goes on is not tried: null. */
  async showReplaced(oldKey: string | null, app: AppType): Promise<void> {
    const path = this.sample;
    const tries = !!path && app.isActive;
    this.check.set(tries ? 'sending' : null);
    // It was stopped for the old key; the new one is to be started.
    this.stoppedHere.set(false);
    this.lastReplaced = this.replaced()?.by?.id ?? this.lastReplaced;
    this.replaced.set({
      by: null,
      old: null,
      tried: !!path && !!oldKey,
      tested: tries,
      copied: false,
    });
    if (!path) return;
    if (oldKey) await this.tryOld(oldKey, path);
    if (app.isActive && this.app.id === app.id) await this.send(path);
  }

  private async tryOld(oldKey: string, path: string): Promise<void> {
    const status = await this.control.tryOld(oldKey, path);
    this.replaced.update(
      replaced =>
        replaced && {
          ...replaced,
          old: { status, time: clock(new Date(), true) },
        }
    );
  }

  /** The page with who would notice it, and the way to a new key. */
  stopPath(): string {
    return stopDoor(this.app.id).path;
  }

  /** This console calls with it. */
  get isOwn(): boolean {
    return this.app.isActive && this.app.apiKey === environment.dfAdminApiKey;
  }

  get replaceable(): boolean {
    return !isBuiltIn(this.app);
  }

  /** Its last call is in the question: whoever still uses it is cut off. */
  endOld(old: OldKey): void {
    this.dialog
      .open<DfConfirmDialogComponent, ConfirmDialogOptions, boolean>(
        DfConfirmDialogComponent,
        {
          data: {
            title: 'apps.old.endTitle',
            message: this.oldText(old, 'end'),
            confirm: 'apps.old.action',
            destructive: true,
          },
          restoreFocus: dialogOpener(),
        }
      )
      .afterClosed()
      .pipe(
        filter(Boolean),
        tap(() => this.busy.set(true)),
        switchMap(() =>
          this.control
            .endOldKey(this.app.id)
            .pipe(finalize(() => this.busy.set(false)))
        ),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: keys => {
          this.showOld(keys);
          this.changed.emit();
        },
        error: err => this.snackbar.openError(normalizeError(err)),
      });
  }

  /** What the old key gets, and who used it last. */
  private oldText(old: OldKey, state: string): string {
    const words = (key: string, params = {}) =>
      this.transloco.translate(key, params);
    const at = (date: Date) => {
      const { key, params } = dayAndTime(
        date,
        new Date(),
        this.transloco.getActiveLang() || 'en'
      );
      return words(key, params);
    };
    const call = !old.lastAt ? 'never' : old.from ? 'lastFrom' : 'last';
    return [
      words(`apps.old.${state}`, { when: old.endsAt ? at(old.endsAt) : '' }),
      words(`apps.old.${call}`, {
        when: old.lastAt ? at(old.lastAt) : '',
        from: old.from,
      }),
    ].join(' ');
  }

  /** An old key that ended before the last replacement: its dates are not
   *  about the key of today. */
  private isEarlier(old: OldKey): boolean {
    const last = this.lastChange()?.at;
    return (
      old.ended && !!old.replacedAt && !!last && !isSameReplacement(old, last)
    );
  }

  /** The two lines about both keys while the old one goes on. */
  readonly oldLines = computed(() => {
    const old = this.oldKey();
    if (!old || this.isEarlier(old)) return null;
    const state = old.ended ? 'ended' : old.works ? 'on' : 'off';
    const { newAt } = old;
    const when =
      newAt &&
      dayAndTime(newAt, new Date(), this.transloco.getActiveLang() || 'en');
    return {
      key: old,
      light: old.works ? 'warn' : 'idle',
      text: this.oldText(old, state),
      first: when
        ? this.transloco.translate('apps.old.newCalled', {
            when: this.transloco.translate(when.key, when.params),
          })
        : '',
    };
  });

  /** Until when the key before this one goes on, for whoever has to change it
   *  in an app, maybe in another time zone. Null once it has ended, undefined
   *  while that is not known. */
  oldUntil(): string | null | undefined {
    if (this.app.oldKeyUntil === undefined) return undefined;
    const old = this.oldKey();
    const until = parseDfDate(this.app.oldKeyUntil);
    if (!old && until && +until > Date.now()) return undefined;
    if (!old?.works || !old.endsAt) return null;
    return old.endsAt.toLocaleString(this.transloco.getActiveLang() || 'en', {
      day: 'numeric',
      month: 'long',
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short',
    });
  }

  noteCopied(): void {
    this.replaced.update(replaced => replaced && { ...replaced, copied: true });
  }

  startRole(): void {
    if (!this.app.roleId || this.busy()) return;
    this.busy.set(true);
    this.roles
      .patch(
        this.app.roleId,
        { isActive: true },
        { snackbarSuccess: 'apps.state.roleStarted' }
      )
      .pipe(finalize(() => this.busy.set(false)))
      .subscribe({
        next: () => {
          if (this.sample) this.send(this.sample);
          this.changed.emit();
        },
        error: () => undefined,
      });
  }

  onFixed(path: string | null): void {
    if (path) this.send(path);
    this.changed.emit();
  }
}
