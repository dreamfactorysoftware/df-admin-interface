import {
  DfSearchPipe,
  DfSelectSearchComponent,
} from 'src/app/shared/components/df-select-search/df-select-search.component';
import {
  Component,
  ElementRef,
  EventEmitter,
  Input,
  NgZone,
  OnChanges,
  OnInit,
  Output,
  SimpleChanges,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  HttpClient,
  HttpErrorResponse,
  HttpHeaders,
} from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { FormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { TranslocoModule } from '@ngneat/transloco';

import { DfBadgeComponent } from '../df-badge/df-badge.component';
import { DfFilterBuilderComponent } from '../df-filter-builder/df-filter-builder.component';
import { DfCodeTextDirective } from './df-code-text.directive';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { BASE_URL } from 'src/app/shared/constants/urls';
import {
  API_KEY_HEADER,
  SESSION_TOKEN_HEADER,
} from 'src/app/shared/constants/http-headers';
import { maskSecretsIn } from 'src/app/shared/utilities/mask';
import { silent, toastOff } from 'src/app/shared/utilities/http-contexts';
import { DfPresentationService } from 'src/app/shared/services/df-presentation.service';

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
  type: 'session' | 'key';
  apiKey?: string;
  roleName?: string;
  roleId?: number;
  readOnly?: boolean;
  /** False when the key's role has no access row for this service. */
  reaches?: boolean;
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

interface RoleAccess {
  verbMask?: number;
  verb_mask?: number;
  serviceId?: number | null;
}

interface RoleMeta {
  name: string;
  readOnly: boolean;
  reaches: boolean;
}

interface RoleRow {
  id: number;
  name: string;
  roleServiceAccessByRoleId?: RoleAccess[];
  role_service_access_by_role_id?: RoleAccess[];
}

interface AppRow {
  name: string;
  apiKey?: string;
  api_key?: string;
  roleId?: number;
  role_id?: number;
  isActive?: boolean;
  is_active?: boolean;
}

const VERB_GET = 1;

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
  ],
})
export class DfTryItComponent implements OnInit, OnChanges {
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
  /** Emits after each send. Feeds a host-owned request log. */
  @Output() sent = new EventEmitter<TryItResult>();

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

  viewMode: 'pretty' | 'raw' = 'pretty';
  snippetLang: 'curl' | 'python' | 'js' | 'mcp' = 'curl';

  loading = false;
  response: TryItResponseView | null = null;
  /** Why nothing was sent or received: a `tryIt.*` key. */
  errorKey: 'missing' | 'unreachable' | null = null;
  missing = '';
  copied: 'code' | 'response' | null = null;

  /** Field names the broadest (session) identity saw, so a scoped identity's
   *  missing fields can be surfaced as denied. */
  private baselineFields: string[] = [];
  deniedFields: string[] = [];

  constructor(
    private http: HttpClient,
    private userData: DfUserDataService,
    private zone: NgZone,
    private host: ElementRef<HTMLElement>,
    public presentation: DfPresentationService
  ) {}

