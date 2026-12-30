import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { Observable, filter, finalize, map, take, timer } from 'rxjs';
import { mailLink } from '../../adf-alerts/df-alert-channels.service';
import { inText } from '../../shared/calls/when';
import {
  ConfirmDialogOptions,
  DfConfirmDialogComponent,
} from '../../shared/components/df-confirm-dialog/df-confirm-dialog.component';
import { DfDisclosureComponent } from '../../shared/components/df-disclosure/df-disclosure.component';
import { DfPaidReadsService } from '../../shared/live/paid-reads.service';
import { DfMarkComponent } from '../../shared/rules/df-mark.component';
import { sayOf } from '../../shared/rules/say';
import type { Tone } from '../../shared/rules/sentence';
import { DfBackComponent } from '../../shared/shell/df-back.component';
import {
  BackTo,
  DfPageNameService,
} from '../../shared/shell/df-page-name.service';
import { everythingDoor } from '../../shared/shell/doors';
import { DfMayOpenService } from '../../shared/shell/may-open.service';
import { parseDfDate } from '../../shared/utilities/access-usage';
import { injectCheckedApis } from '../df-home-health/checked-apis';
import {
  CheckedApi,
  DfApiHealthService,
  HealthCheck,
  OneCheck,
  SetupCheck,
  SetupFix,
  kindOf,
} from '../df-home-health/df-api-health.service';
import {
  partName,
  partText,
  troublesOf,
  wrongParts,
} from '../df-home-health/health-words';
import { setupNotes, setupText } from '../df-home-health/setup-words';
import { DfSetupFixComponent } from './df-setup-fix.component';

const ALERTS = '/alerts';

/** Something does not work until this is done; the rest is only to do. */
const BREAKS = ['connector_missing', 'not_as_locked', 'only_free', 'changed'];

interface Row {
  id: number | string;
  name: string;
  link?: string;
  tone: Tone;
  word: string;
  text: string;
  /** Can be asked by itself. */
  api?: CheckedApi;
  busy?: boolean;
}

/** One thing of the setup, and what can be done about it. */
interface SetupRow extends Row {
  /** Something is to do. */
  open: boolean;
  /** Commands: the row opens to them. */
  fix?: SetupFix;
  notes: string[];
  /** Done on another page. */
  page?: { path: string[]; query: Record<string, string> };
  /** The email service that can send the codes for forgotten passwords. */
  mail?: number;
}

/** Is the server well: its database, cache, disk and scheduler, how it is set
 *  up, and every API, each with the time it was asked. */
