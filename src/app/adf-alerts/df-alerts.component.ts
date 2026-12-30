import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, ElementRef, OnInit, inject } from '@angular/core';
import { FormsModule, NgForm } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatPaginatorModule } from '@angular/material/paginator';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import {
  MatSlideToggleChange,
  MatSlideToggleModule,
} from '@angular/material/slide-toggle';
import { RouterLink } from '@angular/router';
import { healthDoor } from 'src/app/shared/shell/doors';
import { TranslocoPipe } from '@ngneat/transloco';
import { Observable, forkJoin, of } from 'rxjs';
import { catchError, finalize, map, switchMap } from 'rxjs/operators';
import { DfConfirmDialogComponent } from '../shared/components/df-confirm-dialog/df-confirm-dialog.component';
import { DfDisclosureComponent } from '../shared/components/df-disclosure/df-disclosure.component';
import { DfErrorDetailComponent } from '../shared/components/df-error-detail/df-error-detail.component';
import { DfUserDataService } from '../shared/services/df-user-data.service';
import {
  DfServerAddressService,
  originIn,
} from '../shared/access/df-server-address.service';
import { isLocalAddress } from '../shared/utilities/local-address';
import { inText, zoneText } from '../shared/calls/when';
import { parseDfDate } from '../shared/utilities/access-usage';
import { AppError, normalizeError } from '../shared/utilities/app-error';
import { silent, toastOff } from '../shared/utilities/http-contexts';
import { keepRowFocus } from '../shared/utilities/keep-row-focus';
import { paginatorWords } from '../shared/utilities/paginator-words';
import { filterUserServices } from '../shared/utilities/user-services';
import { URLS } from '../shared/constants/urls';
import {
  ALERT_STATES,
  CHANNEL_TYPES,
  ChannelType,
  EMAIL_TYPE,
  EventOption,
  Light,
  MORE_EVENTS,
  SentAlert,
  alertState,
  eventLabel,
  eventsMatching,
  inAnother,
  reasonOf,
  statusOf,
  subjectOf,
  tidyLabel,
} from './alert-text';
import {
  ALERTS_API as API,
  AlertChannel as Channel,
  AlertRule as Rule,
  AlertServer,
  DfAlertChannelsService,
  MailState,
  OFFERED,
  RuleConditions,
  TestResult,
  bestChannel,
  delivers,
  hereZone,
  isFailing,
  isReady,
  isSetUp,
  lateSince,
  mailLink,
  missingBasics,
} from './df-alert-channels.service';

interface LogRow extends SentAlert {
  id: number;
  channel_id: number | null;
}
interface ChannelView {
  channel: Channel;
  type: string;
  ready: boolean;
  light: Light;
  state: string;
  /** How the last delivery went, or that there was none. */
  last: string;
  failed: boolean;
  /** Where the mail server that was tried is set. */
  mailService: { id: number; label: string } | null;
  /** One that works, for the rules of one that does not. */
  other: { id: number; name: string } | null;
  rules: number;
}
/** One of the rules that need no form. */
interface ReadyRule extends Where {
  event: string;
  text: string;
  detail: string;
  /** Keys and APIs that have a rule of their own, while this one is off. */
  only: string;
  rule: Rule | null;
  /** On, and its channel can deliver. */
  on: boolean;
}
/** Where a rule goes, whether that arrives, and a channel that works. */
interface Where {
  channel: string;
  trouble: string;
  offer: { id: number; name: string } | null;
}
interface RuleView extends Where {
  rule: Rule;
  event: string;
  severity: string;
  limit: string;
  /** The channel cannot deliver, so neither can the rule. */
  blocked: boolean;
}
interface LogView {
  /** As it is shown and filtered. */
  status: string;
  row: LogRow;
  event: string;
  subject: string;
  channel: string;
  light: Light;
  state: string;
  reason: string;
  /** Like entries in a row share one line, under the newest time. */
  count: number;
}
interface ChannelDraft {
  /** The channel that is changed; null for a new one. */
  edits: Channel | null;
  /** Opened under the ready rules, which it then gets. */
  events: string[] | null;
  /** The channel without a URL that this one takes over from. */
  replaces: ChannelView | null;
  name: string;
  type: string;
  url: string;
  timezone: string;
}
interface RuleDraft {
  id: number | null;
  choice: string;
  /** Opens with the advanced fields when they are in use. */
  advanced: boolean;
  value: {
    name: string;
    event_pattern: string;
    channel_id: number | null;
    severity: string;
    rate_limit_seconds: number;
    template_message: string;
    is_active?: boolean;
    conditions?: RuleConditions;
  };
}

interface FailingAnswer {
  failing_now?: Array<{
    service: string;
    label?: string | null;
    since: string;
    /** Rules about this API, and those of them that found it failing. */
    rule_ids?: number[];
    known_for?: number[];
  }>;
}

const PAGE_SIZE = 20;
const CUSTOM = '__custom__';
const DEFAULT_EVENT = 'system.role.*';

