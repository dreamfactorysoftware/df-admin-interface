import {
  Component,
  OnInit,
  ViewChild,
  ViewContainerRef,
  OnDestroy,
  inject,
} from '@angular/core';
import type SwaggerUI from 'swagger-ui';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { NgIf, NgFor, NgClass } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { MatButtonModule } from '@angular/material/button';
import { MatMenuModule } from '@angular/material/menu';
import { MatSelectModule } from '@angular/material/select';
import { MatIconModule } from '@angular/material/icon';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { TranslocoModule, TranslocoService } from '@ngneat/transloco';
import { UntilDestroy } from '@ngneat/until-destroy';
import { Observable, Subscription, firstValueFrom, forkJoin, of } from 'rxjs';
import {
  catchError,
  delay,
  filter,
  finalize,
  map,
  shareReplay,
  switchMap,
  timeout,
} from 'rxjs/operators';
import { environment } from '../../../../environments/environment';
import {
  DfSearchPipe,
  DfSelectSearchComponent,
} from 'src/app/shared/components/df-select-search/df-select-search.component';
import { consoleMark } from 'src/app/shared/calls/console-mark';
import { DfBadgeComponent } from 'src/app/shared/components/df-badge/df-badge.component';
import { DfDisclosureComponent } from 'src/app/shared/components/df-disclosure/df-disclosure.component';
import { DfErrorDetailComponent } from 'src/app/shared/components/df-error-detail/df-error-detail.component';
import { DfPageHeaderComponent } from 'src/app/shared/components/df-page-header/df-page-header.component';
import {
  DfTryItComponent,
  TryItMethod,
  TryItParameter,
} from 'src/app/shared/components/df-try-it/df-try-it.component';
import { DfCodeTextDirective } from 'src/app/shared/components/df-try-it/df-code-text.directive';
import {
  SESSION_TOKEN_HEADER,
  API_KEY_HEADER,
} from 'src/app/shared/constants/http-headers';
import { SERVICE_GROUPS } from 'src/app/shared/constants/serviceGroups';
import { BASE_URL, URLS } from 'src/app/shared/constants/urls';
import { DfAnswerCodesComponent } from 'src/app/shared/access/df-answer-codes.component';
import {
  canCall,
  mayCallSome,
  readersFirst,
} from 'src/app/shared/access/access-rule';
import { Caller } from 'src/app/shared/access/access.types';
import { sampleValue } from 'src/app/shared/access/sample-record';
import {
  ADDRESS_SETTING,
  DfServerAddressService,
} from 'src/app/shared/access/df-server-address.service';
import { DfServerSettingsService } from 'src/app/shared/services/df-server-settings.service';
import { toSignal } from '@angular/core/rxjs-interop';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { DfPaidReadsService } from 'src/app/shared/live/paid-reads.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { ApiDocJson } from 'src/app/shared/types/files';
import { ROUTES } from 'src/app/shared/types/routes';
import { AppError, normalizeError } from 'src/app/shared/utilities/app-error';
import { silent, toastOff } from 'src/app/shared/utilities/http-contexts';
import { DfOpenApiFileService, OpenApiFile } from './df-openapi-file.service';
import { absolutizeServers } from './spec-for-key';
import { healthCheckEndpoints } from '../constants/health-check-endpoints';

/** One documented operation, flattened out of the OpenAPI paths map. */
interface DocOperation {
  id: string;
  method: TryItMethod;
  path: string;
  operationId: string;
  summary: string;
  description: string;
  tag: string;
  parameters: TryItParameter[];
  requestBodySchema: string | null;
  responses: DocResponse[];
}

interface DocResponse {
  code: string;
  description: string;
}

/** How a single `{token}` in an operation path is resolved into a real value. */
type TokenKind = 'table' | 'field' | 'proc' | 'func' | 'text';

/** One `{token}` placeholder parsed out of an operation's path. `labelKey` is an
 *  i18n key for the enumerable kinds; a free-text token carries `null` and falls
 *  back to its (humanized) name. */
interface PathToken {
  token: string;
  kind: TokenKind;
  labelKey: string | null;
}

/** Operations under one tag, or under one resource (`_table`) when the spec
 *  has a single tag. */
interface DocGroup {
  tag: string;
  operations: DocOperation[];
}

