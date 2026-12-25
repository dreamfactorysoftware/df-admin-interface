/**
 * Connect tab: pick the client and whose access it gets, see what it can do,
 * copy one thing, and watch the first call arrive. The credentials follow
 * below. The shell owns Save; this tab only mutates the draft via the store
 * (secret, redirect URIs) and lets the dirty bar pick it up.
 */
import { CommonModule } from '@angular/common';
import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  OnInit,
  Output,
  SimpleChanges,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { TranslocoPipe } from '@ngneat/transloco';
import {
  Subscription,
  exhaustMap,
  filter,
  map,
  of,
  takeWhile,
  tap,
  timer,
} from 'rxjs';
import { describeAccess } from 'src/app/shared/access/access-words';
import { DfAlertComponent } from 'src/app/shared/components/df-alert/df-alert.component';
import { DfDisclosureComponent } from 'src/app/shared/components/df-disclosure/df-disclosure.component';
import { DfPresentationService } from 'src/app/shared/services/df-presentation.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import {
  TranslatableText,
  parseDfDate,
} from 'src/app/shared/utilities/access-usage';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { maskSecretsIn } from 'src/app/shared/utilities/mask';
import { DfMcpAccessApiService, McpAccess } from '../mcp-access-api.service';
import { McpAddress, addressRequest } from '../mcp-address';
import { McpAgentApiService } from '../mcp-agent-api.service';
import {
  ADMIN_IDENTITY,
  Identity,
  McpContext,
  McpContextService,
  PersonalTable,
  identityLabel,
  personalIn,
  savedApis,
} from '../mcp-context.service';
import { mcpConfirm } from '../df-mcp-confirm-dialog.component';
import { DfMcpPersonalComponent } from '../df-mcp-personal.component';
import { McpTab } from '../df-mcp-details/df-mcp-details.component';
import { isPublicAddress } from '../mcp-effective';
import { reachOf, reachSentence, rowsThroughServer } from '../mcp-reach';
import { McpEditorStore } from '../mcp-store';
import { LiveLine, clientCalls, liveLine } from '../mcp-usage-view';

export type McpClientId =
  | 'claude'
  | 'claude-code'
  | 'cursor'
  | 'vscode'
  | 'chatgpt'
  | 'json';

/**
 * 'auth'    → an HTTP 401/403: reachable AND the sign-in challenge is live.
 * 'open'    → any other HTTP response: reachable, but NO auth claim is made.
 * 'unknown' → network failure.
 */
type ProbeState = 'stopped' | 'pending' | 'auth' | 'open' | 'unknown';
const PROBE_TEXT: Record<ProbeState, string> = {
  pending: 'Checking the endpoint…',
  stopped: 'Stopped. Nobody can connect.',
  auth: 'Reachable — auth enforced',
  open: 'Reachable, but it did not ask for sign-in',
  unknown: 'This browser cannot reach the endpoint',
};
type AuthVariant = 'oauth' | 'apikey';

export const CLAUDE_CALLBACK_URI = 'https://claude.ai/api/mcp/auth_callback';
const CLIENT_CHOICE_KEY_PREFIX = 'df-mcp-connect-client.';

export const MCP_CLIENTS: ReadonlyArray<{ id: McpClientId; label: string }> = [
  { id: 'claude', label: 'Claude' },
  { id: 'claude-code', label: 'Claude Code' },
  { id: 'cursor', label: 'Cursor' },
  { id: 'chatgpt', label: 'ChatGPT' },
  { id: 'vscode', label: 'VS Code' },
  { id: 'json', label: 'Your own' },
];

export function clientName(id: McpClientId): string {
  return id === 'json'
    ? 'Your agent'
    : (MCP_CLIENTS.find(c => c.id === id)?.label ?? '');
}

/** The Connect tab of this server opens on this client. */
export function rememberClient(server: string, id: McpClientId): void {
  try {
    localStorage.setItem(CLIENT_CHOICE_KEY_PREFIX + server, id);
  } catch {
    /* storage blocked — the choice holds for this visit */
  }
}