  ngOnInit(): void {
    this.identities = [
      { id: 'session', label: 'Your session', type: 'session' },
    ];
    if (this.apiKey) {
      this.identities.push({
        id: this.apiKey,
        label: 'Provided key',
        type: 'key',
        apiKey: this.apiKey,
      });
      this.selectedIdentityId = this.apiKey;
    }
    this.loadIdentities();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['parameters']) {
      this.startCall();
    }
    if (changes['serviceName'] && !changes['serviceName'].firstChange) {
      this.loadIdentities();
    }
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
    this.baselineFields = [];
  }

  /** The table changed under a filter that names its columns. */
  clearFilter(): void {
    const row = this.params.find(p => p.key === 'filter');
    if (row) {
      row.value = '';
    }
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

  /** The API keys of this instance, with the role behind each. Keys that can
   *  reach this service come first. */
  private loadIdentities(): void {
    const context = silent();
    forkJoin({
      roles: this.http.get<{ resource: RoleRow[] }>(`${BASE_URL}/system/role`, {
        params: {
          fields: 'id,name',
          related: 'role_service_access_by_role_id',
          sort: 'name',
        },
        context,
      }),
      apps: this.http.get<{ resource: AppRow[] }>(`${BASE_URL}/system/app`, {
        params: { fields: 'name,api_key,role_id,is_active' },
        context,
      }),
      service: this.http.get<{ resource: { id: number }[] }>(
        `${BASE_URL}/system/service`,
        {
          params: { fields: 'id', filter: `name="${this.serviceName ?? ''}"` },
          context,
        }
      ),
    }).subscribe({
      next: ({ roles, apps, service }) => {
        const serviceId = service.resource?.[0]?.id;
        const roleMeta = new Map<number, RoleMeta>();
        (roles.resource ?? []).forEach(r => {
          const access =
            r.roleServiceAccessByRoleId ??
            r.role_service_access_by_role_id ??
            [];
          const mask = (a: RoleAccess) => a.verbMask ?? a.verb_mask ?? 0;
          roleMeta.set(r.id, {
            name: r.name,
            // read-only == GET bit only, no write bits set.
            readOnly:
              access.length > 0 &&
              access.every(a => (mask(a) & ~VERB_GET) === 0),
            reaches: access.some(
              a =>
                mask(a) > 0 &&
                (a.serviceId == null || a.serviceId === serviceId)
            ),
          });
        });
        this.buildIdentities(apps.resource ?? [], roleMeta);
      },
      // Without the list the console still sends as the session.
      error: () => undefined,
    });
  }

  private buildIdentities(
    apps: AppRow[],
    roleMeta: Map<number, RoleMeta>
  ): void {
    const fixed = this.identities.filter(
      i => i.type === 'session' || i.apiKey === this.apiKey
    );
    const keys: TryItIdentity[] = [];
    apps.forEach(app => {
      const key = app.apiKey ?? app.api_key;
      const active = app.isActive ?? app.is_active ?? true;
      if (!key || !active || fixed.some(i => i.apiKey === key)) {
        return;
      }
      const roleId = app.roleId ?? app.role_id;
      const meta = roleId != null ? roleMeta.get(roleId) : undefined;
      keys.push({
        id: key,
        label: app.name,
        type: 'key',
        apiKey: key,
        roleName: meta?.name,
        roleId: roleId ?? undefined,
        readOnly: meta?.readOnly,
        reaches: roleId == null || !!meta?.reaches,
        // No bound role == a privileged app key (admin/api_docs/file_manager):
        // it needs the admin JWT or the server 400s "No JWT provided".
        requiresSession: roleId == null,
      });
    });
    const rank = (i: TryItIdentity) =>
      i.requiresSession ? 2 : i.reaches ? 0 : 1;
    keys.sort((a, b) => rank(a) - rank(b));
    // The default identity is ALWAYS the session (you), so the console returns
    // real data out of the box. A scoped key is a deliberate opt-in.
    this.identities = [...fixed, ...keys];
    if (!this.identities.some(i => i.id === this.selectedIdentityId)) {
      this.selectedIdentityId = 'session';
    }
  }

  get selectedIdentity(): TryItIdentity {
    return (
      this.identities.find(i => i.id === this.selectedIdentityId) ??
      this.identities[0]
    );
  }

  onIdentityChange(): void {
    this.deniedFields = [];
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
    if (identity?.type === 'key' && identity.apiKey) {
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
    this.loading = true;
    this.errorKey = null;
    this.deniedFields = [];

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
      identity?.type === 'key' &&
      identity.apiKey &&
      !identity.requiresSession
    ) {
      void this.sendAsKey(started);
      return;
    }
    this.sendAsSession(started);
  }

  /** Admin path: HttpClient, interceptors attach the session token + admin key
   *  as usual. This is the normal, fully-privileged send. */
  private sendAsSession(started: number): void {
    const url = this.requestUrl;
    const headers = new HttpHeaders(this.requestHeaders);
    const outBody =
      this.methodHasBody && this.bodyText.trim() ? this.bodyText : undefined;

    this.http
      .request(this.method, url, {
        headers,
        body: outBody,
        observe: 'response',
        responseType: 'text',
        // The response panel shows the failure; a toast would repeat it.
        context: toastOff(),
      })
      .subscribe({
        next: res =>
          this.applyResult(
            res.status,
            res.statusText,
            true,
            res.body ?? '',
            started
          ),
        error: (err: HttpErrorResponse) => this.handleError(err, started),
      });
  }

  /** Scoped-identity path: a raw fetch that bypasses every interceptor. Only
   *  the selected key's `X-DreamFactory-API-Key` header is sent, and
   *  credentials:'omit' strips the admin session cookie, so the DreamFactory
   *  RBAC layer resolves the request purely from that key's role. */
  private async sendAsKey(started: number): Promise<void> {
    const url = this.requestUrl;
    const headers = this.requestHeaders; // key header, no session token
    const outBody =
      this.methodHasBody && this.bodyText.trim() ? this.bodyText : undefined;

    try {
      const res = await fetch(url, {
        method: this.method,
        headers,
        body: outBody,
        credentials: 'omit',
      });
      const raw = await res.text();
      this.zone.run(() =>
        this.applyResult(res.status, res.statusText, res.ok, raw, started)
      );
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
    started: number
  ): void {
    const durationMs = Math.round(performance.now() - started);
    const view = this.toView(status, statusText, ok, durationMs, raw);
    this.computeDenied(raw);
    this.showResponse(view);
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
    const sizeBytes = new TextEncoder().encode(raw).length;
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
      identity: this.selectedIdentity?.label ?? 'Session',
    });
  }

  // ---- field-level denial (provable scope) --------------------------------

  /** Session = broadest view; capture its field set as the baseline. A scoped
   *  identity that returns fewer fields has those fields denied by its role. */
  private computeDenied(raw: string): void {
    const fields = this.extractFields(raw);
    if (this.selectedIdentity?.type === 'session') {
      this.baselineFields = fields;
      this.deniedFields = [];
      return;
    }
    if (!this.baselineFields.length) {
      return;
    }
    const seen = new Set(fields);
    this.deniedFields = this.baselineFields.filter(f => !seen.has(f));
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

  get snippet(): string {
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
    const key = identity?.apiKey || 'YOUR_API_KEY';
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
    const headers = this.requestHeaders;
    Object.keys(headers).forEach(k => lines.push(`  -H '${k}: ${headers[k]}'`));
    const body = this.bodyForSnippet();
    if (body) {
      lines.push(`  -d '${body.replace(/'/g, "'\\''")}'`);
    }
    return lines.join(' \\\n');
  }

  private pythonSnippet(): string {
    const headers = this.requestHeaders;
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
    const headers = this.requestHeaders;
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
   *  the credentials are covered, so a screenshare can still show the shape of
   *  the call. copySnippet() deliberately copies `snippet`, not this — the
   *  clipboard must carry the real key for Postman. */
  get displaySnippet(): string {
    if (!this.presentation.on) {
      return this.snippet;
    }
    return maskSecretsIn(this.snippet, [
      this.selectedIdentity?.apiKey,
      this.userData.token,
    ]);
  }

  copySnippet(): void {
    this.copy(this.snippet, 'code');
  }

  private copy(text: string, what: 'code' | 'response'): void {
    void navigator.clipboard?.writeText(text).then(() => {
      this.copied = what;
      setTimeout(() => (this.copied = null), 2000);
    });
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
    return this.selectedIdentity?.type === 'key' && (s === 401 || s === 403);
  }

  /** The role (or key) name to name in the denial message. */
  get deniedIdentityLabel(): string {
    const identity = this.selectedIdentity;
    return identity?.roleName ?? identity?.label ?? '';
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