/** One piece of the request line: either a literal path chunk (`token` null)
 *  or a `{token}` placeholder rendered as an inline picker. */
interface PathSegment {
  text: string;
  token: PathToken | null;
}

/** `unknown`: this type of API has no cheap read to check it with. */
type HealthStatus = 'loading' | 'healthy' | 'unhealthy' | 'unknown';

/** The kinds of API with a page under All APIs. */
const API_TYPES = [
  ROUTES.DATABASE,
  ROUTES.SCRIPTING,
  ROUTES.NETWORK,
  ROUTES.FILE,
  ROUTES.UTILITY,
  ROUTES.API_BUILDER,
] as const;

/** The calls show without the keys when those take longer. */
const KEYS_MS = 3_000;

/** Rows come before the shape of the database, and the root last. A group not
 *  named here goes before the root. */
const GROUP_ORDER = ['_table', '_proc', '_func', '_schema', '', '/'];

const KNOWN_METHODS: TryItMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-api-docs',
  templateUrl: './df-api-docs.component.html',
  styleUrls: ['./df-api-docs.component.scss'],
  standalone: true,
  imports: [
    DfAnswerCodesComponent,
    NgIf,
    NgFor,
    NgClass,
    FormsModule,
    TranslocoModule,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    MatSelectModule,
    RouterLink,
    MatSlideToggleModule,
    DfSearchPipe,
    DfSelectSearchComponent,
    DfBadgeComponent,
    DfCodeTextDirective,
    DfDisclosureComponent,
    DfErrorDetailComponent,
    DfPageHeaderComponent,
    DfTryItComponent,
  ],
})
export class DfApiDocsComponent implements OnInit, OnDestroy {
  @ViewChild('apiDocumentation', { read: ViewContainerRef })
  swaggerHost: ViewContainerRef | undefined;

  @ViewChild(DfTryItComponent) tryIt?: DfTryItComponent;

  apiDocJson: ApiDocJson;
  serviceName: string | null = null;

  // Every `{token}` in an operation's path gets a control so the call can be
  // made concrete. Table / field / procedure / function names become dropdowns
  // of live values; anything else stays a text input.
  pathTokens: PathToken[] = [];
  tokenValues: Record<string, string> = {};
  tokenOptions: Record<string, string[]> = {};
  /** Columns of the chosen table: the filter fields, the sample body and the
   *  `{field_name}` picker. */
  tableColumns: Array<{ name: string; type: string }> = [];
  /** Column names for the visual filter; null when this call takes none. */
  tableFields: string[] | null = null;
  /** What its records can bring along. */
  tableRelations: string[] | null = null;
  // A newer table pick must win over a response still on its way.
  private tableSeq = 0;
  /** Table, procedure and column lists of this service, read once. */
  private lists = new Map<string, Observable<unknown>>();

  groups: DocGroup[] = [];
  /** Endpoint list filter (matches paths). */
  opQuery = '';
  selectedOp: DocOperation | null = null;

  // Computed when they change, never in the template: a list rebuilt on every
  // change detection pass re-renders the page.
  pathSegments: PathSegment[] = [];
  effectivePath = '';
  sampleBody: string | undefined;

  /** The key the call is sent with, and the operations it may not use. */
  sendsAs: Caller | null = null;
  denied: ReadonlySet<string> = new Set();
  /** Keys that reach this API, for a document of their own. */
  specKeys: Caller[] = [];

  showAdvanced = false;
  private swaggerRendered = false;
  expandSchema = false;
  downloading = false;
  downloadError: AppError | null = null;
  apiLink: unknown[] | null = null;

  private subscriptions: Subscription[] = [];
  healthStatus: HealthStatus = 'loading';
  healthError: AppError | null = null;

  private paid = inject(DfPaidReadsService);
  private canOpenSettings = toSignal(inject(DfServerSettingsService).canOpen$, {
    initialValue: false,
  });

  constructor(
    private activatedRoute: ActivatedRoute,
    private router: Router,
    private userDataService: DfUserDataService,
    private snackbarService: DfSnackbarService,
    private http: HttpClient,
    private callers: DfCallersService,
    private transloco: TranslocoService,
    private server: DfServerAddressService,
    private files: DfOpenApiFileService
  ) {}