const API_KEY_HEADER = 'X-DreamFactory-API-Key';
const NO_KEY = 'YOUR_API_KEY';
/** Clients whose panel has a real API-key variant (headers are possible). */
const KEY_CAPABLE_CLIENTS: ReadonlySet<McpClientId> = new Set<McpClientId>([
  'claude-code',
  'cursor',
  'vscode',
  'json',
]);
const POLL_MS = 3_000;

interface ApiLine {
  name: string;
  label: string;
  words: TranslatableText;
}

/** What the page says about the chosen client and role. */
interface Reach {
  sentence: string;
  /** One line per API, from two on. */
  apis: ApiLine[];
  personal: PersonalTable[];
}

function randomHex64(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

@Component({
  selector: 'df-mcp-connect',
  standalone: true,
  templateUrl: './df-mcp-connect.component.html',
  styleUrls: ['./df-mcp-connect.component.scss'],
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatDialogModule,
    MatFormFieldModule,
    MatSelectModule,
    TranslocoPipe,
    DfAlertComponent,
    DfDisclosureComponent,
    DfMcpPersonalComponent,
  ],
})
export class DfMcpConnectComponent implements OnInit, OnChanges, OnDestroy {
  @Input({ required: true }) store!: McpEditorStore;
  @Input({ required: true }) mcpUrl!: string;
  @Input() address: McpAddress | null = null;
  /** The APIs behind the server are known. */
  @Input() loading = false;
  @Output() goToTab = new EventEmitter<McpTab>();

  readonly claudeCallback = CLAUDE_CALLBACK_URI;
  readonly clients = MCP_CLIENTS;

  readonly PROBE_TEXT = PROBE_TEXT;
  readonly identityLabel = identityLabel;
  probe: ProbeState = 'pending';
  secretRevealed = false;

  /** What this person picked here before; null = nothing yet. */
  private chosenClient: McpClientId | null = null;
  private chosenAuth: AuthVariant | null = null;

  context: McpContext | null = null;
  who: Identity = ADMIN_IDENTITY;
  reach: Reach | null = null;
  creatingKey = false;

  live: LiveLine | null = null;
  private calls: number | null = null;
  private before: number | null = null;
  private last: { name: string; at: Date } | null = null;
  private arrivedAt: Date | null = null;

  private polling?: Subscription;
  private reading?: Subscription;

  constructor(
    private snackbarService: DfSnackbarService,
    public presentation: DfPresentationService,
    private contexts: McpContextService,
    private api: McpAgentApiService,
    private accessApi: DfMcpAccessApiService,
    private dialog: MatDialog
  ) {}

  ngOnInit(): void {
    this.restoreClientChoice();
    this.runProbe();
    this.watchCalls();
  }

  /** The shell keeps this component across same-route service switches;
   *  a new endpoint URL means per-service state must reset and re-probe. */
  ngOnChanges(changes: SimpleChanges): void {
    const url = changes['mcpUrl'];
    if (changes['store'] && !changes['store'].firstChange) {
      this.secretRevealed = false;
      this.chosenAuth = null;
      this.context = null;
      this.reach = null;
      this.who = ADMIN_IDENTITY;
      this.calls = this.before = this.last = this.arrivedAt = null;
      this.restoreClientChoice();
      this.watchCalls();
    }
    if (url && !url.firstChange) {
      this.probe = 'pending';
      this.runProbe();
    }
    if (!this.loading) this.readContext();
  }

  ngOnDestroy(): void {
    this.polling?.unsubscribe();
    this.reading?.unsubscribe();
  }

  private runProbe(): void {
    // Raw fetch on purpose: DF's HTTP interceptors would attach a session
    // token; the probe must see what an unauthenticated client sees. Only a
    // 401/403 challenge proves auth is enforced — any other HTTP response
    // (200/400/405/…) is merely "reachable" with no auth claim.
    if (this.store?.service.isActive === false) {
      this.probe = 'stopped';
      return;
    }
    const url = this.mcpUrl;
    fetch(url, { method: 'GET', credentials: 'omit' })
      .then(res => {
        if (url !== this.mcpUrl) return;
        this.probe = res.status === 401 || res.status === 403 ? 'auth' : 'open';
      })
      .catch(() => {
        if (url === this.mcpUrl) this.probe = 'unknown';
      });
  }