const TYPES = new Map([EMAIL_TYPE, ...CHANNEL_TYPES].map(t => [t.value, t]));
/** Where the server speaks the language of the receiver. */
const PAGERDUTY_KEY: ChannelType = {
  value: 'pagerduty',
  label: 'PagerDuty',
  field: 'PagerDuty integration key',
  example: '32 letters and digits',
};
/** "Tell me when …" */
const READY: Record<string, string> = {
  'key.stopped_called': 'A stopped or replaced key is used',
  'key.refused_repeatedly': 'A key is refused again and again',
  'api.failing': 'An API fails',
  'key.changed': 'A key is stopped, started, replaced or deleted',
  'server.problem':
    'The server has a problem: database, cache, disk, scheduler',
};
const ALSO: Record<string, string> = {
  'api.failing': 'an API fails',
  'key.refused_repeatedly': 'a key is refused again and again',
  'key.stopped_called': 'any stopped or replaced key is used',
  'server.problem': 'the server has a problem',
};
const LIST = new Intl.ListFormat('en', { type: 'disjunction' });
const SEVERITIES: Record<string, string> = {
  info: 'Info',
  warning: 'Warning',
  critical: 'Critical',
};
/**
 * Alerts as one flow: where to send, what to watch, what was sent.
 */
@Component({
  selector: 'df-alerts',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatMenuModule,
    MatInputModule,
    MatPaginatorModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    MatSlideToggleModule,
    RouterLink,
    TranslocoPipe,
    DfDisclosureComponent,
    DfErrorDetailComponent,
  ],
  templateUrl: './df-alerts.component.html',
  styleUrls: ['./df-alerts.component.scss'],
})
export class DfAlertsComponent implements OnInit {
  private http = inject(HttpClient);
  private dialog = inject(MatDialog);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly CUSTOM = CUSTOM;
  types = CHANNEL_TYPES;
  private service = inject(DfAlertChannelsService);
  private addresses = inject(DfServerAddressService);
  private readonly myEmail = inject(DfUserDataService).userData?.email ?? '';
  /** An empty field is only an error once it was filled in, or on submit. */
  readonly whenUsed: ErrorStateMatcher = {
    isErrorState: (control, form) =>
      !!control?.invalid &&
      (!!form?.submitted || (control.dirty && control.touched)),
  };
  readonly severities = Object.entries(SEVERITIES);
  readonly states = Object.entries(ALERT_STATES);
  readonly zone = zoneText();
  variables = '';

  loading = false;
  loaded = false;
  loadError: AppError | null = null;

  events: EventOption[] = [];
  /** What the pattern in the open rule covers. */
  covers = '';
  /** Not sent by an older server, which has no e-mail channels. */
  mail: MailState | null = null;
  mailLink = mailLink(null);
  readonly healthDoor = healthDoor();
  server: AlertServer | null = null;
  zones: string[] = [];
  /** The server can change and delete channels. */
  canEdit = false;
  ready: ReadyRule[] = [];
  /** Where a rule goes that is turned on. */
  target: number | null = null;
  readyChannels: ChannelView[] = [];
  /** Asked before it is filled in: nobody knows whether mail arrives there. */
  email = '';
  readonly mine = this.myEmail;
  readyError: string | null = null;
  /** Offered once another alert works: what else to be told about. */
  also: { events: string[]; text: string } | null = null;
  /** APIs that fail right now, a sentence each. */
  failing: string[] = [];
  /** For the links in messages; what this page has where others can open it. */
  address = isLocalAddress() ? '' : window.location.origin;
  addressError = '';
  /** Since when nobody has checked the rules on calls and keys. */
  late = '';
  /** Keys and APIs a rule can be limited to. */
  names: Record<'app_id' | 'service_id', Array<[id: number, name: string]>> = {
    app_id: [],
    service_id: [],
  };
  channels: ChannelView[] = [];
  rules: RuleView[] = [];
  /** No rule can deliver: said once above the rules, not in each row. */
  allBlocked = '';
  log: LogView[] = [];
  shownLog: LogView[] = [];
  readonly pageSize = PAGE_SIZE;
  /** Entries after filtering and grouping, over all pages. */
  logCount = 0;
  logPage = 0;
  filterStatus = 'all';
  filterText = '';

  saving = false;
  channelDraft: ChannelDraft | null = null;
  channelError: string | null = null;
  ruleDraft: RuleDraft | null = null;
  ruleError: string | null = null;
  testing: Record<number, boolean> = {};
  testResult: Record<number, TestResult> = {};

  constructor() {
    paginatorWords();
  }

  ngOnInit(): void {
    this.refresh();
  }