  ngOnInit(): void {
    this.subscriptions.push(
      // The search leads here for the file itself. It comes after the data of
      // another API, which this component may still be waiting for.
      this.activatedRoute.queryParams
        .pipe(
          filter(params => !!params['download']),
          delay(0),
          switchMap(() => this.server.load())
        )
        .subscribe(() => this.downloadAskedFor()),
      this.server.load().subscribe()
    );
    this.subscriptions.push(
      this.activatedRoute.data.subscribe(({ data }) => {
        // Angular reuses this component across /api-docs/:name changes, so
        // everything that belongs to one service starts over here.
        this.serviceName = this.activatedRoute.snapshot.params['name'];
        this.lists.clear();
        this.opQuery = '';
        this.showAdvanced = false;
        this.expandSchema = false;
        this.downloadError = null;
        this.swaggerRendered = false;
        this.swaggerHost?.clear();
        if (data) {
          this.apiDocJson = data;
          if (data.info?.title) {
            // After this pass: the shell above has already drawn its title.
            setTimeout(() =>
              this.snackbarService.setPageLabel(
                this.router.url,
                data.info.title
              )
            );
          }
          this.buildOperations();
          this.checkApiHealth();
          this.findApi();
          this.findKeys();
        }
      })
    );
  }

  ngOnDestroy(): void {
    this.subscriptions.forEach(sub => sub.unsubscribe());
  }

  // ---- spec -> operations -------------------------------------------------

  private buildOperations(): void {
    const operations: DocOperation[] = [];
    const paths = this.apiDocJson?.paths ?? {};

    Object.keys(paths).forEach(path => {
      const methods: Record<string, any> = paths[path] ?? {};
      // OpenAPI allows parameters on the path, shared by its methods.
      const shared = this.buildParameters(methods['parameters']);
      Object.keys(methods).forEach(rawMethod => {
        const method = rawMethod.toUpperCase() as TryItMethod;
        if (!KNOWN_METHODS.includes(method)) {
          return;
        }
        const op = methods[rawMethod];
        operations.push({
          id: `${method} ${path}`,
          method,
          path,
          operationId: op?.operationId || '',
          summary: op?.summary || '',
          // The spec writes markdown; the page shows plain text.
          description: (op?.description || '').replace(/\*\*/g, ''),
          tag: op?.tags?.[0] || this.serviceName || 'default',
          parameters: [...shared, ...this.buildParameters(op?.['parameters'])],
          requestBodySchema: this.buildRequestBody(op?.['requestBody']),
          responses: this.buildResponses(op?.['responses']),
        });
      });
    });

    // One tag for everything says nothing; the first path segment does.
    const oneTag = new Set(operations.map(op => op.tag)).size === 1;
    const byName = new Map<string, DocOperation[]>();
    operations.forEach(op => {
      const name = oneTag ? op.path.split('/')[1] || '/' : op.tag;
      const group = byName.get(name);
      if (group) {
        group.push(op);
      } else {
        byName.set(name, [op]);
      }
    });
    const rank = (name: string) =>
      GROUP_ORDER.includes(name)
        ? GROUP_ORDER.indexOf(name)
        : GROUP_ORDER.indexOf('');
    this.groups = [...byName.entries()]
      .map(([tag, ops]) => ({
        tag,
        operations: ops.sort(
          (a, b) =>
            a.path.localeCompare(b.path) ||
            KNOWN_METHODS.indexOf(a.method) - KNOWN_METHODS.indexOf(b.method)
        ),
      }))
      .sort((a, b) => rank(a.tag) - rank(b.tag) || a.tag.localeCompare(b.tag));

    this.markDenied();

    // Open on a call that works with one click: the records of a table, else
    // the first read without placeholders.
    const all = this.groups.flatMap(g => g.operations);
    const reads = all.filter(op => op.method === 'GET');
    const first =
      reads.find(op => /^\/_table\/[^/]+$/.test(op.path)) ??
      reads.find(op => !op.path.includes('{')) ??
      all[0];
    if (first) {
      this.selectOperation(first);
    } else {
      this.selectedOp = null;
    }
  }

