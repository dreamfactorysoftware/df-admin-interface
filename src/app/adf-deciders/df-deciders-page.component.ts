import { Clipboard } from '@angular/cdk/clipboard';
import { NgFor, NgIf, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { MatDialog } from '@angular/material/dialog';
import { Observable, filter, finalize, switchMap } from 'rxjs';
import { givesReal } from 'src/app/shared/rules/rule-values';
import { PARTS, dayOf } from '../adf-ask/question';
import {
  DfQuestionsService,
  Question,
  QuestionItem,
} from '../adf-rules/questions.service';
import { DfConfirmDialogComponent } from '../shared/components/df-confirm-dialog/df-confirm-dialog.component';
import { DfPaywallComponent } from '../shared/components/df-paywall/df-paywall.component';
import { DfMarkComponent } from '../shared/rules/df-mark.component';
import { DfRulesService } from '../shared/rules/df-rules.service';
import {
  Contact,
  ContactInput,
  DfPeopleService,
} from '../shared/rules/people.service';
import { sayOf } from '../shared/rules/say';
import { kindName, listed } from '../shared/rules/sentence';
import { DfPaywallService } from '../shared/services/df-paywall.service';
import { DfBackComponent } from '../shared/shell/df-back.component';
import {
  BackTo,
  DfPageNameService,
} from '../shared/shell/df-page-name.service';
import { everythingDoor, rulesDoor } from '../shared/shell/doors';
import { parseDfDate } from '../shared/utilities/access-usage';
import { normalizeError } from '../shared/utilities/app-error';
import { DfDecidersService, HOWS, How } from './deciders.service';

/** Nobody yet, in the form for a person. */
const NEW = -1;
const MOST_PAST = 10;
const MASKING = '/api-security/data-masking';

const shortDay = (date: Date | null): string =>
  date
    ? date.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        ...(date.getFullYear() !== new Date().getFullYear() && {
          year: 'numeric',
        }),
      })
    : '';
const today = (): string => {
  const date = new Date();
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map(n => `${n}`.padStart(2, '0'))
    .join('-');
};

/**
 * Who decides about the personal data of which API, what they were asked, what
 * they said and why. None of them needs an account. On a server that keeps no
 * such people an administrator decides, and the page says so.
 */