  refresh(): void {
    this.loading = true;
    const list = <T>(name: string): Observable<T[]> =>
      this.http
        .get<{ resource?: T[] }>(`${API}/${name}`, { context: toastOff() })
        .pipe(map(r => r?.resource ?? []));
    forkJoin({
      // Only labels: without them the patterns are shown.
      events: this.http
        .get<{ resource?: EventOption[] }>(`${API}/events`, {
          context: silent(),
        })
        .pipe(
          map(r => r?.resource ?? []),
          catchError(() => of([]))
        ),
      channels: this.http.get<{
        resource?: Channel[];
        mail?: MailState;
        server?: AlertServer;
      }>(`${API}/channels`, { context: toastOff() }),
      rules: this.http.get<
        FailingAnswer & { resource?: Rule[]; checked_at?: string | null }
      >(`${API}/rules`, { context: toastOff() }),
      log: list<LogRow>('log'),
    })
      .pipe(finalize(() => (this.loading = false)))
      .subscribe({
        next: data => {
          this.loaded = true;
          this.loadError = null;
          const listed = data.events.map(e => ({
            ...e,
            label: tidyLabel(e.label),
          }));
          this.events = [
            ...listed.filter(e => !e.condition),
            ...MORE_EVENTS.filter(
              e => !listed.some(l => l.pattern === e.pattern)
            ),
            // Last: "Everything above" does not cover them.
            ...listed.filter(e => e.condition),
          ];
          const channels = data.channels?.resource ?? [];
          const rules = data.rules?.resource ?? [];
          this.mail = data.channels?.mail ?? null;
          this.server = data.channels?.server ?? null;
          this.variables = [
            ...['event', 'entity', 'detail', 'actor', 'severity', 'time'],
            ...(this.server ? ['label', 'local_time', 'instance'] : []),
          ]
            .map(name => `{{${name}}}`)
            .join(' ');
          this.mailLink = mailLink(this.mail);
          this.canEdit = !!this.mail;
          this.types = this.mail
            ? [
                EMAIL_TYPE,
                ...CHANNEL_TYPES.map(t =>
                  t.value === 'pagerduty' ? PAGERDUTY_KEY : t
                ),
              ]
            : CHANNEL_TYPES;
          const late = lateSince(data.rules?.checked_at);
          this.late =
            late && rules.some(r => r.is_active && r.conditions)
              ? inText(late)
              : '';
          this.loadNames(rules);
          keepRowFocus(
            '.alerts__actions button',
            '.alerts__rules .alerts__head button'
          );
          this.show(channels, rules, data.log);
          if (data.rules?.failing_now) this.readFailing(data.rules);
          else this.loadFailing();
        },
        error: err => (this.loadError = normalizeError(err)),
      });
  }

  /** What fails already, and whether this alert will tell about it. */
  private readFailing(answer: FailingAnswer | null): void {
    const rule = this.ready.find(r => r.event === 'api.failing');
    this.failing = (answer?.failing_now ?? []).map(api => {
      const at = parseDfDate(api.since);
      const told =
        !!rule?.on && !!api.rule_ids?.some(id => !api.known_for?.includes(id));
      return `${api.label || api.service} is down${
        at ? ` since ${inText(at)}` : ''
      }. ${
        told
          ? 'This alert covers it'
          : 'No message about that until it has answered once'
      }`;
    });
  }

  /** An older server says it only where an alert is turned on. */
  private loadFailing(): void {
    if (!this.ready.some(r => r.event === 'api.failing' && !r.on)) return;
    this.http
      .get<FailingAnswer>(`${API}/rules/presets`, { context: silent() })
      .pipe(catchError(() => of(null)))
      .subscribe(answer => this.readFailing(answer));
  }

  applyFilter(page = 0): void {
    const text = this.filterText.trim().toLowerCase();
    const lines: LogView[] = [];
    for (const l of this.log) {
      if (
        (this.filterStatus !== 'all' && l.status !== this.filterStatus) ||
        !`${l.event} ${l.row.event_name} ${l.subject}`
          .toLowerCase()
          .includes(text)
      ) {
        continue;
      }
      // What went wrong once more the same way needs no line of its own.
      const last =
        l.row.status === 'failed'
          ? lines.find(line => sameAlert(line, l))
          : lines[lines.length - 1];
      if (last && sameAlert(last, l)) {
        last.count++;
      } else {
        lines.push({ ...l });
      }
    }
    this.logCount = lines.length;
    this.logPage = page;
    this.shownLog = lines.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  }

  // ─── Channels ─────────────────────────────────────────────────────────

  openChannel(from: ChannelView | null = null, events?: string[]): void {
    this.channelError = null;
    const edits = this.canEdit ? (from?.channel ?? null) : null;
    // "Use another channel" was the answer to e-mail.
    const type =
      from?.channel.type ?? (this.mail?.ready && !events ? 'email' : 'slack');
    this.channelDraft = {
      edits,
      events: events ?? null,
      replaces: edits ? null : from,
      name: from?.channel.name ?? (type === 'email' ? EMAIL_TYPE.label : ''),
      type,
      url:
        edits?.recipients?.join(', ') ??
        (type === 'email' && !from ? this.reached() : ''),
      timezone: edits ? (edits.timezone ?? '') : hereZone(),
    };
    if (this.server && !this.zones.length) {
      this.zones = Intl.supportedValuesOf?.('timeZone') ?? [];
    }
    this.focus(from && !isSetUp(from.channel) ? 'channelUrl' : 'channelName');
  }