  /* ------------------------------ whose access ----------------------------- */
  private readContext(fresh = false, select?: number): void {
    if (this.store.isSystemMcp) return;
    this.reading?.unsubscribe();
    this.reading = this.contexts.load(this.store, fresh).subscribe(context => {
      this.context = context;
      const made = this.store.createdApiKey;
      const keep = context.identities.find(i => i.id === this.who.id);
      this.who =
        context.identities.find(
          i => (made && i.apiKey === made) || (select && i.roleId === select)
        ) ??
        keep ??
        context.identities[0] ??
        ADMIN_IDENTITY;
      this.noteLast(context.access);
      this.describe();
      this.refreshLive();
    });
  }

  /** Those the choice offers: a sign-in can also be an administrator's. */
  get identities(): Identity[] {
    const all = this.context?.identities ?? [];
    return this.keyMode && all.length ? all : [...all, ADMIN_IDENTITY];
  }

  setWho(id: string): void {
    this.who =
      this.identities.find(identity => identity.id === id) ?? ADMIN_IDENTITY;
    this.describe();
  }

  private describe(): void {
    if (!this.context) return;
    const cfg = this.store.savedCfg;
    const apis = savedApis(this.store);
    const reach = reachOf(cfg, apis, this.who.rows, this.context.tables);
    this.reach = {
      sentence: reachSentence(this.clientLabel, reach),
      apis:
        apis.length < 2
          ? []
          : apis.map(api => ({
              name: api.name,
              label: api.label || api.name,
              words: describeAccess(
                rowsThroughServer(this.who.rows, cfg, api),
                api.name,
                this.context?.tables.get(api.name) ?? []
              ),
            })),
      personal: personalIn(reach, this.context.personal),
    };
  }

  get clientLabel(): string {
    return clientName(this.selectedClient);
  }

  /** The snippet needs a key and this role has none. */
  get needsKey(): boolean {
    return this.keyMode && !!this.who.roleId && !this.who.apiKey;
  }

  createKey(): void {
    const { roleId, name } = this.who;
    if (!roleId || this.creatingKey) return;
    this.creatingKey = true;
    this.accessApi
      .createAppKey(`${this.store.service.label}, ${name}`, roleId)
      .subscribe({
        next: key => {
          this.creatingKey = false;
          this.store.createdApiKey = key;
          this.readContext(true, roleId);
        },
        error: err => {
          this.creatingKey = false;
          this.snackbarService.openSnackBar(
            normalizeError(err).message,
            'error'
          );
        },
      });
  }

  readonly trackById = (_: number, item: { id: string }): string => item.id;
  readonly trackByName = (_: number, item: { name: string }): string =>
    item.name;

  /* ------------------------------ first call ------------------------------ */
  /** Reads the calls once, and again and again only while one is expected. */
  private watchCalls(): void {
    this.polling?.unsubscribe();
    const store = this.store;
    const expected = store.copied;
    this.polling = (expected ? timer(0, POLL_MS) : of(0))
      .pipe(
        filter(n => n === 0 || !document.hidden),
        exhaustMap(() => this.api.usage(store.service.id)),
        map(usage => (usage ? clientCalls(usage) - store.ownCalls : null)),
        // One failed read in between says nothing.
        filter(calls => calls !== null || this.calls === null),
        tap(calls => this.noteCalls(calls)),
        takeWhile(() => !this.arrivedAt)
      )
      .subscribe();
  }

  private noteCalls(calls: number | null): void {
    this.calls = calls;
    this.before ??= calls;
    if (calls !== null && this.before !== null && calls > this.before) {
      this.arrivedAt = new Date();
      this.last = null;
      this.accessApi.access(this.store.service.id).subscribe(access => {
        this.noteLast(access);
        this.refreshLive();
      });
    }
    this.refreshLive();
  }

  private noteLast(access: McpAccess | null): void {
    const seen = (access?.roles ?? [])
      .map(role => ({
        // The report knows a deleted role only by its number.
        name: /^#\d+$/.test(role.name) ? 'a deleted role' : role.name,
        at: parseDfDate(role.last_seen),
      }))
      .filter((r): r is { name: string; at: Date } => !!r.at)
      .sort((a, b) => b.at.getTime() - a.at.getTime());
    this.last = seen[0] ?? null;
  }

