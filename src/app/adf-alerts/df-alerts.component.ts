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
import { MatPaginatorModule } from '@angular/material/paginator';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import {
  MatSlideToggleChange,
  MatSlideToggleModule,
} from '@angular/material/slide-toggle';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import { Observable, forkJoin, of } from 'rxjs';
import { catchError, finalize, map, switchMap } from 'rxjs/operators';
import { DfConfirmDialogComponent } from '../shared/components/df-confirm-dialog/df-confirm-dialog.component';
import { DfDisclosureComponent } from '../shared/components/df-disclosure/df-disclosure.component';
import { DfErrorDetailComponent } from '../shared/components/df-error-detail/df-error-detail.component';
import { AppError, normalizeError } from '../shared/utilities/app-error';
import { silent, toastOff } from '../shared/utilities/http-contexts';
import { keepRowFocus } from '../shared/utilities/keep-row-focus';
import {
  ALERT_STATES,
  CHANNEL_TYPES,
  ChannelType,
  EventOption,
  Light,
  MORE_EVENTS,
  SentAlert,
  alertState,
  eventLabel,
  eventsMatching,
  reasonOf,
  subjectOf,
  tidyLabel,
} from './alert-text';

interface Channel {
  id: number;
  name: string;
  type: string;
  is_active: boolean;
  target: string;
}
interface Rule {
  id: number;
  name: string;
  event_pattern: string;
  channel: string;
  channel_id: number;
  severity: string;
  rate_limit_seconds: number;
  template_message: string;
  is_active: boolean;
}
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
  rules: number;
}
interface RuleView {
  rule: Rule;
  event: string;
  severity: string;
  limit: string;
  /** The channel cannot deliver, so neither can the rule. */
  blocked: boolean;
}
interface LogView {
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
  /** The channel without a URL that this one takes over from. */
  replaces: ChannelView | null;
  name: string;
  type: string;
  url: string;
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
  };
}

const API = '/_internal/alerts';
const PAGE_SIZE = 20;
const CUSTOM = '__custom__';
const DEFAULT_EVENT = 'system.role.*';
/** What the API returns as the target of a channel without a URL. */
const NO_TARGET = 'not configured';