@Component({
  selector: 'df-deciders-page',
  standalone: true,
  imports: [
    NgFor,
    NgIf,
    NgTemplateOutlet,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    DfBackComponent,
    RouterLink,
    TranslocoPipe,
    DfMarkComponent,
    DfPaywallComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './df-deciders-page.component.html',
  styleUrls: ['./df-deciders-page.component.scss'],
})
export class DfDecidersPageComponent {
  readonly rules = inject(DfRulesService);
  readonly people = inject(DfPeopleService);
  private questions = inject(DfQuestionsService);
  private deciders = inject(DfDecidersService);
  private transloco = inject(TranslocoService);
  private clipboard = inject(Clipboard);
  private destroyRef = inject(DestroyRef);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);

  private dialog = inject(MatDialog);

  readonly new = NEW;
  readonly page = inject(DfPageNameService);
  /** Where nobody knows which page one came from. */
  readonly above: BackTo = {
    key: 'nav.everything.header',
    ...everythingDoor(),
  };
  readonly hows = HOWS;
  readonly masking = MASKING;
  readonly today = today();
  private decisions = toSignal(this.questions.live$);
  private contacts = toSignal(this.people.live$);
  /** This instance has no masking at all. */
  readonly missing = toSignal(
    inject(DfPaywallService).activatePaywall('data_masking')
  );
  readonly state = computed(() => {
    const decisions = this.decisions();
    if (decisions) return 'ready';
    if (this.missing()) return 'paywall';
    return decisions === undefined || this.missing() === undefined
      ? 'reading'
      : 'none';
  });
  readonly mails = computed(() => this.decisions()?.meta.mail === 'ready');

  readonly busy = signal('');
  readonly wrong = signal<{ at: string; text: string } | null>(null);
  /** What a press did, said where it was pressed. */
  readonly told = signal<{ at: string; text: string } | null>(null);
  /** The one form that is open: `api:shop`, `person:3`, `record:17`. */
  readonly form = signal('');

  // ---- who decides ----

  readonly apis = computed(() => {
    const { deciders = [], questions = [] } = this.decisions() ?? {};
    const book = this.rules.book();
    const known = new Map(
      this.rules
        .apis()
        .filter(api => api.kind === 'tables' && book?.about(api)?.covered)
        .map(api => [api.name, api])
    );
    for (const { service } of deciders) {
      const api = book?.api(service);
      if (api) known.set(service, api);
    }
    return [...known.values()].map(api => {
      const names =
        deciders.find(({ service }) => service === api.name)?.deciders ?? [];
      return {
        service: api.name,
        label: api.label,
        people: names,
        waiting: book?.toCheck(api).now.length ?? 0,
        asked: questions.filter(
          ({ service, state }) => service === api.name && state === 'open'
        ).length,
      };
    });
  });
  readonly headline = computed(() => {
    const apis = this.apis();
    const named = apis.filter(({ people }) => people.length);
    if (!apis.length) return this.t('title.none');
    if (!named.length) return this.t('title.nobody');
    if (named.length === 1) {
      const [{ people, label }] = named;
      const names = people.map(({ name }) => name);
      return this.t(names.length > 1 ? 'title.several' : 'title.one', {
        who: listed(names, sayOf(this.transloco), true),
        api: label,
      });
    }
    return this.t(named.length === apis.length ? 'title.all' : 'title.some', {
      n: named.length,
      of: apis.length,
    });
  });
  whoText(people: Array<{ name: string; deputy: string | null }>): string {
    if (!people.length) return this.t('administrator');
    return listed(
      people.map(({ name, deputy }) =>
        deputy ? this.t('withDeputy', { name, deputy }) : name
      ),
      sayOf(this.transloco),
      true
    );
  }

  readonly picked = signal<ReadonlySet<number>>(new Set());
  editApi(service: string): void {
    const { people = [] } =
      this.apis().find(one => one.service === service) ?? {};
    this.picked.set(new Set(people.map(({ contactId }) => contactId)));
    this.open(`api:${service}`);
  }
  pick(id: number): void {
    this.picked.update(picked => {
      const next = new Set(picked);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }
  saveApi(service: string): void {
    this.run(`api:${service}`, this.deciders.name(service, [...this.picked()]));
  }
  /** Somebody who is not in the list yet, named at once. */
  addAndName(service: string, name: string, email: string): void {
    if (!name.trim()) return;
    this.run(
      `api:${service}`,
      this.people
        .add({ name: name.trim(), email: email.trim() || null })
        .pipe(
          switchMap(({ id }) =>
            this.deciders.name(service, [...this.picked(), id])
          )
        )
    );
  }

  // ---- questions ----

  private of = (state: (one: Question) => boolean) =>
    computed(() => (this.decisions()?.questions ?? []).filter(state));
  readonly answers = this.of(({ waitsFor }) => waitsFor === 'administrator');
  readonly pending = this.of(({ state }) => state === 'open');
  readonly past = computed(() =>
    (this.decisions()?.questions ?? [])
      .filter(({ state, waitsFor }) => state !== 'open' && !waitsFor)
      .slice(0, MOST_PAST)
  );

  apiName = (service: string): string =>
    this.rules.book()?.api(service)?.label ?? service;
  private kindOf = (kind: string): string =>
    kindName(kind, sayOf(this.transloco));

  /** "May Shop see real names and mail addresses of Claims?" */
  questionText({ items, service }: Question): string {
    const say = sayOf(this.transloco);
    const api = this.apiName(service);
    const about = items.filter(({ kind }) => kind);
    if (!about.length) {
      const names = items.flatMap(({ columns }) =>
        columns.map(({ column }) => column)
      );
      return this.t(names.length === 1 ? 'asks.column' : 'asks.columns', {
        names: listed(names, say),
        api,
      });
    }
    const once = (all: Array<string | null>) =>
      [...new Set(all)].filter((one): one is string => !!one);
    return this.t('asks.real', {
      who: listed(once(items.map(({ role }) => role)), say),
      kinds: listed(once(items.map(({ kind }) => kind)).map(this.kindOf), say),
      api,
    });
  }
  /** Who was asked when, until when, and whether it was looked at. */
  askedText(one: Question): string {
    const params = {
      who: one.contact.name ?? this.t('somebody'),
      at: shortDay(parseDfDate(one.askedAt)),
      by: shortDay(dayOf(one.answerBy)),
      opened: shortDay(parseDfDate(one.openedAt)),
      reminded: shortDay(parseDfDate(one.remindedAt)),
    };
    return [
      this.t('asked', params),
      this.t(one.openedAt ? 'opened' : 'notOpened', params),
      one.remindedAt ? this.t('remindedAt', params) : '',
    ]
      .filter(Boolean)
      .join(' ');
  }
  itemText(item: QuestionItem): string {
    const what =
      item.kind !== null
        ? this.kindOf(item.kind)
        : item.columns
            .map(({ table, column }) => `${table}.${column}`)
            .join(', ');
    return `${what}: ${item.answer ? this.answerText(item.answer) : this.t('noAnswer')}`;
  }
  answerText(answer: string): string {
    const [what, name] = answer.split(':');
    if (what === 'kind') return this.kindOf(name);
    if (what === 'format') {
      if (['redact', 'null'].includes(name)) return this.t('answer.covered');
      return PARTS.includes(name)
        ? this.t(`answer.${name}`)
        : this.t('answer.part', { how: name.replace(/_/g, ' ') });
    }
    return this.t(`answer.${what}`);
  }
  whyOf = ({ items }: Question): string =>
    items.find(({ why }) => why)?.why ?? '';
  byWhom = ({ answeredBy, contact }: Question): string =>
    answeredBy ?? contact.name ?? this.t('somebody');
  pastText = (one: Question): string =>
    this.t(`past.${one.state}`, { by: this.byWhom(one) });

  apply({ id }: Question): void {
    this.run(`question:${id}`, this.questions.apply(id), 'live');
  }
  remind({ id, contact }: Question): void {
    this.run(`question:${id}`, this.questions.remind(id), 'reminded', {
      who: contact.name ?? '',
    });
  }
  copyLink({ id, contact }: Question): void {
    this.run(
      `question:${id}`,
      this.questions.link(id),
      'copied',
      { who: contact.name ?? '' },
      address => {
        // A browser that does not allow it: then the address stands there.
        if (!this.clipboard.copy(address)) {
          this.told.set({ at: `question:${id}`, text: address });
        }
      }
    );
  }
  withdraw({ id }: Question): void {
    this.run(`question:${id}`, this.deciders.withdraw(id), 'withdrawn');
  }

  // ---- an answer that came another way ----

  readonly said = signal<Record<number, string>>({});
  readonly kinds = computed(() => {
    const say = sayOf(this.transloco);
    const names = this.transloco.getTranslation(this.transloco.getActiveLang());
    return Object.keys(names)
      .filter(key => key.startsWith('rules.kinds.'))
      .map(key => key.slice('rules.kinds.'.length))
      .map(kind => ({ kind, name: kindName(kind, say) }));
  });
  startRecord({ id }: Question): void {
    this.said.set({});
    this.recordAsked.set(false);
    this.open(`record:${id}`);
  }
  say(item: number, answer: string): void {
    this.said.update(said => ({ ...said, [item]: answer }));
  }
  /** What the answer still lacks: something chosen for each caller, and a
   *  reason for real values. */
  lacks({ items }: Question, why: string): '' | 'answer' | 'why' {
    const said = this.said();
    if (
      !Object.values(said).some(Boolean) ||
      items.some(({ item, kind }) => kind && !said[item])
    ) {
      return 'answer';
    }
    return Object.values(said).includes('real') && !why.trim() ? 'why' : '';
  }
  /** Save was pressed: what is missing is said, and marked at its field. */
  readonly recordAsked = signal(false);
  record(one: Question, why: string, saidOn: string, how: string): void {
    const lacks = this.lacks(one, why);
    if (lacks) {
      this.recordAsked.set(true);
      this.wrong.set({
        at: `record:${one.id}`,
        text: this.t(`lacks.${lacks}`),
      });
      setTimeout(() => {
        const form = this.host.nativeElement.querySelector('form');
        const at =
          form?.querySelector<HTMLElement>('[aria-invalid=true]') ??
          form?.querySelector<HTMLElement>('select');
        at?.focus();
      });
      return;
    }
    this.run(
      `record:${one.id}`,
      this.deciders.record(one.id, {
        answers: Object.entries(this.said())
          .filter(([, answer]) => answer)
          .map(([item, answer]) => ({
            item: Number(item),
            answer,
            ...(answer === 'real' && { why: why.trim() }),
          })),
        saidBy: one.contact.contactId,
        saidOn,
        how: how as How,
      }),
      'recorded'
    );
  }

  // ---- reasons ----

  readonly reasons = computed(() =>
    (this.decisions()?.yes ?? []).filter(givesReal).map(yes => {
      const until = yes.until ? dayOf(yes.until) : null;
      const { why, saidOn } = yes as { why?: string; saidOn?: string };
      const seat = this.rules.book()?.seat(yes.who);
      return {
        id: yes.id,
        text: this.t('reason.text', {
          who: seat?.role.name ?? yes.who,
          kind: this.kindOf(yes.kind),
          api: this.apiName(yes.service),
        }),
        why: why ?? '',
        by: this.t(saidOn ? 'reason.byOn' : 'reason.by', {
          by: yes.by,
          on: saidOn ? shortDay(dayOf(saidOn)) : '',
        }),
        until: until
          ? this.t(yes.due ? 'reason.due' : 'reason.until', {
              day: shortDay(until),
            })
          : '',
        stillSo: yes.stillSo,
        due: yes.due,
      };
    })
  );
  endReason(id: number): void {
    this.run(`yes:${id}`, this.deciders.endReason(id));
  }

  // ---- people ----

  readonly all = computed(() => this.contacts() ?? []);
  readonly peopleFailed = computed(() => this.contacts() === null);
  readonly persons = computed(() =>
    this.all().map(person => ({
      person,
      decides: listed(
        this.apis()
          .filter(({ people }) =>
            people.some(({ contactId }) => contactId === person.id)
          )
          .map(({ label }) => label),
        sayOf(this.transloco)
      ),
      keys: person.apps.length,
    }))
  );
  others = (id: number): Contact[] =>
    this.all().filter(person => person.id !== id);
  savePerson(id: number, name: string, email: string, deputy: string): void {
    if (!name.trim()) return;
    const input: ContactInput & { name: string } = {
      name: name.trim(),
      email: email.trim() || null,
      deputyId: Number(deputy) || null,
    };
    this.run(
      `person:${id}`,
      id === NEW ? this.people.add(input) : this.people.change(id, input)
    );
  }
  removePerson({ id, name }: Contact): void {
    this.dialog
      .open(DfConfirmDialogComponent, {
        data: {
          title: 'deciders.page.person.removeTitle',
          message: 'deciders.page.person.removeMeans',
          confirm: 'deciders.page.person.remove',
          item: name,
          destructive: true,
        },
      })
      .afterClosed()
      .pipe(filter(Boolean), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.run(`person:${id}`, this.people.remove(id)));
  }

  // ---- shared ----

  open(form: string): void {
    this.wrong.set(null);
    this.told.set(null);
    this.form.set(form);
    setTimeout(() =>
      this.host.nativeElement
        .querySelector<HTMLElement>('form input, form select')
        ?.focus()
    );
  }
  close(): void {
    this.form.set('');
    this.wrong.set(null);
  }
  readonly back = rulesDoor();

  private run<T>(
    at: string,
    what: Observable<T>,
    done = '',
    params: Record<string, unknown> = {},
    then?: (value: T) => void
  ): void {
    if (this.busy()) return;
    this.busy.set(at);
    this.wrong.set(null);
    this.told.set(null);
    what
      .pipe(
        finalize(() => this.busy.set('')),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: value => {
          this.form.set('');
          if (done) {
            this.told.set({ at, text: this.t(`done.${done}`, params) });
          }
          then?.(value);
        },
        error: error =>
          this.wrong.set({ at, text: normalizeError(error).message }),
      });
  }

  private t = (key: string, params?: Record<string, unknown>): string =>
    this.transloco.translate(`deciders.page.${key}`, params);

  byIndex = (index: number): number => index;
  byService = (_: number, { service }: { service: string }) => service;
  byId = (_: number, { id }: { id: number }) => id;
  byPerson = (_: number, { person }: { person: Contact }) => person.id;
}