  private refreshLive(): void {
    if (this.before === null && this.calls === null && !this.polling) return;
    this.live = liveLine({
      calls: this.calls,
      before: this.before ?? 0,
      expecting: this.store.copied,
      client: this.clientLabel,
      last: this.calls ? this.last : null,
      arrivedAt: this.arrivedAt,
    });
  }

  readonly LIVE_LIGHT = {
    none: 'open',
    waiting: 'warn',
    works: 'ok',
    failed: 'open',
    unknown: 'idle',
  };

  /* --------------------------- zero-tools banner -------------------------- */
  /** Gated on the catalog load so it never flashes while counts are a guess. */
  get zeroTools(): boolean {
    return this.store.countKnown && this.store.savedTotalTools() === 0;
  }

  dismissReconnect(): void {
    this.store.reconnectBanner = false;
    this.store.touch();
  }

  /* -------------------------------- copies ------------------------------- */
  private doCopy(text: string): void {
    const done = navigator.clipboard?.writeText(text);
    if (!done) {
      this.snackbarService.openSnackBar(
        'This browser does not let the page copy. Select the text instead.',
        'warning'
      );
      return;
    }
    done.then(
      () => this.snackbarService.openSnackBar('Copied.', 'success'),
      () =>
        this.snackbarService.openSnackBar(
          'This browser does not let the page copy. Select the text instead.',
          'warning'
        )
    );
  }

  /** From here on a call is expected. */
  copyForClient(text: string): void {
    this.doCopy(text);
    this.expectCall();
    this.store.touch();
  }

  private expectCall(): void {
    const waiting = this.store.copied && !this.arrivedAt;
    this.store.copied = true;
    if (waiting) return;
    if (this.arrivedAt) this.before = this.calls;
    this.arrivedAt = null;
    this.watchCalls();
    this.refreshLive();
  }

  copyEndpointUrl(): void {
    this.copyForClient(this.mcpUrl);
  }

  copyClientId(): void {
    this.copyForClient(this.store.cfg.oauthClientId);
  }

  copySecret(): void {
    this.copyForClient(this.store.cfg.oauthClientSecret);
  }

  copyAddressRequest(): void {
    if (this.address) this.doCopy(addressRequest(this.address));
  }

  /* -------------------------------- OAuth -------------------------------- */
  get secretDisplay(): string {
    if (this.secretRevealed && !this.presentation.on) {
      return this.store.cfg.oauthClientSecret || 'none yet';
    }
    return this.store.cfg.oauthClientSecret ? '••••••••••••••••' : 'none yet';
  }

  toggleSecret(): void {
    this.secretRevealed = !this.secretRevealed;
  }

  regenerateSecret(): void {
    mcpConfirm(this.dialog, {
      title: 'Regenerate the client secret?',
      text: 'Clients using the old secret stop connecting once you save.',
      action: 'Regenerate',
    }).subscribe(yes => {
      if (!yes) return;
      this.store.cfg.oauthClientSecret = randomHex64();
      this.store.touch(); // dirty bar picks it up — the shell owns Save
      this.snackbarService.openSnackBar(
        'New client secret generated. Save to apply.',
        'success'
      );
    });
  }

  /* ------------------------------- clients ------------------------------- */
  private get clientChoiceKey(): string {
    return CLIENT_CHOICE_KEY_PREFIX + (this.store.service?.name ?? '');
  }

  /** Claude's apps come from the internet; on an address they cannot open, the
   *  client that runs on this network is the one to begin with. */
  get selectedClient(): McpClientId {
    return (
      this.chosenClient ??
      (isPublicAddress(this.origin) ? 'claude' : 'claude-code')
    );
  }

  /** Claude and ChatGPT themselves, not a program on somebody's computer. */
  get cannotReach(): boolean {
    return (
      !KEY_CAPABLE_CLIENTS.has(this.selectedClient) &&
      !isPublicAddress(this.origin)
    );
  }

  private restoreClientChoice(): void {
    this.chosenClient = null;
    try {
      const v = localStorage.getItem(this.clientChoiceKey);
      this.chosenClient = this.clients.find(c => c.id === v)?.id ?? null;
    } catch {
      /* storage blocked — default stands */
    }
  }

  selectClient(id: McpClientId): void {
    this.chosenClient = id;
    rememberClient(this.serviceName, id);
    this.describe();
    this.refreshLive();
  }