  private buildParameters(params: any[] | undefined): TryItParameter[] {
    if (!Array.isArray(params)) {
      return [];
    }
    return params.map(p => {
      const type = p?.schema?.type || p?.type || p?.schema?.items?.type || '';
      const options: unknown[] | undefined =
        p?.schema?.enum ?? (type === 'boolean' ? ['true', 'false'] : undefined);
      return {
        name: p?.name || '',
        location: p?.in || '',
        required: !!p?.required,
        type,
        description: p?.description || '',
        options: options?.map(String),
      };
    });
  }

  private buildRequestBody(requestBody: any): string | null {
    const schema = requestBody?.content?.['application/json']?.schema;
    if (!schema) {
      return null;
    }
    try {
      return JSON.stringify(schema, null, 2);
    } catch {
      return null;
    }
  }

  private buildResponses(responses: any): DocResponse[] {
    if (!responses || typeof responses !== 'object') {
      return [];
    }
    return Object.keys(responses).map(code => ({
      code,
      description: responses[code]?.description || '',
    }));
  }

  sentAs(caller: Caller | null): void {
    this.sendsAs = caller;
    this.markDenied();
  }

  /** Nothing is marked while the access of a key is not known. */
  private markDenied(): void {
    const { sendsAs: caller, serviceName } = this;
    const known =
      caller && serviceName && caller.roleId && caller.accessKnown !== false;
    this.denied = new Set(
      known
        ? this.groups
            .flatMap(group => group.operations)
            .filter(
              ({ method, path }) =>
                !mayCallSome(caller.rows, serviceName, method, path)
            )
            .map(({ id }) => id)
        : []
    );
  }

  get hasOperations(): boolean {
    return this.groups.length > 0;
  }

  selectOperation(op: DocOperation): void {
    this.selectedOp = op;
    this.tableFields = null;
    this.tableRelations = null;
    this.tableColumns = [];
    this.pathTokens = this.parsePathTokens(op.path);
    // The table stays chosen from one operation to the next, but nothing is
    // made ready for deleting.
    const { table_name } = this.tokenValues;
    this.tokenValues =
      table_name &&
      op.method.toUpperCase() !== 'DELETE' &&
      this.pathTokens.some(({ token }) => token === 'table_name')
        ? { table_name }
        : {};
    this.tokenOptions = {};
    this.pathSegments = this.buildPathSegments(op);
    this.updateCall();
    if (this.pathTokens.length) {
      this.pathTokens.forEach(t => this.resolveToken(t));
    } else {
      // Concrete `/_table/<name>`: its columns feed the filter and the body.
      const table = this.tableFromPath(op.path);
      if (table) {
        this.loadTableSchema(table);
      }
    }
  }