  onType(draft: ChannelDraft, type: string): void {
    draft.type = type;
    // Another type has another kind of address.
    draft.url =
      type === 'email'
        ? (draft.edits?.recipients?.join(', ') ?? this.reached())
        : '';
  }

  /** The address of this person, once a message has arrived there. */
  private reached(): string {
    const arrived = this.channels.some(
      ({ channel, failed }) =>
        !failed &&
        !!channel.last_delivered_at &&
        channel.recipients?.includes(this.myEmail)
    );
    return arrived ? this.myEmail : '';
  }

  /** Another channel in place of one that does not deliver; its rules move. */
  instead(from: ChannelView): void {
    this.openChannel();
    if (!this.channelDraft) return;
    this.channelDraft.replaces = from;
    if (from.channel.type === 'email') {
      Object.assign(this.channelDraft, { type: 'slack', name: '', url: '' });
    }
  }

  /** The same with a channel that is there already. */
  moveTo(from: ChannelView, id: number): void {
    if (this.saving) return;
    this.saving = true;
    this.moveRules(from, id)
      .pipe(finalize(() => (this.saving = false)))
      .subscribe(done => {
        if (!done) this.ruleError = 'Not every rule could be moved.';
        this.refresh();
      });
  }

  /** The list shows only a part of an address, so it is not in the form. */
  keepsUrl(draft: ChannelDraft): boolean {
    const { edits } = draft;
    return (
      !!edits &&
      edits.type === draft.type &&
      draft.type !== 'email' &&
      isSetUp(edits)
    );
  }

  patternFor({ type }: ChannelDraft): string {
    if (type === 'email') return '[^@]+@[^@]+';
    return this.canEdit && type === 'pagerduty'
      ? '\\s*[A-Za-z0-9]{32}\\s*'
      : '\\s*https?://\\S+\\s*';
  }

  wrongAddress({ type }: ChannelDraft): string {
    if (type === 'email') return 'Enter an e-mail address';
    return this.canEdit && type === 'pagerduty'
      ? 'Enter the integration key, 32 letters and digits'
      : 'Enter the full URL, starting with https://';
  }

  saveChannel(form: NgForm): void {
    const draft = this.channelDraft;
    if (!draft || this.saving || !this.valid(form)) {
      return;
    }
    const { replaces, edits, name, type, url, events } = draft;
    const field =
      type === 'email'
        ? 'recipients'
        : this.canEdit && type === 'pagerduty'
          ? 'routing_key'
          : 'url';
    // What is left out stays as it is.
    const body = {
      name,
      type,
      ...(url.trim() || !this.keepsUrl(draft) ? { [field]: url.trim() } : {}),
      ...(this.server && { timezone: draft.timezone.trim() }),
    };
    this.saving = true;
    this.channelError = null;
    const context = toastOff();
    (edits
      ? this.http.put<{ id: number }>(`${API}/channels/${edits.id}`, body, {
          context,
        })
      : this.http.post<{ id: number }>(`${API}/channels`, body, { context })
    )
      .pipe(
        // An older server cannot change a channel, so setting one up means a
        // new channel that takes over its rules.
        switchMap(({ id }) => {
          delete this.testResult[id];
          if (replaces) return this.moveRules(replaces, id);
          return events ? this.turnOnAll(id) : of(true);
        }),
        finalize(() => (this.saving = false))
      )
      .subscribe({
        next: done => {
          this.channelDraft = null;
          this.refresh();
          if (!done && replaces) {
            this.ruleError = `The new channel is saved, but not every rule uses it yet. Edit the rules that still send to a channel without a URL.`;
          }
        },
        error: err => (this.channelError = normalizeError(err).message),
      });
  }

  testChannel(c: Channel): void {
    if (this.testing[c.id]) return;
    this.testing[c.id] = true;
    delete this.testResult[c.id];
    this.service.test(c.id).subscribe(result => {
      this.testing[c.id] = false;
      // A failure is said by the channel itself, with what to do about it.
      if (result.ok || !c.state) this.testResult[c.id] = result;
      // The server noted it on the channel.
      this.refresh();
    });
  }

  removeChannel({ channel, rules }: ChannelView): void {
    this.dialog
      .open(DfConfirmDialogComponent, {
        data: {
          title: 'confirmDeleteItem',
          message: rules ? 'alerts.channelRules' : '',
          confirm: 'delete',
          destructive: true,
          item: channel.name,
        },
      })
      .afterClosed()
      .subscribe(confirmed => {
        if (!confirmed) return;
        this.http
          .delete(`${API}/channels/${channel.id}`, {
            // Only what the question named.
            params: rules ? { with_rules: true } : {},
          })
          .subscribe({
            next: () => this.refresh(),
            // The interceptor has said what went wrong.
            error: () => this.refresh(),
          });
      });
  }

  // ─── Ready rules ──────────────────────────────────────────────────────

