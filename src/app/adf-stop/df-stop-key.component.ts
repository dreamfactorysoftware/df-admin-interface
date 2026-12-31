import { Clipboard } from '@angular/cdk/clipboard';
import { NgFor, NgIf, NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Input,
  OnChanges,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import {
  Observable,
  Subscription,
  exhaustMap,
  filter,
  of,
  take,
  timer,
} from 'rxjs';
import { environment } from '../../../environments/environment';
import { DfKeyWatchComponent } from '../adf-apps/df-key-watch/df-key-watch.component';
import { inText, shortTime } from '../shared/calls/when';
import { NewKeyLink } from '../shared/key-link/df-key-links.service';
import { DfNamedComponent } from '../shared/components/df-named/df-named.component';
import { DfMarkComponent } from '../shared/rules/df-mark.component';
import { DfRulesService } from '../shared/rules/df-rules.service';
import { Say, sayOf } from '../shared/rules/say';
import { stopDoor } from '../shared/shell/doors';
import { DfSnackbarService } from '../shared/services/df-snackbar.service';
import { DfUserDataService } from '../shared/services/df-user-data.service';
import { whoIs } from '../shared/shell/who';
import { parseDfDate } from '../shared/utilities/access-usage';
import { normalizeError } from '../shared/utilities/app-error';
import { DfServerAddressComponent } from '../shared/access/df-server-address.component';
import { DfServerAddressService } from '../shared/access/df-server-address.service';
import { DfStatusMeaningComponent } from '../shared/access/df-status-meaning.component';
import { reaches } from '../shared/access/access-rule';
import { unseenText } from '../shared/access/access-words';
import type { Caller } from '../shared/access/access.types';
import type { StoppedAgent } from '../adf-apps/key-control/df-key-agents.service';
import { ReachLines, reachLines } from './reach-lines';
import {
  Before,
  DfStopService,
  From,
  KeyNow,
  Replacement,
  pathToTry,
} from './stop.service';
import { Step, isWaiting, reportOf, stepsOf } from './stop-words';

const LOOK_AGAIN_MS = 10_000;
/** What the server says when it turns a key down. An unknown one is none at
 *  all: 400. */
const REFUSALS = [400, 401, 403];

/** One try of this page. */
interface Try {
  /** Of the key before the one it has now: the server knows it no more. */
  old?: boolean;
  status: number | null;
  at: Date;
}

type Busy = 'stop' | 'undo' | 'replace' | 'mail' | 'link' | 'agent' | 'report';

/**
 * One key that may have to stop: whose it is, what goes down with it, the way
 * back, a new key for its owner, and who still tries the old one.
 */
@Component({
  selector: 'df-stop-key',
  standalone: true,
  imports: [
    NgFor,
    NgIf,
    NgTemplateOutlet,
    RouterLink,
    MatButtonModule,
    TranslocoPipe,
    DfNamedComponent,
    DfMarkComponent,
    DfKeyWatchComponent,
    DfServerAddressComponent,
    DfStatusMeaningComponent,
  ],
  templateUrl: './df-stop-key.component.html',
  styleUrls: ['./stop.scss', './df-stop-key.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DfStopKeyComponent implements OnChanges {
  @Input({ required: true }) keyId!: number;

  private server = inject(DfServerAddressService);
  private service = inject(DfStopService);
  private rules = inject(DfRulesService);
  private transloco = inject(TranslocoService);
  private snackbar = inject(DfSnackbarService);
  private users = inject(DfUserDataService);
  private router = inject(Router);
  private clipboard = inject(Clipboard);
  private destroyRef = inject(DestroyRef);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private say: Say = sayOf(this.transloco);

  readonly state = signal<'loading' | 'ready' | 'gone' | 'failed'>('loading');
  readonly now = signal<KeyNow | null>(null);
  /** Undefined: still read. Null: not known here. */
  readonly from = signal<From | null | undefined>(undefined);
  readonly busy = signal<Busy | null>(null);
  readonly error = signal('');
  /** The key, tried by this page just now. */
  readonly tried = signal<Try | 'trying' | null>(null);
  /** The new key, tried by this page just now. */
  private fresh = signal<Try | null>(null);
  /** Whether the old key is to work again is asked. */
  readonly asksUndo = signal(false);
  /** The stop was taken back here. */
  readonly undone = signal(false);
  /** The new key and its link, as long as this page is open. */
  readonly made = signal<Replacement | null>(null);
  /** It was stopped here, and no new key could be made. */
  readonly half = signal('');
  readonly mailedTo = signal<readonly number[]>([]);
  readonly copied = signal(false);
  readonly report = signal('');
  /** On the way to a new key, this one has to stop as well. */
  readonly asksAgain = signal(false);
  /** Seen waiting here, so the first call is said here, too. */
  private waited = signal(false);

  private reading = new Subscription();
  readonly stopRoute = stopDoor().path;

  readonly phase = computed<'key' | 'stopped' | 'waiting' | null>(() => {
    const now = this.now();
    if (!now) return null;
    if (!now.key.active) return 'stopped';
    if (this.asksAgain()) return 'key';
    return this.waited() || isWaiting(now) ? 'waiting' : 'key';
  });
  readonly name = computed(() => this.now()?.key.name ?? '');
  /** "Karin Holt", or "whoever runs it". */
  readonly owner = computed(
    () => this.now()?.owner?.name ?? this.t('stop.whoever')
  );
  readonly start = computed(() => {
    const key = this.now()?.key.apiKey ?? '';
    return key ? `${key.slice(0, 8)}…` : '';
  });
  /** This page itself calls with it. */
  readonly own = computed(
    () => this.now()?.key.apiKey === environment.dfAdminApiKey
  );
  readonly lastUse = computed(() => {
    const key = this.now()?.key;
    if (!key) return '';
    const counted = this.rules
      .book()
      ?.calls([{ id: `key:${key.keyId}` }])?.lastAt;
    // What was before the key was made was another one with its number.
    const at = [counted, key.lastUsedAt].find(
      one => one && !(key.createdAt && one < key.createdAt)
    );
    if (at) return this.t('stop.key.last', { at: inText(at) });
    return this.t(key.usageKnown ? 'stop.key.never' : 'stop.key.lastNotKnown');
  });
  readonly unused = computed(() => {
    const key = this.now()?.key;
    return (
      !!key?.usageKnown &&
      !key.lastUsedAt &&
      !(this.from()?.calls || this.from()?.placed)
    );
  });
  readonly fromLine = computed(() => {
    const from = this.from();
    if (!from) return '';
    const { calls, placed, addresses } = from;
    const n = calls ?? placed;
    if (!n) return '';
    const of = addresses.length;
    const unknown = n - placed;
    const which =
      calls === null
        ? 'recorded'
        : !of
          ? 'unknown'
          : unknown
            ? `${of === 1 ? 'one' : 'more'}Known`
            : of === 1
              ? 'one'
              : 'more';
    const text = this.say.text(
      `stop.from.${which}`,
      { n, address: addresses[0], of, placed, unknown },
      // Two parts of a sum are never one call.
      which.endsWith('Known') ? undefined : n
    );
    return from.shared ? `${text} ${this.t('stop.from.proxy')}` : text;
  });

  /** AI agents that come in with it: those that the rules name, and those
   *  whose server lets this key in. */
  readonly through = computed(() => [
    ...new Set([
      ...(this.rules
        .book()
        ?.seat(`key:${this.keyId}`)
        ?.callers.find(({ id }) => id === `key:${this.keyId}`)?.through ?? []),
      ...(this.now()?.running ?? []),
    ]),
  ]);
  readonly reach = computed<ReachLines | null>(() => {
    const book = this.rules.book();
    return book && this.now()
      ? reachLines(book, `key:${this.now()?.key.keyId}`, this.say)
      : null;
  });
  readonly reachState = this.rules.state;
  /** How many APIs it reaches that this account does not see. Nobody can count
   *  them for a role that is for every API. */
  readonly unseen = computed(() => {
    const rows = this.now()?.key.rows ?? [];
    // No API can have this name, so only rows for every API answer.
    if (whoIs(this.users.userData) !== 'admin' && reaches(rows, '\u0000')) {
      return this.t('scopeMap.unseenEvery');
    }
    const line = unseenText(rows);
    return line ? this.t(line.key, line.params) : '';
  });
  readonly reachesNothing = computed(() => {
    const reach = this.reach();
    const key = this.now()?.key;
    // What its role allows is read apart from the rules.
    if (!reach) {
      return (
        this.reachState() === 'failed' &&
        !!key &&
        key.accessKnown !== false &&
        !key.rows.length
      );
    }
    return (
      !reach.reads.length &&
      !reach.writes.length &&
      !reach.calls.length &&
      !this.unseen()
    );
  });

  /** What a try brought: the one of just now, else the one the server wrote
   *  down, so that the proof is there for whoever comes back. */
  private lastTry = computed<Try | 'trying' | null>(() => {
    const now = this.now();
    const last = now?.proofs[now.proofs.length - 1];
    const stays =
      last && !now.key.active && !(now.stop && last.at < now.stop.at);
    return this.tried() ?? (stays ? last : null);
  });
  readonly triedLine = computed(() => {
    const tried = this.lastTry();
    if (!tried || tried === 'trying') return '';
    const at = inText(tried.at);
    if (tried.status === null) return this.t('stop.tried.noAnswer', { at });
    return this.t(
      this.refused() ? 'stop.tried.refused' : 'stop.tried.answered',
      { at, status: tried.status }
    );
  });
  readonly refused = computed(() => {
    const tried = this.lastTry();
    return (
      !!tried &&
      tried !== 'trying' &&
      tried.status !== null &&
      (tried.old ? tried.status === 400 : REFUSALS.includes(tried.status))
    );
  });
  /** The number that needs a word, and what the key of that try is now. */
  readonly refusedWith = computed(() => {
    const tried = this.lastTry();
    return tried && tried !== 'trying' && this.refused()
      ? {
          status: tried.status as number,
          sent: tried.old ? ('wrong' as const) : ('off' as const),
        }
      : null;
  });
  readonly letIn = computed(() => {
    const tried = this.lastTry();
    return (
      !!tried && tried !== 'trying' && tried.status !== null && !this.refused()
    );
  });
  /** "Nobody else has tried it since." */
  readonly others = computed(() => {
    const tried = this.now()?.tried;
    if (!tried) return '';
    if (!tried.calls || !tried.lastAt) return this.t('stop.others.none');
    return this.say.text(
      `stop.others.${tried.atLeast ? 'atLeast' : 'some'}`,
      {
        n: tried.calls,
        at: inText(tried.lastAt),
        from: this.say.list(tried.from.slice(0, 3)),
      },
      tried.calls
    );
  });

  readonly canMail = computed(
    () =>
      this.service.inOne() && this.service.mails() && !!this.now()?.owner?.email
  );
  readonly deputy = computed(() => {
    const { deputy, owner } = this.now() ?? {};
    return deputy?.email &&
      owner &&
      this.service.mails() &&
      this.service.inOne() &&
      !this.mailedTo().includes(deputy.id)
      ? deputy
      : null;
  });
  readonly steps = computed<Step[]>(() => {
    const now = this.now();
    const tried = this.tried();
    return now
      ? stepsOf(now, {
          made: this.made(),
          mailed: [
            ...this.mailedTo().flatMap(id =>
              [now.owner, now.deputy].flatMap(one =>
                one?.id === id ? [one.name] : []
              )
            ),
          ],
          refused:
            this.refused() && tried && tried !== 'trying'
              ? { at: tried.at, status: tried.status as number }
              : null,
          fresh: this.fresh(),
        })
      : [];
  });
  readonly fetched = computed(() => {
    const { link, links, replaced } = this.now() ?? {};
    // One that was opened before led to the old key; one that is still open is
    // the one that is waited for.
    return (
      link?.state !== 'open' &&
      !!links?.some(({ state, openedAt }) => {
        const at = state === 'opened' ? parseDfDate(openedAt) : null;
        return !!at && (!replaced || at >= replaced.at);
      })
    );
  });
  /** What is still waited for; `on` where that could not be read. */
  readonly waitsFor = computed(() => {
    const { owner, unread } = this.now() ?? {};
    if (unread?.includes(this.fetched() ? 'calls' : 'links')) return 'on';
    return this.fetched() ? 'fetched' : owner ? 'notFetched' : 'nobody';
  });
  readonly link = computed<NewKeyLink | null>(() => {
    const link = this.made()?.link;
    const known = this.now()?.link;
    return link && (!known || known.id !== link.id || known.state === 'open')
      ? link
      : null;
  });
  readonly canLink = () => this.service.canLink();
  /** Until when the link works, and whether it has left this page. */
  readonly linkUntil = computed(() => {
    const at = parseDfDate(this.link()?.expiresAt);
    return at ? inText(at) : '';
  });
  readonly sent = signal<string | null>(null);
  /** Agents that come in with the key: those that come back with it, and those
   *  that were stopped by themselves. */
  readonly agentsBack = computed(() => this.agentNames(true));
  readonly agentsStay = computed(() => this.agentNames(false));

  constructor() {
    this.server.load().pipe(takeUntilDestroyed()).subscribe();
    // Its tables by name, as soon as it is known which APIs it reaches.
    effect(
      () => {
        const book = this.rules.book();
        if (!book || !this.now()) return;
        for (const api of book.apis) {
          const rule = book.rule(`key:${this.keyId}`, api);
          const { state } = this.rules.tables(api);
          if (rule?.verbs.length && state === 'unread') {
            this.rules.readTables(api);
          }
        }
      },
      { allowSignalWrites: true }
    );
    timer(LOOK_AGAIN_MS, LOOK_AGAIN_MS)
      .pipe(
        filter(
          () =>
            !document.hidden &&
            !this.busy() &&
            this.phase() !== 'key' &&
            !!this.now()
        ),
        exhaustMap(() => this.service.look(this.keyId)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: now => now && this.show(now),
        // The next turn asks again; what stands was true when it was read.
        error: () => undefined,
      });
  }

  ngOnChanges(): void {
    this.now.set(null);
    this.from.set(undefined);
    this.tried.set(null);
    this.fresh.set(null);
    this.undone.set(false);
    this.asksUndo.set(false);
    this.made.set(null);
    this.sent.set(null);
    this.half.set('');
    this.mailedTo.set([]);
    this.asksAgain.set(false);
    this.waited.set(false);
    this.report.set('');
    this.error.set('');
    this.read(true);
  }

  read(fresh = false, then?: (now: KeyNow) => void): void {
    if (!this.now()) this.state.set('loading');
    this.reading.unsubscribe();
    this.reading = this.service
      .look(this.keyId, fresh)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: now => {
          if (!now) {
            this.state.set('gone');
            return;
          }
          this.show(now);
          then?.(now);
          if (this.from() === undefined) {
            this.service
              .from(now.key)
              .pipe(take(1), takeUntilDestroyed(this.destroyRef))
              .subscribe(from => this.from.set(from));
          }
        },
        error: () => this.state.set('failed'),
      });
  }

  private show(now: KeyNow): void {
    // The field a key was pasted into is gone; the shell of a phone and a
    // screen reader go on from the sentence.
    if (!this.now() && document.activeElement === document.body) {
      this.focusHeading();
    }
    const first = !this.now();
    this.now.set(now);
    // The address has only its number.
    if (first) this.snackbar.setPageLabel(this.router.url, this.name());
    if (this.phase() === 'waiting') this.waited.set(true);
    this.state.set('ready');
  }

  stop(): void {
    const key = this.now()?.key;
    if (!key || this.busy()) return;
    this.begin('stop');
    this.service
      .stop(key.keyId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.busy.set(null);
          this.asksAgain.set(false);
          this.waited.set(false);
          this.made.set(null);
          this.undone.set(false);
          this.now.update(
            now => now && { ...now, key: { ...key, active: false } }
          );
          this.toTop();
          this.tryIt();
          this.read(true);
        },
        error: err => this.fail(err),
      });
  }

  /** Really asked with the key itself: what is said here was tried. */
  async tryIt(ask?: () => Promise<number | null>): Promise<void> {
    const key = this.now()?.key;
    if (!key || this.tried() === 'trying') return;
    this.tried.set('trying');
    const status = await (ask?.() ??
      this.service.tryKey(
        { id: key.keyId, apiKey: key.apiKey },
        key.active ? null : this.pathOf(key)
      ));
    if (this.now()?.key.keyId === key.keyId) {
      this.tried.set({ status, at: new Date(), old: !!ask });
    }
  }

  private pathOf = ({ rows }: Caller) => pathToTry(rows, this.rules.apis());

  private agentNames(together: boolean): string {
    const names = (this.now()?.agents ?? [])
      .filter(agent => agent.together === together)
      .map(({ name }) => name);
    return names.length ? this.say.list(names) : '';
  }

  startAgent(agent: StoppedAgent): void {
    if (this.busy()) return;
    this.begin('agent');
    this.service
      .startAgents([agent])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(left => {
        this.busy.set(null);
        if (left.length) {
          this.error.set(this.t('stop.agents.failed', { name: agent.name }));
          return;
        }
        this.now.update(
          now =>
            now && {
              ...now,
              agents: now.agents.filter(({ id }) => id !== agent.id),
            }
        );
        this.focusHeading();
        this.read(true);
      });
  }

  /** The way out has the focus: a second Enter must let nobody in. */
  askUndo(): void {
    if (this.busy()) return;
    this.asksUndo.update(asks => !asks);
    setTimeout(() =>
      this.host.nativeElement
        .querySelector<HTMLElement>('[data-testid="stop-undo-no"]')
        ?.focus()
    );
  }

  undo(): void {
    const now = this.now();
    if (!now || this.busy()) return;
    this.asksUndo.set(false);
    const { key, agents } = now;
    this.begin('undo');
    this.service
      .start(key.keyId, agents)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.busy.set(null);
          this.half.set('');
          this.undone.set(true);
          this.waited.set(false);
          this.asksAgain.set(true);
          this.now.update(
            now => now && { ...now, key: { ...key, active: true } }
          );
          this.toTop();
          this.tryIt();
          this.read(true);
        },
        error: err => this.fail(err),
      });
  }

  /** One question first, the same as everywhere: the key before is over. */
  askReplace(): void {
    const key = this.now()?.key;
    if (!key || this.busy()) return;
    this.service
      .askReplace({ id: key.keyId, name: key.name })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.replace());
  }

  private replace(): void {
    const now = this.now();
    if (!now || this.busy()) return;
    const old = now.key.apiKey;
    const mailTo = this.canMail() && now.owner ? [now.owner.id] : [];
    this.begin('replace');
    this.service
      .replace(now.key.keyId, mailTo)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: made => {
          this.busy.set(null);
          this.half.set('');
          this.made.set(made);
          this.mailedTo.set(made.mailed);
          this.waited.set(true);
          this.asksAgain.set(false);
          this.now.update(
            was => was && { ...was, key: { ...was.key, active: true } }
          );
          if (made.notMailed.length) {
            this.error.set(this.t('stop.mail.failed', { name: this.owner() }));
          }
          this.toTop();
          this.tryIt(() => this.service.tryOld(old, this.pathOf(now.key)));
          this.fresh.set(null);
          this.read(true, ({ key }) => this.tryNew(key, old));
        },
        error: err => {
          this.busy.set(null);
          this.half.set(this.whyNoKey(err));
          this.toTop();
        },
      });
  }

  /** The new key is only known once the page was read again. */
  private async tryNew(key: Caller, old: string): Promise<void> {
    const { keyId, apiKey } = key;
    if (!apiKey || apiKey === old) return;
    const status = await this.service.tryKey(
      { id: keyId, apiKey },
      this.pathOf(key)
    );
    if (this.now()?.key.keyId === keyId) {
      this.fresh.set({ status, at: new Date() });
    }
  }

  private whyNoKey(err: unknown): string {
    const code = (err as HttpErrorResponse)?.error?.error?.context?.code;
    return ['agent', 'role_off', 'links_off'].includes(code)
      ? this.t(`stop.half.${code}`)
      : normalizeError(err).message;
  }

  sendToDeputy(id: number, name: string): void {
    const link = this.link();
    if (!link || this.busy()) return;
    this.begin('mail');
    this.service
      .mail(link, id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.busy.set(null);
          this.mailedTo.update(ids => [...ids, id]);
          this.focusHeading();
        },
        error: () => {
          this.busy.set(null);
          this.error.set(this.t('stop.mail.failed', { name }));
        },
      });
  }

  anotherLink(): void {
    if (this.busy()) return;
    this.begin('link');
    this.service
      .anotherLink(this.keyId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: link => {
          this.busy.set(null);
          this.sent.set(null);
          this.made.update(made => ({
            mailed: [],
            notMailed: [],
            ...made,
            link,
          }));
          this.mailedTo.set([]);
          this.read();
        },
        error: err => this.fail(err),
      });
  }

  /** The phone's own way to send something; elsewhere the clipboard. */
  async share(link: NewKeyLink): Promise<void> {
    const url = this.service.addressOf(link);
    const text = this.t('stop.link.text', { name: this.name() });
    if (navigator.share) {
      try {
        await navigator.share({ text, url });
        this.sent.set('shared');
        return;
      } catch (error) {
        if ((error as DOMException)?.name === 'AbortError') return;
      }
    }
    if (this.copy(url)) this.sent.set('copied');
  }

  copy(text: string): boolean {
    const done = this.clipboard.copy(text);
    this.copied.set(done);
    this.snackbar.openSnackBar(
      this.t(done ? 'stop.copied' : 'stop.notCopied'),
      done ? 'success' : 'error'
    );
    return done;
  }

  writeReport(): void {
    const now = this.now();
    if (!now || this.busy()) return;
    const { stop, replaced, key } = now;
    const ended = stop?.at ?? replaced?.at;
    this.begin('report');
    const before$: Observable<Before | null> = ended
      ? this.service.before(key.keyId, ended)
      : of(null);
    before$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(before => {
      this.busy.set(null);
      this.report.set(
        reportOf({
          name: this.name(),
          steps: this.steps(),
          reach: this.reach(),
          rest:
            this.reach() ||
            this.reachesNothing() ||
            this.reachState() === 'loading'
              ? this.unseen()
              : this.t('stop.reach.notKnown'),
          from: this.fromLine(),
          others: this.others(),
          before,
          say: this.say,
        })
      );
      setTimeout(() =>
        this.host.nativeElement.querySelector<HTMLElement>('textarea')?.focus()
      );
    });
  }

  private begin(what: Busy): void {
    this.busy.set(what);
    this.error.set('');
    this.report.set('');
  }

  private fail(err: unknown): void {
    this.busy.set(null);
    this.error.set(normalizeError(err).message);
  }

  /** Another page stands here now: from its start, for eyes and for ears. */
  private toTop(): void {
    this.focusHeading();
    this.host.nativeElement.closest('main')?.scrollTo?.({ top: 0 });
  }

  private focusHeading(): void {
    setTimeout(() =>
      this.host.nativeElement
        .querySelector<HTMLElement>('h1')
        ?.focus({ preventScroll: true })
    );
  }

  private t(key: string, params: Record<string, unknown> = {}): string {
    return this.transloco.translate(key, params);
  }

  /** The time alone on the day itself. */
  timeOf(at: Date | null): string {
    return shortTime(at).replace(/^Today /, '');
  }

  byPlace = (index: number) => index;
  byId = (_: number, { id }: { id: number }) => id;
}