  /** The path actually called (unset tokens keep their braces) and the body
   *  it starts with. */
  private updateCall(): void {
    const op = this.selectedOp;
    this.effectivePath = (op?.path ?? '').replace(
      /\{([^}]+)\}/g,
      (whole, token) =>
        // A file path keeps its slashes.
        this.tokenValues[token]?.split('/').map(encodeURIComponent).join('/') ||
        whole
    );
    this.sampleBody = this.buildSampleBody();
  }

  // ---- path tokens ---------------------------------------------------------

  /** Parse `{token}` placeholders out of a path, in order, de-duplicated. */
  private parsePathTokens(path: string): PathToken[] {
    const out: PathToken[] = [];
    const seen = new Set<string>();
    const re = /\{([^}]+)\}/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(path)) !== null) {
      const token = m[1];
      if (seen.has(token)) {
        continue;
      }
      seen.add(token);
      out.push({
        token,
        kind: this.tokenKind(token),
        labelKey: this.tokenLabelKey(token),
      });
    }
    return out;
  }

  /** Split the op path into literal chunks and `{token}` placeholders so the
   *  request line can render each token as an inline picker (fill-in-the-blank)
   *  instead of a separate list of dropdowns above the path. */
  private buildPathSegments(op: DocOperation): PathSegment[] {
    const segs: PathSegment[] = [];
    const re = /\{([^}]+)\}/g;
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(op.path)) !== null) {
      if (m.index > last) {
        segs.push({ text: op.path.slice(last, m.index), token: null });
      }
      const token =
        this.pathTokens.find(t => t.token === m![1]) ??
        ({ token: m[1], kind: 'text', labelKey: null } as PathToken);
      segs.push({ text: '', token });
      last = re.lastIndex;
    }
    if (last < op.path.length) {
      segs.push({ text: op.path.slice(last), token: null });
    }
    return segs;
  }

  private tokenKind(token: string): TokenKind {
    switch (token) {
      case 'table_name':
        return 'table';
      case 'field_name':
        return 'field';
      case 'procedure_name':
        return 'proc';
      case 'function_name':
        return 'func';
      default:
        return 'text';
    }
  }

  private tokenLabelKey(token: string): string | null {
    switch (this.tokenKind(token)) {
      case 'table':
        return 'apiDocs.token.table';
      case 'field':
        return 'apiDocs.token.field';
      case 'proc':
        return 'apiDocs.token.procedure';
      case 'func':
        return 'apiDocs.token.function';
      default:
        return null;
    }
  }

  /** True for tokens backed by a dropdown of real values (vs a text input). */
  isEnumerableToken(t: PathToken): boolean {
    return t.kind !== 'text';
  }

  /**
   * Whether this token renders as a picker rather than a text box.
   *
   * A `{table_name}` / `{procedure_name}` / `{function_name}` token is only
   * enumerable if something came back to enumerate. The lookup can legitimately
   * return nothing - a service with no stored procedures - and it can fail
   * outright (RBAC on the listing endpoint, a backend the service cannot
   * reach); loadTableOptions/loadResourceOptions swallow that into an empty
   * list. A <select> with no options and a disabled placeholder leaves the
   * operation unrunnable with nothing to type into, so an empty list falls back
   * to free text.
   *
   * `undefined` means the request is still in flight: keep the picker so the
   * control does not flip from input to select underneath the user.
   */
  usePicker(t: PathToken): boolean {
    if (!this.isEnumerableToken(t)) {
      return false;
    }
    const options = this.tokenOptions[t.token];
    return options === undefined || options.length > 0;
  }

  /** A human label for a free-text token: its name with spaces for underscores.
   *  Bound as data, not a hardcoded UI string. */
  humanizeToken(token: string): string {
    return token.replace(/_/g, ' ');
  }

  /** Load the values of a token when the operation is selected. Field tokens
   *  wait for a table to be chosen. */
  private resolveToken(t: PathToken): void {
    if (t.kind === 'table') {
      this.loadOptions('_table', t);
      // The one that stayed chosen from the operation before.
      const kept = this.tokenValues[t.token];
      if (kept) this.loadTableSchema(kept);
    } else if (t.kind === 'proc') {
      this.loadOptions('_proc', t);
    } else if (t.kind === 'func') {
      this.loadOptions('_func', t);
    }
  }

  /** `keyed`: the value to start with instead of the first. */
  private setOptions(t: PathToken, names: string[], keyed?: string): void {
    this.tokenOptions[t.token] = names;
    // A read is safe to prepare; anything that writes waits for a choice.
    if (
      names.length &&
      !this.tokenValues[t.token] &&
      this.selectedOp?.method === 'GET'
    ) {
      this.onTokenSelected(t, keyed ?? names[0]);
    }
  }

  onTokenSelected(t: PathToken, value: string): void {
    this.tokenValues[t.token] = value;
    if (t.kind === 'table') {
      // A new table clears the filter, its columns and a dependent field.
      this.tryIt?.clearFilter();
      this.tableColumns = [];
      this.tableRelations = null;
      const fieldTok = this.pathTokens.find(x => x.kind === 'field');
      if (fieldTok) {
        this.tokenValues[fieldTok.token] = '';
        this.tokenOptions[fieldTok.token] = [];
      }
      this.loadTableSchema(value);
    }
    this.updateCall();
  }

  /** Pull the table name out of a `/_table/<name>` path. Braced OpenAPI
   *  placeholders (`{table_name}`) are rejected, so those fall back to the
   *  builder's free-text field input rather than a bad schema fetch. */
  private tableFromPath(path: string): string | null {
    const m = path.match(/_table\/([^/{}]+)(?:\/|$)/);
    return m ? m[1] : null;
  }

  /** One list request per service and resource, shared by all operations. */
  private list<T>(
    path: string,
    params: Record<string, string> = {}
  ): Observable<T | null> {
    let list = this.lists.get(path) as Observable<T | null> | undefined;
    if (!list) {
      list = this.http
        .get<T>(`${BASE_URL}/${this.serviceName}/${path}`, {
          params,
          context: silent(),
        })
        .pipe(
          catchError(() => of(null)),
          shareReplay(1)
        );
      this.lists.set(path, list);
    }
    return list;
  }

  /** The service's tables, procedures or functions, so the token becomes a
   *  picker. The endpoint returns bare names or `{name}` objects. A failed or
   *  empty list leaves a text input (see usePicker). */
  private loadOptions(
    resource: '_table' | '_proc' | '_func',
    t: PathToken
  ): void {
    const op = this.selectedOp;
    const names$ = this.list<{ resource?: Array<string | { name?: string }> }>(
      resource,
      resource === '_table' ? { fields: 'name' } : {}
    ).pipe(
      map(res =>
        (res?.resource ?? [])
          .map(r => (typeof r === 'string' ? r : r?.name))
          .filter((n): n is string => !!n)
      )
    );
    this.subscriptions.push(
      forkJoin([
        names$,
        resource === '_table' && op?.method === 'GET' ? this.keys() : of([]),
      ]).subscribe(([names, keys]) => {
        if (op !== this.selectedOp) {
          return;
        }
        this.setOptions(
          t,
          names,
          this.keyedTable(names, [
            ...readersFirst(keys, this.serviceName ?? ''),
            ...keys,
          ])
        );
      })
    );
  }

  /** The keys of this API, the one used last first. */
  private keys(): Observable<Caller[]> {
    return this.callers.forService(this.serviceName ?? '').pipe(
      map(callers =>
        callers
          .filter(caller => caller.active)
          .sort((a, b) => +(b.lastUsedAt ?? 0) - +(a.lastUsedAt ?? 0))
      ),
      timeout(KEYS_MS),
      catchError(() => of([]))
    );
  }

  /** A sample call is worth copying when a key may make it, so the page opens
   *  on a table that one can read. */
  private keyedTable(names: string[], keys: Caller[]): string | undefined {
    for (const { rows } of keys) {
      const table = names.find(name =>
        canCall(rows, this.serviceName ?? '', 'GET', `_table/${name}`)
      );
      if (table) return table;
    }
    return undefined;
  }

  /** The columns of one table: filter fields, sample body, `{field_name}`. */
  private loadTableSchema(table: string): void {
    const op = this.selectedOp;
    const seq = ++this.tableSeq;
    this.subscriptions.push(
      this.list<{
        field?: Array<{ name: string; type?: string }>;
        related?: Array<{ name: string; alias?: string | null }>;
      }>(`_schema/${encodeURIComponent(table)}`, {
        fields: 'name,type',
      }).subscribe(res => {
        if (seq !== this.tableSeq || op !== this.selectedOp) {
          return;
        }
        this.tableColumns = (res?.field ?? []).map(f => ({
          name: f.name,
          type: f.type ?? '',
        }));
        this.tableRelations =
          res?.related?.map(({ name, alias }) => alias || name) ?? null;
        const names = this.tableColumns.map(c => c.name);
        // Only the records of a table take a filter that a GET applies.
        this.tableFields =
          op?.method === 'GET' && op.path.startsWith('/_table/') ? names : null;
        const fieldTok = this.pathTokens.find(x => x.kind === 'field');
        if (fieldTok) {
          this.setOptions(fieldTok, names);
        }
        this.updateCall();
      })
    );
  }

  // ---- sample request body -------------------------------------------------

  private methodTakesBody(method: string): boolean {
    return method === 'POST' || method === 'PUT' || method === 'PATCH';
  }

  /** A body to start from: a row of the chosen table's columns, else a sample
   *  of the operation's own schema. */
  private buildSampleBody(): string | undefined {
    const op = this.selectedOp;
    if (!op || !this.methodTakesBody(op.method)) {
      return undefined;
    }
    if (this.tableColumns.length) {
      const row: Record<string, unknown> = {};
      this.tableColumns
        .filter(c => !/^id$/i.test(c.name))
        .slice(0, 10)
        .forEach(c => (row[c.name] = sampleValue(c.type)));
      return JSON.stringify({ resource: [row] }, null, 2);
    }
    return this.sampleFromSchemaJson(op.requestBodySchema);
  }

  private sampleFromSchemaJson(schemaStr: string | null): string | undefined {
    if (!schemaStr) {
      return undefined;
    }
    try {
      const sample = this.sampleFromSchema(JSON.parse(schemaStr), 0);
      if (sample === undefined) {
        return undefined;
      }
      const text = JSON.stringify(sample, null, 2);
      return text === '{}' || text === '[]' ? undefined : text;
    } catch {
      return undefined;
    }
  }

  private sampleFromSchema(schema: any, depth: number): unknown {
    if (!schema || depth > 6) {
      return undefined;
    }
    if (schema.example !== undefined) {
      return schema.example;
    }
    if (schema.default !== undefined) {
      return schema.default;
    }
    if (schema.type === 'object' || schema.properties) {
      const out: Record<string, unknown> = {};
      const props = schema.properties ?? {};
      Object.keys(props).forEach(k => {
        const value = this.sampleFromSchema(props[k], depth + 1);
        if (value !== undefined) {
          out[k] = value;
        }
      });
      return out;
    }
    if (schema.type === 'array' || schema.items) {
      const item = this.sampleFromSchema(schema.items, depth + 1);
      return item === undefined ? [] : [item];
    }
    return sampleValue(schema.type);
  }

  isSelected(op: DocOperation): boolean {
    return this.selectedOp?.id === op.id;
  }

  methodClass(method: string): string {
    return `m-${(method || '').toLowerCase()}`;
  }

  // Absolute on purpose: df-try-it uses this verbatim in its snippets, and a
  // host-less '/api/v2/...' is not copy-pasteable.
  get serviceBaseUrl(): string {
    return `${window.location.origin}${BASE_URL}/${this.serviceName ?? ''}`;
  }

  // ---- health -------------------------------------------------------------

  private checkApiHealth(): void {
    this.healthError = null;
    const endpoint = healthCheckEndpoints[this.apiDocJson.info?.group];
    if (!this.serviceName || !endpoint) {
      this.healthStatus = 'unknown';
      return;
    }
    const name = this.serviceName;
    this.healthStatus = 'loading';
    this.subscriptions.push(
      this.mayAsk(name)
        .pipe(
          switchMap(may =>
            may
              ? this.http
                  .get(`${BASE_URL}/${name}${endpoint}`, {
                    responseType: 'text',
                    context: toastOff(),
                  })
                  .pipe(map(() => true))
              : of(false)
          )
        )
        .subscribe({
          next: asked => {
            if (name === this.serviceName) {
              this.healthStatus = asked ? 'healthy' : 'unknown';
            }
          },
          error: (error: unknown) => {
            if (name === this.serviceName) {
              this.healthStatus = 'unhealthy';
              this.healthError = normalizeError(error);
            }
          },
        })
    );
  }

  /** A database that can cost money for each use is not asked by itself, nor
   *  is one of which the kind is not known. */
  private mayAsk(name: string): Observable<boolean> {
    if (!this.isDatabase) return of(true);
    return this.paid.waiting([name]).pipe(map(waiting => !waiting.length));
  }

  // ---- top actions ---------------------------------------------------------

  /** Only a database has a second spec, with its tables spelled out. */
  get isDatabase(): boolean {
    return this.apiDocJson?.info?.group === 'Database';
  }

  private downloadAskedFor(): void {
    void this.router.navigate([], {
      relativeTo: this.activatedRoute,
      queryParams: { download: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
    if (this.apiDocJson) this.downloadApiDoc(this.isDatabase);
  }

  /** `key`: only what this one may use, tables spelled out. */
  downloadApiDoc(withTables = this.expandSchema, key?: Caller): void {
    this.downloadError = null;
    this.downloading = true;
    this.subscriptions.push(
      this.files
        .save(
          this.fileOf(withTables, key),
          withTables === this.expandSchema ? this.apiDocJson : undefined
        )
        .pipe(finalize(() => (this.downloading = false)))
        .subscribe({
          next: file => {
            const saved = this.transloco.translate('apiDocs.saved', { file });
            const local = this.files.onlyHere();
            this.snackbarService.openSnackBar(
              local
                ? `${saved}. ${this.transloco.translate('giveAccess.texts.fileLocal')}`
                : saved,
              local ? 'warning' : 'success',
              local && this.canOpenSettings()
                ? {
                    text: 'giveAccess.texts.fileAddress',
                    path: ADDRESS_SETTING,
                  }
                : undefined
            );
          },
          error: (error: unknown) =>
            (this.downloadError = normalizeError(error)),
        })
    );
  }

  /** The name of the file, as the menu shows it before. */
  specFile(withTables: boolean, key?: Caller): string {
    return this.files.nameOf(this.fileOf(withTables, key));
  }

  private fileOf(withTables: boolean, key?: Caller): OpenApiFile {
    return {
      service: this.serviceName ?? '',
      withTables,
      key,
      ...(key && { who: { key: key.keyId } }),
    };
  }

  private findKeys(): void {
    this.specKeys = [];
    const name = this.serviceName;
    this.subscriptions.push(
      this.keys().subscribe(keys => {
        if (name === this.serviceName) this.specKeys = keys;
      })
    );
  }

  /** Where this API is set up, and its rows. */
  private findApi(): void {
    this.apiLink = null;
    const name = this.serviceName;
    const group = this.apiDocJson.info?.group;
    const type = API_TYPES.find(route => SERVICE_GROUPS[route].includes(group));
    if (!name || !type) return;
    this.subscriptions.push(
      this.http
        .get<{ resource?: Array<{ id: number }> }>(URLS.SYSTEM_SERVICE, {
          params: { filter: `name="${name}"`, fields: 'id' },
          context: silent(),
        })
        .pipe(catchError(() => of(null)))
        .subscribe(res => {
          const id = res?.resource?.[0]?.id;
          if (id && name === this.serviceName) {
            this.apiLink = ['/api-connections/api-types', type, id];
          }
        })
    );
  }

  // ---- raw spec (Swagger UI) -----------------------------------------------

  toggleAdvanced(): void {
    this.showAdvanced = !this.showAdvanced;
    if (this.showAdvanced && !this.swaggerRendered) {
      void this.renderSwagger();
    }
  }

  reloadApiDocs(): void {
    if (!this.serviceName) {
      return;
    }
    this.files
      .read(this.serviceName ?? '', this.expandSchema)
      .subscribe(data => {
        if (data) {
          this.apiDocJson = data;
          this.buildOperations();
        }
        this.swaggerRendered = false;
        if (this.showAdvanced) {
          void this.renderSwagger();
        }
      });
  }

  private async renderSwagger(): Promise<void> {
    const spec = this.apiDocJson;
    this.swaggerRendered = true;
    const { DfSwaggerEmbedComponent } =
      await import('./df-swagger-embed.component');
    // Another API may have been opened while the chunk loaded.
    if (!this.swaggerHost || spec !== this.apiDocJson) {
      return;
    }
    this.swaggerHost.clear();
    const embed = this.swaggerHost.createComponent(DfSwaggerEmbedComponent);
    embed.setInput('options', {
      spec: absolutizeServers(spec),
      requestInterceptor: (req: SwaggerUI.Request) => {
        req['headers'][SESSION_TOKEN_HEADER] = this.userDataService.token;
        req['headers'][API_KEY_HEADER] = environment.dfApiDocsApiKey;
        const url = new URL(req['url']);
        const urlParams = new URLSearchParams(url.search);
        urlParams.forEach((value, key) => {
          urlParams.set(key, decodeURIComponent(value));
        });
        url.search = urlParams.toString();
        req['url'] = url.toString();
        // Added on the way out: the page shows the headers above as a command.
        req['userFetch'] = async (to: string, init: RequestInit) =>
          fetch(to, {
            ...init,
            headers: {
              ...(init.headers as Record<string, string>),
              ...(await firstValueFrom(consoleMark())),
            },
          });
        return req;
      },
      showMutatedRequest: true,
    });
  }

  trackByKey = (_: number, key: Caller): number => key.keyId;
  trackBySegment = (i: number): number => i;
  trackByOption = (_: number, option: string): string => option;
  trackByGroup = (_: number, group: DocGroup): string => group.tag;
  trackByOperation = (_: number, op: DocOperation): string => op.id;
  trackByParam = (_: number, p: TryItParameter): string =>
    `${p.location}:${p.name}`;
  trackByResponse = (_: number, r: DocResponse): string => r.code;
}