  /** A channel for this address, all of these rules, and a test. */
  tellMe(form: NgForm): void {
    if (this.saving || !this.valid(form)) return;
    this.saving = true;
    this.readyError = null;
    this.service
      .createEmail(this.email.trim(), this.server)
      .pipe(
        switchMap(id =>
          this.turnOnAll(id).pipe(
            switchMap(() => this.service.test(id)),
            map(result => {
              if (result.ok || !this.server) this.testResult[id] = result;
            })
          )
        ),
        finalize(() => (this.saving = false))
      )
      .subscribe({
        next: () => this.refresh(),
        error: err => (this.readyError = normalizeError(err).message),
      });
  }

  /** The same without e-mail. */
  otherChannel(): void {
    this.openChannel(
      null,
      this.ready.map(r => r.event)
    );
  }

  /** The rule is on from now on, with a channel that delivers. */
  sendTo(rule: Rule, channel_id: number, event?: Event): void {
    if (this.saving) return;
    const row = (event?.target as HTMLElement | undefined)?.closest('tr, li');
    this.saving = true;
    this.readyError = null;
    this.http
      .put(
        `${API}/rules/${rule.id}`,
        { is_active: true, channel_id },
        { context: toastOff() }
      )
      .pipe(finalize(() => (this.saving = false)))
      .subscribe({
        next: () => {
          // The button goes; what it switched on is in the same row.
          row
            ?.querySelector<HTMLElement>('[role="switch"]')
            ?.focus({ preventScroll: true });
          this.refresh();
        },
        error: err => (this.readyError = normalizeError(err).message),
      });
  }

  saveAddress(): void {
    if (this.saving) return;
    const origin = originIn(this.address);
    if (!origin) {
      this.addressError = 'Enter an address that works on other computers';
      return;
    }
    this.saving = true;
    this.addresses
      .save(origin)
      .pipe(finalize(() => (this.saving = false)))
      .subscribe({
        next: () => this.refresh(),
        error: err => (this.addressError = normalizeError(err).message),
      });
  }

  toggleReady(row: ReadyRule, event: MatSlideToggleChange): void {
    const { rule } = row;
    const target = this.target;
    if (!rule && target === null) return;
    const context = toastOff();
    const save: Observable<unknown> = rule
      ? this.http.put(
          `${API}/rules/${rule.id}`,
          {
            is_active: event.checked,
            ...(event.checked && this.cannotSend(rule) && target !== null
              ? { channel_id: target }
              : {}),
          },
          { context }
        )
      : this.addReady(target as number, [row.event]);
    this.readyError = null;
    save.subscribe({
      next: saved => {
        if (saved === false) event.source.checked = row.on;
        this.refresh();
      },
      error: err => {
        event.source.checked = row.on;
        this.readyError = normalizeError(err).message;
      },
    });
  }

  private cannotSend(rule: Rule): boolean {
    return !this.readyChannels.some(c => c.channel.id === rule.channel_id);
  }

  /** A rule that waits for a channel moves to it; the others are made. */
  private turnOnAll(channel_id: number): Observable<boolean> {
    const waiting = this.ready.flatMap(({ rule }) => rule ?? []);
    const missing = this.ready.filter(r => !r.rule).map(r => r.event);
    return forkJoin([
      missing.length ? this.addReady(channel_id, missing) : of(true),
      ...waiting.map(({ id }) =>
        this.http
          .put(
            `${API}/rules/${id}`,
            { is_active: true, channel_id },
            { context: toastOff() }
          )
          .pipe(
            map(() => true),
            catchError(err => {
              this.readyError = normalizeError(err).message;
              return of(false);
            })
          )
      ),
    ]).pipe(map(done => done.every(Boolean)));
  }

  private addReady(channel_id: number, events: string[]): Observable<boolean> {
    return this.service.addReady(channel_id, events, this.limited).pipe(
      map(() => true),
      catchError(err => {
        // The channel is there; its switches show what is missing.
        this.readyError = normalizeError(err).message;
        return of(false);
      })
    );
  }

  // ─── Rules ────────────────────────────────────────────────────────────

  openRule(rule: Rule | null = null): void {
    this.ruleError = null;
    if (rule) {
      if (rule.conditions) this.loadNames();
      this.ruleDraft = {
        id: rule.id,
        choice: this.events.some(e => e.pattern === rule.event_pattern)
          ? rule.event_pattern
          : CUSTOM,
        advanced: rule.rate_limit_seconds > 0 || !!rule.template_message,
        value: {
          name: rule.name,
          event_pattern: rule.event_pattern,
          channel_id: rule.channel_id,
          severity: rule.severity,
          rate_limit_seconds: rule.rate_limit_seconds ?? 0,
          template_message: rule.template_message ?? '',
          is_active: rule.is_active,
          ...(rule.conditions
            ? { conditions: { app_id: 0, service_id: 0, ...rule.conditions } }
            : {}),
        },
      };
    } else {
      const channel =
        this.target !== null
          ? this.channels.find(c => c.channel.id === this.target)
          : this.channels[0];
      this.ruleDraft = {
        id: null,
        choice: DEFAULT_EVENT,
        advanced: false,
        value: {
          name: '',
          event_pattern: DEFAULT_EVENT,
          channel_id: channel?.channel.id ?? null,
          severity: 'info',
          rate_limit_seconds: 0,
          template_message: '',
        },
      };
    }
    this.showCovered(this.ruleDraft.value.event_pattern);
    this.focus('ruleName');
  }

