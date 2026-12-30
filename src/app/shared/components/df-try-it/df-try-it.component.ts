import {
  DfSearchPipe,
  DfSelectSearchComponent,
} from 'src/app/shared/components/df-select-search/df-select-search.component';
import {
  Component,
  DoCheck,
  ElementRef,
  EventEmitter,
  Input,
  NgZone,
  OnChanges,
  OnDestroy,
  OnInit,
  Output,
  SimpleChanges,
  inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { Clipboard } from '@angular/cdk/clipboard';
import {
  Subscription,
  catchError,
  concatMap,
  filter,
  firstValueFrom,
  from,
  map,
  of,
  switchMap,
  take,
  timer,
} from 'rxjs';
import { FormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { TranslocoModule } from '@ngneat/transloco';
import {
  Verb,
  mayCallSome,
  reaches,
  readersFirst,
} from 'src/app/shared/access/access-rule';
import { Caller } from 'src/app/shared/access/access.types';
import { DfAnswerCodesComponent } from 'src/app/shared/access/df-answer-codes.component';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { DfServerAddressComponent } from 'src/app/shared/access/df-server-address.component';
import { DfServerAddressService } from 'src/app/shared/access/df-server-address.service';

import { DfBadgeComponent } from '../df-badge/df-badge.component';
import { DfFilterBuilderComponent } from '../df-filter-builder/df-filter-builder.component';
import { DfCodeTextDirective } from './df-code-text.directive';
import { consoleMark } from 'src/app/shared/calls/console-mark';
import { noteOwnCall } from 'src/app/shared/live/own-calls';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { BASE_URL } from 'src/app/shared/constants/urls';
import {
  API_KEY_HEADER,
  SESSION_TOKEN_HEADER,
} from 'src/app/shared/constants/http-headers';
import { DfFoundNothingComponent } from 'src/app/shared/calls/df-found-nothing.component';
import {
  isEmptyAnswer,
  saidByAnswer,
} from 'src/app/shared/calls/found-nothing';
import { DfCallsService } from 'src/app/shared/calls/df-calls.service';
import type { NoRows } from 'src/app/shared/calls/calls.types';
import { maskSecretsIn } from 'src/app/shared/utilities/mask';
import { toastOff } from 'src/app/shared/utilities/http-contexts';
import { DfPaidReadsService } from 'src/app/shared/live/paid-reads.service';
import { asksDatabase } from 'src/app/shared/interceptors/paid-reads.interceptor';

export type TryItMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** A query parameter or header the API documents for an operation. */
export interface TryItParameter {
  name: string;
  location: string;
  type: string;
  required: boolean;
  description: string;
  options?: string[];
}

/** The server takes it for all relations of a table. */
const EVERY_RELATION = '*';

/** One query-param or header row. A documented row (`doc`) joins the call once
 *  it has a value; a row someone added by hand joins it once it has a name. */
export interface TryItKeyValue {
  key: string;
  value: string;
  enabled: boolean;
  doc?: TryItParameter;
}

/** The identity a request is fired under. `session` is the current admin;
 *  every other identity is a real API key (bound to a role), so switching to
 *  it re-fires the exact request under that role's RBAC scope. */
export interface TryItIdentity {
  id: string;
  label: string;
  /** `other`: a key that somebody types in. */
  type: 'session' | 'key' | 'other';
  apiKey?: string;
  roleName?: string;
  roleId?: number;
  /** The key behind it, with what its role allows. */
  caller?: Caller;
  /** Privileged app key (admin / api_docs / file_manager, no bound role) that
   *  the server refuses without the admin JWT. When true the request rides the
   *  session/HttpClient path so the token is attached and it does not 400. */
  requiresSession?: boolean;
}

/** Emitted after every send so a host (e.g. a Recent Requests tab) can log it. */
export interface TryItResult {
  method: string;
  url: string;
  status: number;
  ok: boolean;
  durationMs: number;
  sizeBytes: number;
  identity: string;
}

interface TryItResponseView {
  status: number;
  statusText: string;
  ok: boolean;
  durationMs: number;
  sizeBytes: number;
  isJson: boolean;
  bodyPretty: string;
  bodyRaw: string;
}

/** The list of calls has a call a moment after its answer. */
const LOOK_AFTER_MS = [600, 2000];
const TRACE_HEADER = 'X-DreamFactory-Trace-Id';

/** The choice "Another key". */
const OTHER = 'other';
/** Stands in for the session in code that leaves this page. */
const TOKEN_PLACEHOLDER = 'YOUR_SESSION_TOKEN';
/** What a method does, for "may not ..."; keys of `tryIt.refused`. */
const DEEDS: Record<TryItMethod, string> = {
  GET: 'read',
  POST: 'add',
  PUT: 'change',
  PATCH: 'change',
  DELETE: 'delete',
};

/**
 * The request console: the call on the left, its code and response on the
 * right. It sends live HTTP to this instance as the session or as an API key
 * (= its role's scope), and writes the curl / Python / JS / MCP code from the
 * request it would send. A host that owns the URL passes `hideRequestLine`
 * and projects its own line into `[tryItRequest]`.
 */
@Component({
  selector: 'df-try-it',
  standalone: true,
  templateUrl: './df-try-it.component.html',
  styleUrls: ['./df-try-it.component.scss'],
  imports: [
    DfAnswerCodesComponent,
    DfSelectSearchComponent,
    DfSearchPipe,
    CommonModule,
    FormsModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatButtonModule,
    MatIconModule,
    MatButtonToggleModule,
    MatProgressSpinnerModule,
    RouterLink,
    TranslocoModule,
    DfBadgeComponent,
    DfCodeTextDirective,
    DfFilterBuilderComponent,
    DfFoundNothingComponent,
    DfServerAddressComponent,
  ],
})
export class DfTryItComponent implements OnInit, OnChanges, DoCheck, OnDestroy {
  /** HTTP verb. */
  @Input() method: TryItMethod = 'GET';
  /** When true the console drops its own method + path request line: the host
   *  (API docs request builder) owns the URL, so the console renders only the
   *  value editors, Send, response, and export. */
  @Input() hideRequestLine = false;
  /** Path appended to `baseUrl`, e.g. `/_table/employees`. */
  @Input() path = '';
  /** Service base, e.g. `/api/v2/mysql`. Falls back to the instance API root. */
  @Input() baseUrl = '';
  /** Optional API key. When set it seeds the auth header; otherwise the current
   *  session token is used. */
  @Input() apiKey?: string;
  /** Optional service name; when provided the identity switcher lists the keys
   *  scoped to it (and, resolvable via role, their read-only status). */
  @Input() serviceName?: string;
  /** Initial request body (string or object). */
  @Input() set body(value: string | object | undefined) {
    const next =
      value == null
        ? ''
        : typeof value === 'string'
          ? value
          : JSON.stringify(value, null, 2);
    // A sample that arrives late never overwrites what someone typed.
    if (this.bodyText === this.sampleBody) {
      this.bodyText = next;
    }
    this.sampleBody = next;
  }
  private sampleBody = '';
  /** What the chosen operation documents. A new array starts a new call: rows,
   *  body and response are reset, headers added by hand stay. */
  @Input() parameters: TryItParameter[] = [];
  /** Columns for the visual filter; null hides it. */
  @Input() filterFields: string[] | null = null;
  /** What `related` can ask for; null where that is not known. */
  @Input() set relations(names: string[] | null) {
    this.relationOptions = !names?.length
      ? null
      : names.length > 1
        ? [...names, EVERY_RELATION]
        : names;
    this.noRelations = names?.length === 0;
  }
  relationOptions: string[] | null = null;
  noRelations = false;
  /** Emits after each send. Feeds a host-owned request log. */
  @Output() sent = new EventEmitter<TryItResult>();
  /** The key the call is sent with; null as this person or as another key. */
  @Output() sendsAs = new EventEmitter<Caller | null>();

  readonly methods: TryItMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

  params: TryItKeyValue[] = [];
  headers: TryItKeyValue[] = [];
  bodyText = '';
  /** Documented rows shown before "Show more". */
  readonly fold = 6;
  showAll = false;
  filterOpen = false;

  identities: TryItIdentity[] = [];
  selectedIdentityId = 'session';
  /** Typed in for "Another key". */
  otherKey = '';
  private told?: Caller | null;

  viewMode: 'pretty' | 'raw' = 'pretty';
  snippetLang: 'curl' | 'python' | 'js' | 'mcp' = 'curl';

  loading = false;
  response: TryItResponseView | null = null;
  /** Why nothing was sent or received: a `tryIt.*` key. */
  errorKey: 'missing' | 'missingKey' | 'unreachable' | null = null;
  missing = '';
  copied: 'code' | 'response' | null = null;

  /** Columns the session got from this very call and the key did not. */
  deniedFields: string[] = [];
  private baseline: { call: string; fields: string[] } | null = null;
  /** Covered columns that kept records away from this answer. */
  noRows: NoRows | null = null;
  private why?: Subscription;
  private calls = inject(DfCallsService);
  /** The request the response on screen belongs to. */
  private sentCall = '';
  /** Chosen or used: from then on the identity stays until someone changes it. */
  private identityByHand = false;
  private keys?: Subscription;
  private paid = inject(DfPaidReadsService);

  constructor(
    private http: HttpClient,
    private userData: DfUserDataService,
    private zone: NgZone,
    private host: ElementRef<HTMLElement>,
    private callers: DfCallersService,
    private clipboard: Clipboard,
    private server: DfServerAddressService
  ) {}

  ngOnInit(): void {
    this.identities = [
      { id: 'session', label: '', type: 'session' },
      { id: OTHER, label: '', type: 'other' },
    ];
    if (this.apiKey) {
      this.identities.push({
        id: this.apiKey,
        label: 'Provided key',
        type: 'key',
        apiKey: this.apiKey,
      });
      this.selectedIdentityId = this.apiKey;
      this.identityByHand = true;
    }
    this.loadIdentities();
  }

  ngOnDestroy(): void {
    this.keys?.unsubscribe();
    this.why?.unsubscribe();
  }

  /** An answer never stands beside a call it does not belong to. */
  ngDoCheck(): void {
    const caller = this.selectedIdentity?.caller ?? null;
    if (caller !== this.told) {
      this.told = caller;
      // After this pass: the page around may have drawn its list already.
      Promise.resolve().then(() => this.sendsAs.emit(caller));
    }
    if (
      (this.response || this.errorKey === 'unreachable') &&
      this.sentCall !== this.callAs
    ) {
      this.response = null;
      this.errorKey = null;
      this.deniedFields = [];
      this.forgetWhy();
    }
  }

  /** The request without who sends it; the session token may be renewed. */
  private get call(): string {
    const custom = this.headers.filter(h => this.isSent(h));
    return JSON.stringify([
      this.method,
      this.requestUrl,
      this.methodHasBody ? this.bodyText : '',
      custom.map(h => [h.key, h.value]),
    ]);
  }

  private get callAs(): string {
    return `${this.selectedIdentityId} ${this.otherKey} ${this.call}`;
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['parameters']) {
      this.startCall();
    }
    if (changes['serviceName'] && !changes['serviceName'].firstChange) {
      this.identityByHand = false;
      this.loadIdentities();
    }
    this.suggestIdentity();
  }

  private startCall(): void {
    const row = (doc: TryItParameter): TryItKeyValue => ({
      key: doc.name,
      // A first look at a table does not need every record.
      value: doc.name === 'limit' && this.method === 'GET' ? '10' : '',
      enabled: true,
      doc,
    });
    this.params = this.parameters.filter(p => p.location === 'query').map(row);
    this.headers = [
      ...this.parameters.filter(p => p.location === 'header').map(row),
      ...this.headers.filter(h => !h.doc),
    ];
    this.bodyText = this.sampleBody;
    this.showAll = false;
    this.filterOpen = false;
    this.response = null;
    this.errorKey = null;
    this.deniedFields = [];
    this.forgetWhy();
  }

  /** The table changed under a filter that names its columns. */
  clearFilter(): void {
    this.params
      .filter(p => p.key === 'filter' || p.key === 'related')
      .forEach(row => (row.value = ''));
    this.filterOpen = false;
  }

  get foldedCount(): number {
    return this.params.reduce(
      (n, p, i) => n + (this.isFolded(p, i) ? 1 : 0),
      0
    );
  }

  isFolded(p: TryItKeyValue, index: number): boolean {
    return (
      !this.showAll &&
      !!p.doc &&
      index >= this.fold &&
      !p.doc.required &&
      !p.value
    );
  }

  get bodyRows(): number {
    return Math.min(16, Math.max(6, this.bodyText.split('\n').length));
  }

  // ---- identity resolution ------------------------------------------------

  /** Without the list the console still sends as the session. */
  private loadIdentities(): void {
    this.keys?.unsubscribe();
    this.keys = this.callers
      .all()
      .pipe(take(1))
      .subscribe({
        next: callers => this.buildIdentities(callers),
        error: () => undefined,
      });
  }

  /** The keys of this instance; those that reach this API come first. */
  private buildIdentities(callers: Caller[]): void {
    const fixed = this.identities.filter(
      i =>
        i.type === 'session' || (i.type === 'key' && i.apiKey === this.apiKey)
    );
    const other = this.identities.filter(i => i.type === 'other');
    const keys = callers
      .filter(c => c.active && c.apiKey && c.apiKey !== this.apiKey)
      .map(
        (caller): TryItIdentity => ({
          id: caller.apiKey,
          label: caller.name,
          type: 'key',
          apiKey: caller.apiKey,
          roleName: caller.roleName ?? undefined,
          roleId: caller.roleId ?? undefined,
          caller,
          // Keys without a role work together with a session.
          requiresSession: caller.roleId == null,
        })
      );
    const rank = (i: TryItIdentity) =>
      i.requiresSession
        ? 2
        : reaches(i.caller?.rows ?? [], this.serviceName ?? '')
          ? 0
          : 1;
    keys.sort((a, b) => rank(a) - rank(b));
    this.identities = [...fixed, ...keys, ...other];
    if (!this.identities.some(i => i.id === this.selectedIdentityId)) {
      this.selectedIdentityId = 'session';
      this.identityByHand = false;
    }
    this.suggestIdentity();
  }

  /** True, false, or null where only the server knows. */
  mayCall({ caller, requiresSession }: TryItIdentity): boolean | null {
    if (
      !caller ||
      requiresSession ||
      caller.accessKnown === false ||
      !this.serviceName
    ) {
      return null;
    }
    const path = this.path.replace(/^\/+/, '');
    return (
      caller.active &&
      caller.roleActive &&
      // As long as no table is chosen: whether there is one it may do it to.
      mayCallSome(
        caller.rows,
        this.serviceName,
        this.method as Verb,
        safeDecode(path)
      )
    );
  }

  /**
   * People come to see what a key gets, so the first identity is a key that may
   * make this call and only reads: one that changes data is a choice of its
   * own. Without one it is the session. A key stays, also for a call
   * it may not make: data nobody asked for as this person would look like the
   * key's.
   */
  private suggestIdentity(): void {
    if (this.identityByHand || this.loading) {
      return;
    }
    if (this.selectedIdentity?.type === 'key') {
      return;
    }
    const keys = this.identities
      .filter(i => i.type === 'key' && i.caller && this.mayCall(i))
      .map(i => i.caller as Caller);
    this.selectedIdentityId =
      readersFirst(keys, this.serviceName ?? '')[0]?.apiKey ?? 'session';
  }

  get selectedIdentity(): TryItIdentity {
    return (
      this.identities.find(i => i.id === this.selectedIdentityId) ??
      this.identities[0]
    );
  }

  onIdentityChange(): void {
    this.identityByHand = true;
  }

  // ---- request construction ----------------------------------------------

  private get effectiveBaseUrl(): string {
    if (this.baseUrl) {
      return this.baseUrl.replace(/\/+$/, '');
    }
    const svc = this.serviceName ? `/${this.serviceName}` : '';
    return `${window.location.origin}${BASE_URL}${svc}`;
  }

  private buildQuery(): string {
    const pairs = this.params
      .filter(p => this.isSent(p))
      .map(
        p =>
          // Single quotes are encoded too, so the command can be pasted as it is.
          `${encodeURIComponent(p.key.trim())}=${encodeURIComponent(
            p.value
          ).replace(/'/g, '%27')}`
      );
    return pairs.length ? `?${pairs.join('&')}` : '';
  }

  private isSent(row: TryItKeyValue): boolean {
    return row.enabled && !!row.key.trim() && (!row.doc || row.value !== '');
  }

  /** The exact URL the request will hit (used by send AND the snippets). */
  get requestUrl(): string {
    const base = this.effectiveBaseUrl;
    const path = this.path.startsWith('/') ? this.path : `/${this.path}`;
    return `${base}${this.path ? path : ''}${this.buildQuery()}`;
  }

  /** Auth + custom headers as a plain map, so send and the snippets agree. */
  get requestHeaders(): Record<string, string> {
    const out: Record<string, string> = {
      Accept: 'application/json',
    };
    if (this.methodHasBody) {
      out['Content-Type'] = 'application/json';
    }
    const identity = this.selectedIdentity;
    const token = this.userData.token;
    if (identity?.type === 'other') {
      out[API_KEY_HEADER] = this.otherKey.trim() || 'YOUR_API_KEY';
    } else if (identity?.type === 'key' && identity.apiKey) {
      out[API_KEY_HEADER] = identity.apiKey;
      // Privileged app keys additionally need the admin JWT.
      if (identity.requiresSession && token) {
        out[SESSION_TOKEN_HEADER] = token;
      }
    } else if (token) {
      out[SESSION_TOKEN_HEADER] = token;
    }
    this.headers
      .filter(h => this.isSent(h))
      .forEach(h => (out[h.key.trim()] = h.value));
    return out;
  }

  get methodHasBody(): boolean {
    return (
      this.method === 'POST' || this.method === 'PUT' || this.method === 'PATCH'
    );
  }

  addParam(): void {
    this.params.push({ key: '', value: '', enabled: true });
    this.focusLastRow();
  }

  removeParam(index: number): void {
    this.params.splice(index, 1);
  }

  addHeader(): void {
    this.headers.push({ key: '', value: '', enabled: true });
    this.focusLastRow();
  }

  removeHeader(index: number): void {
    this.headers.splice(index, 1);
  }

  private focusLastRow(): void {
    setTimeout(() => {
      const keys =
        this.host.nativeElement.querySelectorAll<HTMLElement>('.try-it__key');
      const empty = Array.from(keys).filter(
        k => !(k as HTMLInputElement).value
      );
      empty[empty.length - 1]?.focus();
    });
  }

  // ---- send ---------------------------------------------------------------

  send(): void {
    if (this.loading) {
      return;
    }
    // A path that still holds {placeholders} cannot be called.
    this.missing = Array.from(this.path.matchAll(/\{([^}]+)\}/g))
      .map(m => m[1].replace(/_/g, ' '))
      .join(', ');
    if (this.missing) {
      this.errorKey = 'missing';
      this.host.nativeElement
        .querySelector<HTMLElement>('[data-missing]')
        ?.focus();
      return;
    }
    if (this.selectedIdentity?.type === 'other' && !this.otherKey.trim()) {
      this.errorKey = 'missingKey';
      this.host.nativeElement
        .querySelector<HTMLElement>('[data-testid="try-it-other-key"]')
        ?.focus();
      return;
    }
    const service = asksDatabase(
      this.method,
      this.requestUrl.replace(/^https?:\/\/[^/]+/, '')
    );
    this.paid
      .ask(service ? [service] : [])
      .subscribe(may => may && this.sendNow());
  }

  private sendNow(): void {
    this.loading = true;
    this.errorKey = null;
    this.deniedFields = [];
    this.forgetWhy();
    this.identityByHand = true;
    this.sentCall = this.callAs;
    const call = this.call;

    const identity = this.selectedIdentity;
    const started = performance.now();

    // A SCOPED API key (bound to a role) must fire OUTSIDE Angular's HttpClient.
    // The session-token interceptor force-injects the admin API key AND the
    // admin session token onto every /api request, so an HttpClient call would
    // run as the admin no matter which identity is picked — the switcher would
    // be theater. A raw fetch with credentials:'omit' carrying only the
    // selected key's header is the true, unprivileged request: a read-only role
    // really does 403 on DELETE, and the response panel shows the real
    // boundary. Privileged app keys (requiresSession) are the exception — the
    // server rejects them without the admin JWT, so they take the session path.
    if (
      identity?.type === 'other' ||
      (identity?.type === 'key' && identity.apiKey && !identity.requiresSession)
    ) {
      void this.sendAsKey(started, call);
      return;
    }
    this.sendAsSession(started, call);
  }

  /** Admin path: HttpClient, interceptors attach the session token + admin key
   *  as usual. This is the normal, fully-privileged send. */
  private sendAsSession(started: number, call: string): void {
    const url = this.requestUrl;
    const headers = this.requestHeaders;
    const outBody =
      this.methodHasBody && this.bodyText.trim() ? this.bodyText : undefined;

    consoleMark()
      .pipe(
        switchMap(mark =>
          this.http.request(this.method, url, {
            headers: { ...mark, ...headers },
            body: outBody,
            observe: 'response',
            responseType: 'text',
            // The response panel shows the failure; a toast would repeat it.
            context: toastOff(),
          })
        )
      )
      .subscribe({
        next: res => {
          this.applyResult(
            res.status,
            res.statusText,
            true,
            res.body ?? '',
            started,
            call
          );
          this.askWhy(res.headers, res.body ?? '');
        },
        error: (err: HttpErrorResponse) => this.handleError(err, started),
      });
  }

  /** Scoped-identity path: a raw fetch that bypasses every interceptor. Only
   *  the selected key's `X-DreamFactory-API-Key` header is sent, and
   *  credentials:'omit' strips the admin session cookie, so the DreamFactory
   *  RBAC layer resolves the request purely from that key's role. */
  private async sendAsKey(started: number, call: string): Promise<void> {
    const keyId = this.selectedIdentity?.caller?.keyId;
    const url = this.requestUrl;
    const headers = this.requestHeaders; // key header, no session token
    const outBody =
      this.methodHasBody && this.bodyText.trim() ? this.bodyText : undefined;

    try {
      const res = await fetch(url, {
        method: this.method,
        headers: { ...(await firstValueFrom(consoleMark())), ...headers },
        body: outBody,
        credentials: 'omit',
      });
      const raw = await res.text();
      if (keyId) {
        noteOwnCall(
          keyId,
          res.status,
          this.selectedIdentity?.caller?.neverUsed
        );
      }
      this.zone.run(() => {
        this.applyResult(
          res.status,
          res.statusText,
          res.ok,
          raw,
          started,
          call
        );
        if (res.ok) this.askWhy(res.headers, raw);
      });
    } catch {
      this.zone.run(() => {
        const durationMs = Math.round(performance.now() - started);
        this.showUnreachable(this.toView(0, 'Error', false, durationMs, ''));
      });
    }
  }

  /** Shared result handler for both the HttpClient and fetch paths. */
  private applyResult(
    status: number,
    statusText: string,
    ok: boolean,
    raw: string,
    started: number,
    call: string
  ): void {
    const durationMs = Math.round(performance.now() - started);
    const view = this.toView(status, statusText, ok, durationMs, raw);
    this.compareFields(raw, view.ok, call);
    this.showResponse(view);
  }

  private forgetWhy(): void {
    this.why?.unsubscribe();
    this.noRows = null;
  }

  /** Why nothing came, or no linked records. The answer names a filter; the
   *  rest is only in the list of calls, which has it a moment later. */
  private askWhy(headers: Pick<Headers, 'get'>, raw: string): void {
    if (this.method !== 'GET') return;
    const empty = isEmptyAnswer(parsed(raw));
    this.noRows = saidByAnswer(headers, empty);
    const traceId = headers.get(TRACE_HEADER);
    const query = this.requestUrl.split('?')[1] ?? '';
    const asked = new URLSearchParams(query);
    const mayHaveMore =
      /\/_table\/[^/]/.test(this.requestUrl) &&
      ((empty && (asked.has('filter') || asked.has('ids'))) ||
        asked.has('related'));
    if (this.noRows || !traceId || !mayHaveMore) return;
    this.why = from(LOOK_AFTER_MS)
      .pipe(
        concatMap(ms => timer(ms)),
        concatMap(() =>
          this.calls.calls({ traceId, limit: 1 }).pipe(
            map(page => (page ? page.rows[0] : null)),
            catchError(() => of(null))
          )
        ),
        // Not there yet: once more. Null: there is no such list here.
        filter(call => call !== undefined),
        take(1)
      )
      .subscribe(call => (this.noRows = call?.noRows ?? null));
  }

  private showResponse(view: TryItResponseView): void {
    this.response = view;
    this.loading = false;
    this.emitResult(view);
    // Stacked on narrow screens, the response starts below the fold.
    setTimeout(() => {
      const el =
        this.host.nativeElement.querySelector<HTMLElement>('.try-it__response');
      if (el && el.getBoundingClientRect().top > window.innerHeight - 120) {
        el.scrollIntoView?.({ block: 'start' });
      }
    });
  }

  private showUnreachable(view: TryItResponseView): void {
    this.response = null;
    this.loading = false;
    this.errorKey = 'unreachable';
    this.emitResult(view);
  }

  private handleError(err: HttpErrorResponse, started: number): void {
    const durationMs = Math.round(performance.now() - started);
    // HttpClient with responseType:'text' delivers the error body as a string.
    const raw =
      typeof err.error === 'string'
        ? err.error
        : err.error != null
          ? JSON.stringify(err.error)
          : err.message;
    const status = err.status || 0;
    const view = this.toView(
      status,
      err.statusText || 'Error',
      false,
      durationMs,
      raw
    );
    if (status === 0) {
      this.showUnreachable(view);
    } else {
      this.showResponse(view);
    }
  }

  private toView(
    status: number,
    statusText: string,
    ok: boolean,
    durationMs: number,
    raw: string
  ): TryItResponseView {
    let pretty = raw;
    let isJson = false;
    try {
      pretty = JSON.stringify(JSON.parse(raw), null, 2);
      isJson = true;
    } catch {
      isJson = false;
    }
    const sizeBytes = new Blob([raw]).size;
    return {
      status,
      statusText,
      ok: ok && status >= 200 && status < 300,
      durationMs,
      sizeBytes,
      isJson,
      bodyPretty: pretty,
      bodyRaw: raw,
    };
  }

  private emitResult(view: TryItResponseView): void {
    this.sent.emit({
      method: this.method,
      url: this.requestUrl,
      status: view.status,
      ok: view.ok,
      durationMs: view.durationMs,
      sizeBytes: view.sizeBytes,
      identity: this.selectedIdentity?.label || 'Session',
    });
  }

  // ---- field-level denial (provable scope) --------------------------------

  /** Only the same call by both says anything: another table has other columns,
   *  and a refusal has none. */
  private compareFields(raw: string, ok: boolean, call: string): void {
    this.deniedFields = [];
    if (!ok || this.method !== 'GET') {
      return;
    }
    const fields = this.extractFields(raw);
    if (this.selectedIdentity?.type === 'session') {
      this.baseline = { call, fields };
      return;
    }
    // Without rows there is nothing to compare.
    if (fields.length && this.baseline?.call === call) {
      const seen = new Set(fields);
      this.deniedFields = this.baseline.fields.filter(f => !seen.has(f));
    }
  }

  private extractFields(raw: string): string[] {
    try {
      const parsed = JSON.parse(raw);
      const records = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.resource)
          ? parsed.resource
          : [parsed];
      const set = new Set<string>();
      records
        .filter((r: unknown) => r && typeof r === 'object')
        .forEach((r: object) => Object.keys(r).forEach(k => set.add(k)));
      return [...set];
    } catch {
      return [];
    }
  }

  // ---- copy-as snippets (generated from the ACTUAL request) ---------------

  /** The headers of the request, with a placeholder where the session goes. */
  private get snippetHeaders(): Record<string, string> {
    const headers = this.requestHeaders;
    if (headers[SESSION_TOKEN_HEADER]) {
      headers[SESSION_TOKEN_HEADER] = TOKEN_PLACEHOLDER;
    }
    return headers;
  }

  /** The code for this call, with the address others use. */
  get snippet(): string {
    return this.server.apply(this.code);
  }

  private get code(): string {
    switch (this.snippetLang) {
      case 'python':
        return this.pythonSnippet();
      case 'js':
        return this.jsSnippet();
      case 'mcp':
        return this.mcpSnippet();
      default:
        return this.curlSnippet();
    }
  }

  /** MCP client config: points any MCP client at this service's `_mcp`
   *  endpoint with the selected key. */
  private mcpSnippet(): string {
    const identity = this.selectedIdentity;
    const key =
      identity?.apiKey ||
      (identity?.type === 'other' && this.otherKey.trim()) ||
      'YOUR_API_KEY';
    const svc = this.serviceName ?? 'service';
    const url = `${window.location.origin}${BASE_URL}/${svc}/_mcp`;
    const config = {
      mcpServers: {
        [`dreamfactory-${svc}`]: {
          url,
          headers: { [API_KEY_HEADER]: key },
        },
      },
    };
    return JSON.stringify(config, null, 2);
  }

  private bodyForSnippet(): string | null {
    return this.methodHasBody && this.bodyText.trim()
      ? this.bodyText.trim()
      : null;
  }

  private curlSnippet(): string {
    const lines = [`curl -X ${this.method} '${this.requestUrl}'`];
    const headers = this.snippetHeaders;
    Object.keys(headers).forEach(k => lines.push(`  -H '${k}: ${headers[k]}'`));
    const body = this.bodyForSnippet();
    if (body) {
      lines.push(`  -d '${body.replace(/'/g, "'\\''")}'`);
    }
    return lines.join(' \\\n');
  }

  private pythonSnippet(): string {
    const headers = this.snippetHeaders;
    const headerLines = Object.keys(headers)
      .map(k => `    '${k}': '${headers[k]}',`)
      .join('\n');
    const body = this.bodyForSnippet();
    const bodyArg = body ? `, data=json.dumps(${body})` : '';
    const jsonImport = body ? 'import json\n' : '';
    return [
      `${jsonImport}import requests`,
      '',
      `url = '${this.requestUrl}'`,
      `headers = {\n${headerLines}\n}`,
      `resp = requests.request('${this.method}', url, headers=headers${bodyArg})`,
      'print(resp.status_code, resp.text)',
    ].join('\n');
  }

  private jsSnippet(): string {
    const headers = this.snippetHeaders;
    const headerLines = Object.keys(headers)
      .map(k => `    '${k}': '${headers[k]}',`)
      .join('\n');
    const body = this.bodyForSnippet();
    const bodyLine = body ? `\n  body: JSON.stringify(${body}),` : '';
    return [
      `const resp = await fetch('${this.requestUrl}', {`,
      `  method: '${this.method}',`,
      `  headers: {\n${headerLines}\n  },${bodyLine}`,
      '});',
      'console.log(resp.status, await resp.text());',
    ].join('\n');
  }

  /** What the snippet looks like on screen. The command stays readable; only
   *  the credentials are covered, as the page is often open beside others.
   *  The copy has the real ones. */
  get displaySnippet(): string {
    return maskSecretsIn(this.snippet, [
      this.selectedIdentity?.apiKey,
      this.otherKey.trim(),
      this.userData.token,
    ]);
  }

  copySnippet(): void {
    this.copy(this.snippet, 'code');
  }

  private copy(text: string, what: 'code' | 'response'): void {
    // Also works on plain http, where the browser has no clipboard API.
    if (this.clipboard.copy(text)) {
      this.copied = what;
      setTimeout(() => (this.copied = null), 2000);
    }
  }

  copyResponse(): void {
    if (this.response) {
      this.copy(this.responseBody, 'response');
    }
  }

  get responseBody(): string {
    if (!this.response) {
      return '';
    }
    return this.viewMode === 'pretty'
      ? this.response.bodyPretty
      : this.response.bodyRaw;
  }

  /** True when the active identity is a scoped key and the instance refused the
   *  request (401/403). This is the boundary being proven on screen. */
  get isDenied(): boolean {
    const s = this.response?.status ?? 0;
    return (
      this.selectedIdentity?.type === 'key' &&
      (s === 401 || s === 403) &&
      !this.isKeyUnknown
    );
  }

  /** The server asks for a session when it cannot place the key. */
  get isKeyUnknown(): boolean {
    return (
      [400, 401].includes(this.response?.status ?? 0) &&
      /no session token|api key is not valid/i.test(
        this.response?.bodyRaw ?? ''
      )
    );
  }

  /** Whether a key went along that the server does not know. */
  get sentKey(): boolean {
    return this.selectedIdentity?.type !== 'session';
  }

  /** "Claims dashboard may not change members", in parts for the template.
   *  `some`: nothing is chosen yet, and it is so for every choice. */
  get refusal(): {
    deed: string;
    key: string;
    what: string;
    role: string;
    some?: 'anyTable' | 'anything';
  } {
    const identity = this.selectedIdentity;
    const path = this.path.replace(/^\/+/, '');
    const table = /^_table\/([^/]+)/.exec(path)?.[1];
    return {
      deed:
        identity?.caller?.roleActive === false ? 'roleOff' : DEEDS[this.method],
      key: identity?.label ?? '',
      role: identity?.roleName ?? '',
      what: safeDecode(table ?? path) || (this.serviceName ?? ''),
      ...(path.includes('{') &&
        (!table || table.includes('{')) && {
          some: table ? ('anyTable' as const) : ('anything' as const),
        }),
    };
  }

  /** Known before anything is sent, and said there. */
  get mayNot(): boolean {
    return !this.response && this.mayCall(this.selectedIdentity) === false;
  }

  get statusVariant(): 'success' | 'warning' | 'danger' | 'neutral' {
    const s = this.response?.status ?? 0;
    if (!s) {
      return 'danger';
    }
    if (s >= 200 && s < 300) {
      return 'success';
    }
    if (s === 401 || s === 403 || s >= 500) {
      return 'danger';
    }
    return 'warning';
  }

  formatSize(bytes: number): string {
    if (bytes < 1024) {
      return `${bytes} B`;
    }
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  trackByIndex(index: number): number {
    return index;
  }

  trackByIdentity(_index: number, i: TryItIdentity): string {
    return i.id;
  }

  trackByField(_index: number, f: string): string {
    return f;
  }
}

function parsed(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}