  get showAuthToggle(): boolean {
    return (
      this.store.cfg.allowApiKeyAuth &&
      KEY_CAPABLE_CLIENTS.has(this.selectedClient)
    );
  }

  /** A key that is there already works at once; a sign-in takes a person. */
  get authVariant(): AuthVariant {
    return (
      this.chosenAuth ??
      (this.context?.identities.some(i => i.apiKey) ? 'apikey' : 'oauth')
    );
  }

  setAuthVariant(v: AuthVariant): void {
    this.chosenAuth = v;
    if (v === 'apikey' && !this.who.roleId) {
      this.setWho(this.context?.identities[0]?.id ?? '');
    }
  }

  /** True when the current panel should render its API-key variant. */
  get keyMode(): boolean {
    return this.showAuthToggle && this.authVariant === 'apikey';
  }

  /* ------------------------------- snippets ------------------------------ */
  get serviceName(): string {
    return this.store.service?.name ?? '';
  }

  /** Instance origin, derived from the endpoint URL the shell hands us. */
  get origin(): string {
    return this.mcpUrl.replace(/\/mcp\/[^/]*\/?$/, '');
  }

  get legacyAlias(): string {
    return `${this.origin}/api/v2/${this.serviceName}/_mcp`;
  }

  get claudeCallbackAdded(): boolean {
    return this.store.cfg.redirectUris.includes(CLAUDE_CALLBACK_URI);
  }

  addClaudeCallback(): void {
    if (this.claudeCallbackAdded) return;
    this.store.cfg.redirectUris.push(CLAUDE_CALLBACK_URI);
    this.store.touch(); // saved with the form via the dirty bar
    this.snackbarService.openSnackBar(
      "Added Claude's callback. Save to apply.",
      'success'
    );
  }

  get apiKeyValue(): string {
    return this.who.apiKey || this.store.createdApiKey || NO_KEY;
  }

  get hasKey(): boolean {
    return this.apiKeyValue !== NO_KEY;
  }

  /** On screen a key is dots; the copy has the real one. */
  shown(text: string): string {
    return maskSecretsIn(text, [
      this.apiKeyValue === NO_KEY ? null : this.apiKeyValue,
    ]);
  }

  /** The one thing to copy for the chosen client. */
  get snippet(): { where: string; text: string } {
    switch (this.selectedClient) {
      case 'claude-code':
        return { where: 'Run in a terminal', text: this.claudeCodeSnippet };
      case 'cursor':
        return {
          where: 'Goes into ~/.cursor/mcp.json',
          text: this.cursorSnippet,
        };
      case 'vscode':
        return { where: 'Run in a terminal', text: this.vscodeSnippet };
      case 'json':
        return {
          where: 'For any client that reads mcpServers',
          text: this.genericSnippet,
        };
      case 'chatgpt':
        return {
          where: 'In ChatGPT: Settings, Connectors, Create',
          text: this.mcpUrl,
        };
      default:
        return {
          where: 'In Claude: Settings, Connectors, Add custom connector',
          text: this.mcpUrl,
        };
    }
  }

  get claudeCodeSnippet(): string {
    const base = `claude mcp add --transport http ${this.serviceName} ${this.mcpUrl}`;
    return this.keyMode
      ? `${base} --header "${API_KEY_HEADER}: ${this.apiKeyValue}"`
      : base;
  }

  private serverEntry(withType: boolean): Record<string, unknown> {
    const entry: Record<string, unknown> = withType
      ? { type: 'http', url: this.mcpUrl }
      : { url: this.mcpUrl };
    if (this.keyMode) {
      entry['headers'] = { [API_KEY_HEADER]: this.apiKeyValue };
    }
    return entry;
  }

  get cursorSnippet(): string {
    return JSON.stringify(
      { mcpServers: { [this.serviceName]: this.serverEntry(false) } },
      null,
      2
    );
  }

  get vscodeSnippet(): string {
    const entry = { name: this.serviceName, ...this.serverEntry(true) };
    return `code --add-mcp '${JSON.stringify(entry)}'`;
  }

  get genericSnippet(): string {
    return JSON.stringify(
      { mcpServers: { [this.serviceName]: this.serverEntry(true) } },
      null,
      2
    );
  }
}