  onEvent(draft: RuleDraft, choice: string): void {
    // A custom pattern starts from the choice before it.
    draft.choice = choice;
    if (choice !== CUSTOM) draft.value.event_pattern = choice;
    const { condition, defaults } = this.eventOf(draft) ?? {};
    draft.value.conditions = condition
      ? { app_id: 0, service_id: 0, ...defaults }
      : undefined;
    if (condition) this.loadNames();
    this.showCovered(draft.value.event_pattern);
  }

  /** The settings of what the open rule watches; none for an event. */
  eventOf({ choice }: RuleDraft): EventOption | undefined {
    return this.events.find(e => e.condition && e.pattern === choice);
  }

  showCovered(pattern: string): void {
    const names = eventsMatching(pattern, this.events);
    this.covers = names.length
      ? `Covers: ${names.join(', ')}`
      : 'Covers none of the events above';
  }

  typeOf(draft: ChannelDraft): ChannelType {
    return (
      this.types.find(t => t.value === draft.type) ??
      CHANNEL_TYPES[CHANNEL_TYPES.length - 1]
    );
  }

  /** This PagerDuty address needs a routing key in each message. */
  refusesText(draft: ChannelDraft): boolean {
    return !this.canEdit && /pagerduty\.com\/v2\/enqueue/i.test(draft.url);
  }

  saveRule(form: NgForm): void {
    const draft = this.ruleDraft;
    if (!draft || this.saving || !this.valid(form)) {
      return;
    }
    this.saving = true;
    this.ruleError = null;
    const context = toastOff();
    const { conditions, ...value } = draft.value;
    const body = conditions
      ? {
          ...value,
          // 0 stands for all of them.
          conditions: Object.fromEntries(
            Object.entries(conditions).filter(([, set]) => !!set)
          ),
        }
      : value;
    const request =
      draft.id === null
        ? this.http.post(`${API}/rules`, body, { context })
        : this.http.put(`${API}/rules/${draft.id}`, body, { context });
    request.pipe(finalize(() => (this.saving = false))).subscribe({
      next: () => {
        this.ruleDraft = null;
        this.refresh();
      },
      error: err => (this.ruleError = normalizeError(err).message),
    });
  }

  toggleRule({ rule, blocked }: RuleView, event: MatSlideToggleChange): void {
    // On is only what arrives somewhere.
    if (blocked && event.checked && this.target !== null) {
      this.sendTo(rule, this.target);
      return;
    }
    this.http
      .put(`${API}/rules/${rule.id}`, { is_active: event.checked })
      .subscribe({
        next: () => (rule.is_active = event.checked),
        // Not saved, so the switch goes back.
        error: () => (event.source.checked = rule.is_active),
      });
  }

  removeRule(rule: Rule): void {
    this.dialog
      .open(DfConfirmDialogComponent, {
        data: { title: 'confirm', message: 'confirmDelete', item: rule.name },
      })
      .afterClosed()
      .subscribe(confirmed => {
        if (confirmed) {
          this.http
            .delete(`${API}/rules/${rule.id}`)
            .subscribe(() => this.refresh());
        }
      });
  }

  trackReady = (_: number, r: ReadyRule): string => r.event;
  trackChannel = (_: number, c: ChannelView): number => c.channel.id;
  trackRule = (_: number, r: RuleView): number => r.rule.id;
  trackLog = (_: number, l: LogView): number => l.row.id;
  trackEvent = (_: number, e: EventOption): string => e.pattern;
  trackType = (_: number, t: ChannelType): string => t.value;
  trackEntry = (_: number, e: [string | number, unknown]): string | number =>
    e[0];

  // ─── Internals ────────────────────────────────────────────────────────