@Component({
  selector: 'df-health-page',
  standalone: true,
  imports: [
    NgFor,
    NgIf,
    RouterLink,
    MatButtonModule,
    TranslocoPipe,
    DfBackComponent,
    DfDisclosureComponent,
    DfMarkComponent,
    DfSetupFixComponent,
  ],
  templateUrl: './df-health-page.component.html',
  styleUrls: ['./df-health-page.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DfHealthPageComponent {
  private health = inject(DfApiHealthService);
  private paid = inject(DfPaidReadsService);
  private dialog = inject(MatDialog);
  private transloco = inject(TranslocoService);
  private destroyRef = inject(DestroyRef);
  private rows = injectCheckedApis().rows;
  readonly page = inject(DfPageNameService);
  readonly above: BackTo = {
    key: 'nav.everything.header',
    ...everythingDoor(),
  };
  readonly alerts = inject(DfMayOpenService).mayOpen(ALERTS) ? ALERTS : null;

  private say = sayOf(this.transloco);
  private t = (key: string, params?: Record<string, unknown>): string =>
    this.transloco.translate(key, params);
  private time = (at: string): string => {
    const date = parseDfDate(at);
    return date ? inText(date) : '';
  };
  /** Asked here one by one: they stay where they were pressed. */
  private asked = signal<ReadonlySet<number>>(new Set());

  readonly checking = computed(() => {
    const check = this.health.check();
    return !!check && !check.at;
  });
  readonly at = computed(() => {
    const at = this.health.check()?.at ?? this.health.server()?.at;
    return at && !this.checking() ? inText(at) : '';
  });

  readonly parts = computed<Row[]>(() =>
    (this.health.server()?.parts ?? []).map(part => ({
      id: part.name,
      name: partName(part.name, this.t),
      tone: part.ok ? 'on' : part.ok === false ? 'no' : 'un',
      word: this.t(
        `home.health.page.${part.ok ? 'works' : part.ok === false ? 'broken' : 'unknown'}`
      ),
      text: [partText(part, this.t, this.time), part.gone?.detail]
        .filter(Boolean)
        .join('. '),
    }))
  );
  readonly setup = computed<SetupRow[]>(() =>
    (this.health.setup() ?? []).map(check => {
      const { name, ok, code, fix } = check;
      const breaks = ok === false && BREAKS.includes(code);
      const state = ok
        ? 'fine'
        : breaks
          ? 'broken'
          : ok === false
            ? 'toDo'
            : 'notChecked';
      return {
        id: name,
        name: partName(name, this.t),
        open: ok === false,
        tone: ok ? 'on' : breaks ? 'no' : 'un',
        word: this.t(`home.health.page.${state}`),
        text: setupText(check, this.t, this.say, this.time),
        notes: setupNotes(check, this.t, this.say),
        ...(fix?.kind === 'commands' && { fix }),
        ...(fix?.page === 'email_service' && {
          page: mailLink({ service_id: fix.serviceId ?? null }),
        }),
        ...(fix?.page === 'system_service' &&
          fix.serviceId && { mail: fix.serviceId }),
      };
    })
  );
  /** Rows of the setup whose commands are shown. */
  readonly opened = signal<ReadonlySet<Row['id']>>(new Set());
  readonly asking = signal(false);
  /** The row from which the server was asked again, and what came of it. */
  readonly again = signal<{ id: Row['id']; said: string } | null>(null);

  /** Asked, and nothing came back about the server itself. */
  readonly unsaid = computed(
    () => !!this.health.server() && !this.parts().length
  );

  private apis = computed<Row[]>(() => {
    const check = this.health.check();
    const since = this.health.failingSince();
    return this.rows().map((api): Row => {
      const one = this.health.of(api.id) ?? answeredIn(check, api.id);
      const row = { id: api.id, name: api.label, link: api.link, api };
      if (!one) {
        const why = api.charged
          ? 'charged'
          : kindOf(api) === 'scripting'
            ? 'script'
            : 'other';
        return {
          ...row,
          tone: 'un',
          word: this.t('home.health.page.notChecked'),
          // In a first check they are still on their way.
          text: this.checking() ? '' : this.t(`home.health.page.why.${why}`),
        };
      }
      const from = since[api.name];
      return {
        ...row,
        busy: !one.at,
        tone: one.error ? 'no' : one.at ? 'on' : 'un',
        word: this.t(
          one.error
            ? 'home.health.page.broken'
            : one.at
              ? 'home.health.page.answers'
              : 'home.health.running'
        ),
        text: one.error
          ? [
              this.t(one.error).replace(/([^.!?])$/, '$1.'),
              from && this.t('home.health.since', { when: inText(from) }),
            ]
              .filter(Boolean)
              .join(' ')
          : one.at
            ? this.t('home.health.page.at', { time: inText(one.at) })
            : '',
      };
    });
  });
  /** What is broken, then what nobody asked. */
  readonly open = computed(() => {
    const asked = this.asked();
    const rows = this.apis().filter(
      ({ tone, api }) => tone !== 'on' || (api && asked.has(api.id))
    );
    const first = (row: Row) => (row.tone === 'no' ? 0 : 1);
    return rows.sort((a, b) => first(a) - first(b));
  });
  readonly well = computed(() => {
    const open = new Set(this.open().map(({ id }) => id));
    return this.apis().filter(({ id }) => !open.has(id));
  });
  readonly wellTitle = computed(() =>
    this.say.text(
      'home.health.page.answering',
      { n: this.well().length },
      this.well().length
    )
  );

  /** What does not work. The first one is the headline, the others stand below
   *  it, and then how much of the setup is open. */
  readonly troubles = computed(() =>
    troublesOf(
      this.apis()
        .filter(({ tone }) => tone === 'no')
        .map(({ name }) => name),
      wrongParts(this.health.server()?.parts ?? [], this.t, this.time),
      this.say
    )
  );
  private toDo = computed(() => {
    const n = this.setup().filter(({ open }) => open).length;
    return n ? this.say.text('home.health.page.setup', { n }, n) : '';
  });
  readonly alsoWrong = computed(() =>
    this.checking()
      ? ''
      : [...this.troubles(), this.toDo()]
          .filter(Boolean)
          .slice(1)
          .map(text => `${text}.`)
          .join(' ')
  );
  readonly headline = computed(
    (): { text: string; tone: Tone | null; word?: string } => {
      if (this.checking()) {
        return { text: this.t('home.health.running'), tone: null };
      }
      const said = (text: string, tone: Tone, word: string) => ({
        text,
        tone,
        word: this.t(`home.health.page.${word}`),
      });
      const [worst] = this.troubles();
      if (worst) return said(worst, 'no', 'broken');
      if (this.toDo()) {
        return this.setup().some(({ tone }) => tone === 'no')
          ? said(this.toDo(), 'no', 'broken')
          : said(this.toDo(), 'un', 'toDo');
      }
      const all = [...this.parts(), ...this.apis()];
      return all.some(({ tone }) => tone === 'on')
        ? said(this.t('home.health.page.well'), 'on', 'works')
        : { text: this.t('home.health.page.nothing'), tone: null };
    }
  );

  constructor() {
    const route = inject(ActivatedRoute);
    const router = inject(Router);
    const now$ = route.queryParamMap.pipe(map(query => query.has('check')));
    now$.pipe(takeUntilDestroyed()).subscribe(now => {
      this.whenKnown().subscribe(() =>
        now ? this.check() : this.health.refresh(this.rows())
      );
      if (now) {
        void router.navigate([], {
          relativeTo: route,
          queryParams: { check: null },
          queryParamsHandling: 'merge',
          replaceUrl: true,
        });
      }
    });
    // The list of APIs may take longer, or never come. The server is asked each
    // time: somebody may come back from what was to do.
    this.health.askNow().pipe(takeUntilDestroyed()).subscribe();
  }

  /** The list of APIs may come later than the page. */
  private whenKnown(): Observable<unknown> {
    return timer(0, 200).pipe(
      filter(() => this.rows().length > 0),
      take(1),
      takeUntilDestroyed(this.destroyRef)
    );
  }

  check(): void {
    if (this.checking()) return;
    this.asked.set(new Set());
    this.health.start(this.rows());
  }

  toggle({ id }: Row): void {
    this.again.set(null);
    this.opened.update(open => {
      const next = new Set(open);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  askAgain(row: Row): void {
    this.ask(row, this.health.askNow());
  }

  keySaved(row: Row): void {
    this.ask(row, this.health.confirmKeySaved().pipe(map(() => true)));
  }

  mailForPasswords(row: SetupRow): void {
    if (row.mail) this.ask(row, this.health.useForPasswords(row.mail));
  }

  private ask({ id }: Row, answer$: Observable<boolean>): void {
    if (this.asking()) return;
    this.asking.set(true);
    this.again.set(null);
    answer$
      .pipe(
        finalize(() => this.asking.set(false)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: answered => {
          const at = this.health.server()?.at;
          this.again.set({
            id,
            said: !answered
              ? this.t('home.health.setup.noAnswer')
              : at
                ? this.t('home.health.at', { time: inText(at) })
                : '',
          });
          if (this.setup().some(row => row.id === id && row.fix)) return;
          // Its commands are gone, and with them the button that was pressed.
          this.opened.update(open => new Set([...open].filter(o => o !== id)));
          setTimeout(() => document.getElementById(`setup-${id}`)?.focus());
        },
        // The message is shown by the interceptor.
        error: () => undefined,
      });
  }

  /** One API. What can cost money or do more than read asks before. */
  one({ api, busy, tone }: Row): void {
    if (!api || busy) return;
    const known = tone !== 'un';
    const yes$ = api.charged
      ? this.paid.ask([api.name])
      : known || ['database', 'file', 'network'].includes(kindOf(api))
        ? null
        : this.confirm(api);
    const call = () => {
      this.asked.update(ids => new Set([...ids, api.id]));
      this.health.again(api, true);
    };
    if (!yes$) return call();
    yes$
      .pipe(filter(Boolean), take(1), takeUntilDestroyed(this.destroyRef))
      .subscribe(call);
  }

  private confirm({ label }: CheckedApi): Observable<boolean | undefined> {
    return this.dialog
      .open<DfConfirmDialogComponent, ConfirmDialogOptions, boolean>(
        DfConfirmDialogComponent,
        {
          data: {
            title: 'home.health.page.ask.title',
            message: 'home.health.page.ask.text',
            confirm: 'home.health.page.checkIt',
            item: label,
          },
        }
      )
      .afterClosed();
  }

  byId = (_: number, { id }: Row) => id;
}

/** What a whole check says of an API that did not fail in it. */
const answeredIn = (check: HealthCheck | null, id: number): OneCheck | null =>
  check?.at && !check.skipped.some(api => api.id === id)
    ? { at: check.at, error: '' }
    : null;