const TYPES = new Map(CHANNEL_TYPES.map(t => [t.value, t]));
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
  readonly types = CHANNEL_TYPES;
  /** An empty field is only an error once it was filled in, or on submit. */
  readonly whenUsed: ErrorStateMatcher = {
    isErrorState: (control, form) =>
      !!control?.invalid &&
      (!!form?.submitted || (control.dirty && control.touched)),
  };
  readonly severities = Object.entries(SEVERITIES);
  readonly states = Object.entries(ALERT_STATES);
  readonly variables = [
    '{{event}}',
    '{{entity}}',
    '{{detail}}',
    '{{actor}}',
    '{{severity}}',
    '{{time}}',
  ].join(' ');

  loading = false;
  loaded = false;
  loadError: AppError | null = null;

  events: EventOption[] = [];
  /** What the pattern in the open rule covers. */
  covers = '';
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
  testResult: Record<number, { ok: boolean; text: string }> = {};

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
      channels: list<Channel>('channels'),
      rules: list<Rule>('rules'),
      log: list<LogRow>('log'),
    })
      .pipe(finalize(() => (this.loading = false)))
      .subscribe({
        next: data => {
          this.loaded = true;
          this.loadError = null;
          const listed = data.events.map(e => ({
            pattern: e.pattern,
            label: tidyLabel(e.label),
          }));
          this.events = [
            ...listed,
            ...MORE_EVENTS.filter(
              e => !listed.some(l => l.pattern === e.pattern)
            ),
          ];
          keepRowFocus(
            '.alerts__actions button:last-child',
            '.alerts__rules .alerts__head button'
          );
          this.show(data.channels, data.rules, data.log);
        },
        error: err => (this.loadError = normalizeError(err)),
      });
  }

  applyFilter(page = 0): void {
    const text = this.filterText.trim().toLowerCase();
    const lines: LogView[] = [];
    for (const l of this.log) {
      if (
        (this.filterStatus !== 'all' && l.row.status !== this.filterStatus) ||
        !`${l.event} ${l.row.event_name} ${l.subject}`
          .toLowerCase()
          .includes(text)
      ) {
        continue;
      }
      const last = lines[lines.length - 1];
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

  openChannel(replaces: ChannelView | null = null): void {
    this.channelError = null;
    this.channelDraft = {
      replaces,
      name: replaces?.channel.name ?? '',
      type: replaces?.channel.type ?? 'slack',
      url: '',
    };
    this.focus(replaces ? 'channelUrl' : 'channelName');
  }

  saveChannel(form: NgForm): void {
    const draft = this.channelDraft;
    if (!draft || this.saving || !this.valid(form)) {
      return;
    }
    const { replaces, name, type, url } = draft;
    this.saving = true;
    this.channelError = null;
    this.http
      .post<{ id: number }>(
        `${API}/channels`,
        { name, type, url },
        { context: toastOff() }
      )
      .pipe(
        // The API cannot change a channel, so setting one up means a new
        // channel that takes over its rules.
        switchMap(created =>
          replaces ? this.moveRules(replaces, created.id) : of(true)
        ),
        finalize(() => (this.saving = false))
      )
      .subscribe({
        next: moved => {
          this.channelDraft = null;
          this.refresh();
          if (!moved) {
            this.ruleError = `The new channel is saved, but not every rule uses it yet. Edit the rules that still send to a channel without a URL.`;
          }
        },
        error: err => (this.channelError = normalizeError(err).message),
      });
  }

  testChannel(c: Channel): void {
    this.testing[c.id] = true;
    delete this.testResult[c.id];
    this.http
      .post<{ status: string; code?: number; message?: string }>(
        `${API}/channels/${c.id}/test`,
        {},
        // The result is shown in the row.
        { context: toastOff() }
      )
      .pipe(finalize(() => (this.testing[c.id] = false)))
      .subscribe({
        next: res => {
          const reason = res.message ?? (res.code ? `HTTP ${res.code}` : '');
          this.testResult[c.id] =
            res.status === 'sent'
              ? { ok: true, text: 'Test sent' }
              : {
                  ok: false,
                  text: reason ? `Test failed: ${reason}` : 'Test failed',
                };
        },
        error: () =>
          (this.testResult[c.id] = {
            ok: false,
            text: 'The test could not be started',
          }),
      });
  }

  // ─── Rules ────────────────────────────────────────────────────────────

  openRule(rule: Rule | null = null): void {
    this.ruleError = null;
    if (rule) {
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
        },
      };
    } else {
      const channel = this.channels.find(c => c.ready) ?? this.channels[0];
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
    this.showCovered(draft.value.event_pattern);
  }

  showCovered(pattern: string): void {
    const names = eventsMatching(pattern, this.events);
    this.covers = names.length
      ? `Covers: ${names.join(', ')}`
      : 'Covers none of the events above';
  }

  typeOf(draft: ChannelDraft): ChannelType {
    return TYPES.get(draft.type) ?? CHANNEL_TYPES[CHANNEL_TYPES.length - 1];
  }

  /** This PagerDuty address needs a routing key in each message. */
  refusesText(draft: ChannelDraft): boolean {
    return /pagerduty\.com\/v2\/enqueue/i.test(draft.url);
  }

  saveRule(form: NgForm): void {
    const draft = this.ruleDraft;
    if (!draft || this.saving || !this.valid(form)) {
      return;
    }
    this.saving = true;
    this.ruleError = null;
    const context = toastOff();
    const request =
      draft.id === null
        ? this.http.post(`${API}/rules`, draft.value, { context })
        : this.http.put(`${API}/rules/${draft.id}`, draft.value, { context });
    request.pipe(finalize(() => (this.saving = false))).subscribe({
      next: () => {
        this.ruleDraft = null;
        this.refresh();
      },
      error: err => (this.ruleError = normalizeError(err).message),
    });
  }

  toggleRule(rule: Rule, event: MatSlideToggleChange): void {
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

  trackChannel = (_: number, c: ChannelView): number => c.channel.id;
  trackRule = (_: number, r: RuleView): number => r.rule.id;
  trackLog = (_: number, l: LogView): number => l.row.id;
  trackEvent = (_: number, e: EventOption): string => e.pattern;
  trackType = (_: number, t: ChannelType): string => t.value;
  trackEntry = (_: number, e: [string, unknown]): string => e[0];

  // ─── Internals ────────────────────────────────────────────────────────

  private show(channels: Channel[], rules: Rule[], log: LogRow[]): void {
    this.channels = channels.map(channel => {
      const used = rules.filter(r => r.channel_id === channel.id).length;
      const hasUrl = !!channel.target && channel.target !== NO_TARGET;
      const ready = hasUrl && channel.is_active;
      return {
        channel,
        type: TYPES.get(channel.type)?.label ?? channel.type,
        ready,
        light: ready ? 'ok' : used ? 'open' : 'idle',
        state: !hasUrl
          ? 'No webhook URL, nothing is sent'
          : channel.is_active
            ? channel.target
            : 'Off, nothing is sent',
        rules: used,
      };
    });
    const ready = new Set(
      this.channels.filter(c => c.ready).map(c => c.channel.id)
    );
    this.rules = rules.map(rule => ({
      rule,
      event: eventLabel(rule.event_pattern, this.events),
      severity: SEVERITIES[rule.severity] ?? rule.severity,
      limit: rule.rate_limit_seconds
        ? `1 per ${rule.rate_limit_seconds} s`
        : 'None',
      blocked: !ready.has(rule.channel_id),
    }));
    const waiting = new Set(rules.map(r => r.channel));
    this.allBlocked =
      this.rules.length && this.rules.every(r => r.blocked)
        ? waiting.size === 1
          ? rules[0].channel
          : 'a channel'
        : '';
    const names = new Map(channels.map(c => [c.id, c.name]));
    this.log = log.map(row => {
      const [state, light] = alertState(row.status);
      return {
        row,
        event: eventLabel(row.event_name, this.events),
        subject: subjectOf(row.payload_sent),
        channel: names.get(row.channel_id ?? 0) ?? '',
        light,
        state,
        reason: reasonOf(row),
        count: 1,
      };
    });
    this.applyFilter();
  }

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

function sameAlert(a: LogView, b: LogView): boolean {
  return (
    a.row.event_name === b.row.event_name &&
    a.row.channel_id === b.row.channel_id &&
    a.subject === b.subject &&
    a.state === b.state &&
    a.reason === b.reason
  );
}