  private show(channels: Channel[], rules: Rule[], log: LogRow[]): void {
    this.channels = channels.map(channel => {
      const used = rules.filter(r => r.channel_id === channel.id).length;
      const hasUrl = isSetUp(channel);
      const ready = isReady(channel);
      // An older server does not keep how a test went.
      const ok = channel.last_ok ?? this.testResult[channel.id]?.ok ?? null;
      const at = parseDfDate(
        channel.state ? channel.last_delivered_at : channel.last_test_at
      );
      const failed = channel.state ? isFailing(channel) : ok === false;
      const since = parseDfDate(channel.failing_since);
      const other = channels.find(c => c.id !== channel.id && delivers(c));
      return {
        channel,
        type: TYPES.get(channel.type)?.label ?? channel.type,
        ready,
        light: ready
          ? failed
            ? 'open'
            : ok === null
              ? 'idle'
              : 'ok'
          : used
            ? 'open'
            : 'idle',
        last: !ready
          ? ''
          : failed
            ? [
                channel.last_error ?? 'The last message did not arrive.',
                since && `Nothing has arrived since ${inText(since)}.`,
              ]
                .filter(Boolean)
                .join(' ')
            : ok === null
              ? 'Not tested yet'
              : at
                ? `${channel.state ? 'Last message arrived' : 'Tested'} ${inText(at)}`
                : '',
        failed,
        mailService:
          failed && channel.last_server
            ? {
                id: channel.last_server.service_id,
                label: channel.last_server.label,
              }
            : null,
        other: failed && other ? { id: other.id, name: other.name } : null,
        state: !hasUrl
          ? channel.type === 'email'
            ? 'No address, nothing is sent'
            : 'No webhook URL, nothing is sent'
          : channel.is_active
            ? channel.target
            : 'Off, nothing is sent',
        rules: used,
      };
    });
    this.readyChannels = this.channels.filter(c => c.ready);
    const ready = new Set(this.readyChannels.map(c => c.channel.id));
    if (this.target === null || !ready.has(this.target)) {
      this.target = bestChannel(channels)?.id ?? null;
    }
    this.ready = this.events
      .filter(e => e.condition && READY[e.pattern])
      .map(e => this.readyRule(e, rules, channels, ready));
    const missing = missingBasics(channels, rules, OFFERED).filter(event =>
      this.ready.some(r => r.event === event)
    );
    this.also =
      missing.length &&
      this.target !== null &&
      rules.some(r => r.is_active && ready.has(r.channel_id))
        ? {
            events: missing,
            text: `Also when ${LIST.format(missing.map(e => ALSO[e]))}?`,
          }
        : null;
    this.limited = rules;
    this.nameLimited();
    const shown = new Set(this.ready.map(r => r.rule));
    const own = rules.filter(rule => !shown.has(rule));
    this.rules = own.map(rule => ({
      rule,
      event: [
        eventLabel(rule.event_pattern, this.events),
        this.settingsOf(rule),
      ]
        .filter(Boolean)
        .join(', '),
      severity: SEVERITIES[rule.severity] ?? rule.severity,
      limit: rule.rate_limit_seconds
        ? `1 per ${rule.rate_limit_seconds} s`
        : 'None',
      blocked: !ready.has(rule.channel_id),
      ...this.whereOf(rule, channels),
    }));
    const waiting = new Set(own.map(r => r.channel));
    this.allBlocked =
      this.target === null &&
      this.rules.length &&
      this.rules.every(r => r.blocked)
        ? waiting.size === 1
          ? own[0].channel
          : 'a channel'
        : '';
    const names = new Map(channels.map(c => [c.id, c.name]));
    const unset = new Set(
      channels.filter(c => !isSetUp(c)).map(({ id }) => id)
    );
    this.log = log.map(row => {
      const status = statusOf(row, unset.has(row.channel_id ?? 0));
      const [state, light] = inAnother(row)
        ? (['Not a message of its own', 'idle'] as const)
        : alertState(status);
      return {
        row,
        event: eventLabel(row.event_name, this.events),
        subject: subjectOf(row.payload_sent),
        channel: names.get(row.channel_id ?? 0) ?? '',
        light,
        state,
        reason: reasonOf(row, status),
        status,
        count: 1,
      };
    });
    this.applyFilter();
  }

  private limited: Rule[] = [];

  /** "On for Lending portal" */
  private nameLimited(): void {
    const working = new Set(this.readyChannels.map(c => c.channel.id));
    for (const row of this.ready) {
      const names = this.limited
        .filter(
          r =>
            r.event_pattern === row.event &&
            r.is_active &&
            working.has(r.channel_id)
        )
        .map(r => this.limitOf(r))
        .filter(Boolean);
      row.only =
        !row.on && names.length ? `On only for ${names.join(', ')}` : '';
    }
  }

  alsoTell(): void {
    if (!this.also || this.target === null || this.saving) return;
    this.saving = true;
    this.readyError = null;
    this.service
      .addReady(this.target, this.also.events, this.limited)
      .pipe(finalize(() => (this.saving = false)))
      .subscribe({
        next: () => this.refresh(),
        error: err => {
          this.readyError = normalizeError(err).message;
          this.refresh();
        },
      });
  }

  private readyRule(
    { pattern, defaults, asks_every }: EventOption,
    rules: Rule[],
    channels: Channel[],
    ready: Set<number>
  ): ReadyRule {
    const same = rules.filter(
      ({ event_pattern, conditions }) =>
        event_pattern === pattern &&
        !conditions?.app_id &&
        !conditions?.service_id
    );
    // The one that works, when there are several.
    const rule =
      same.find(r => r.is_active && ready.has(r.channel_id)) ??
      same.find(r => r.is_active) ??
      same[0] ??
      null;
    const on = !!rule?.is_active && ready.has(rule.channel_id);
    return {
      event: pattern,
      text: READY[pattern],
      detail: [
        howOften(pattern, rule?.conditions ?? defaults ?? {}),
        asks_every &&
          `or two failed checks in a row, one every ${asks_every} minutes`,
      ]
        .filter(Boolean)
        .join(', '),
      only: '',
      rule,
      on,
      ...(rule?.is_active
        ? this.whereOf(rule, channels)
        : { channel: '', trouble: '', offer: null }),
    };
  }

  private whereOf(rule: Rule, channels: Channel[]): Where {
    const to = channels.find(c => c.id === rule.channel_id);
    const nameOf = (channel: Channel) =>
      channel.type === 'email' && isSetUp(channel)
        ? channel.target
        : channel.name;
    const ok = to && (to.last_ok ?? this.testResult[to.id]?.ok);
    const trouble =
      !to || !isSetUp(to)
        ? 'not set up'
        : !to.is_active
          ? 'off'
          : (to.state ? isFailing(to) : ok === false)
            ? 'the last message did not arrive'
            : '';
    const best = bestChannel(channels);
    return {
      channel: to ? nameOf(to) : (rule.channel ?? ''),
      trouble,
      offer:
        trouble && best && best.id !== to?.id && !isFailing(best)
          ? { id: best.id, name: nameOf(best) }
          : null,
    };
  }

  /** "5 times in 10 minutes, Lending portal" */
  private settingsOf(rule: Rule): string {
    const { event_pattern, conditions } = rule;
    if (!conditions) return '';
    return [howOften(event_pattern, conditions), this.limitOf(rule)]
      .filter(Boolean)
      .join(', ');
  }

  /** The key or the API that a rule is about; empty for all. */
  private limitOf({ conditions }: Rule): string {
    const { app_id, service_id } = conditions ?? {};
    const only = (kind: 'app_id' | 'service_id', id: number, gone: string) =>
      this.names[kind].find(([known]) => known === id)?.[1] ??
      (this.exist && !this.exist.has(`${kind}/${id}`) ? gone : `#${id}`);
    if (app_id) return only('app_id', app_id, 'a deleted key');
    return service_id ? only('service_id', service_id, 'a deleted API') : '';
  }

  /** Read once somebody needs them: a rule that has one, or the form. */
  private loadNames(rules?: Rule[]): void {
    if (this.namesRead) return;
    if (
      rules &&
      !rules.some(r => r.conditions?.app_id || r.conditions?.service_id)
    ) {
      return;
    }
    this.namesRead = true;
    const list = <T>(url: string, fields: string) =>
      this.http
        .get<{ resource?: T[] }>(url, {
          params: { fields, sort: 'name', limit: 0 },
          context: silent(),
        })
        .pipe(
          map(r => r?.resource ?? []),
          catchError(() => {
            this.namesRead = false;
            return of<T[]>([]);
          })
        );
    forkJoin([
      list<{ id: number; name: string }>(URLS.APP, 'id,name'),
      list<{ id: number; name: string; label: string; type: string }>(
        URLS.SYSTEM_SERVICE,
        'id,name,label,type'
      ),
    ]).subscribe(([apps, services]) => {
      this.exist = this.namesRead
        ? new Set([
            ...apps.map(({ id }) => `app_id/${id}`),
            ...services.map(({ id }) => `service_id/${id}`),
          ])
        : null;
      this.names = {
        app_id: apps.map(({ id, name }) => [id, name]),
        service_id: filterUserServices(services).map(
          ({ id, name, label }) => [id, label || name] as [number, string]
        ),
      };
      this.nameLimited();
      for (const view of this.rules) {
        view.event = [
          eventLabel(view.rule.event_pattern, this.events),
          this.settingsOf(view.rule),
        ]
          .filter(Boolean)
          .join(', ');
      }
    });
  }
  private namesRead = false;
  /** Every key and API there is; null while that is not known. */
  private exist: Set<string> | null = null;

  private moveRules(from: ChannelView, id: number): Observable<boolean> {
    const rules = this.rules.filter(r => r.rule.channel_id === from.channel.id);
    if (!rules.length) {
      return of(true);
    }
    return forkJoin(
      rules.map(r =>
        this.http
          .put(
            `${API}/rules/${r.rule.id}`,
            { channel_id: id },
            { context: toastOff() }
          )
          .pipe(
            map(() => true),
            catchError(() => of(false))
          )
      )
    ).pipe(map(done => done.every(Boolean)));
  }

  /** Marks the missing fields and moves to the first one. */
  private valid(form: NgForm): boolean {
    if (form.valid) {
      return true;
    }
    form.control.markAllAsTouched();
    setTimeout(() =>
      this.host.nativeElement
        .querySelector<HTMLElement>('form .ng-invalid[name]')
        ?.focus()
    );
    return false;
  }

  private focus(name: string): void {
    setTimeout(() =>
      this.host.nativeElement
        .querySelector<HTMLElement>(`[name="${name}"]`)
        ?.focus()
    );
  }
}

/** What it takes for a rule to speak up. */
function howOften(event: string, { count, minutes }: RuleConditions): string {
  if (!count || !minutes) return '';
  return event === 'api.failing'
    ? `${count} server errors in ${minutes} minutes without an answered call`
    : `${count} times in ${minutes} minutes`;
}

function sameAlert(a: LogView, b: LogView): boolean {
  return (
    a.row.event_name === b.row.event_name &&
    a.row.channel_id === b.row.channel_id &&
    a.subject === b.subject &&
    a.state === b.state &&
    a.reason === b.reason
  );
}
