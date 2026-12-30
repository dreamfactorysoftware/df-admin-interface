/**
 * Connect tab: pick the client and whose access it gets, see what it can do,
 * copy one thing, and watch the first call arrive. The credentials follow
 * below. The shell owns Save; this tab only mutates the draft via the store
 * (secret, redirect URIs) and lets the dirty bar pick it up.
 */
import { CommonModule } from '@angular/common';
import {
  Component,
  ElementRef,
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
import { MatMenuModule } from '@angular/material/menu';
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
import { TableReadersService } from 'src/app/adf-data-explorer/services/table-readers.service';
import { PersonRecord } from 'src/app/adf-data-explorer/table-readers';
import { AccessRow } from 'src/app/shared/access/access-rule';
import { describeAccess } from 'src/app/shared/access/access-words';
import { DfCallerValuesComponent } from 'src/app/shared/access/df-caller-values.component';
import { callerOf, Who } from 'src/app/shared/access/real-values';
import { DfRequestTextComponent } from 'src/app/shared/components/df-request-text/df-request-text.component';
import { DfServerAddressComponent } from 'src/app/shared/access/df-server-address.component';
import { DfAlertComponent } from 'src/app/shared/components/df-alert/df-alert.component';
import { DfDisclosureComponent } from 'src/app/shared/components/df-disclosure/df-disclosure.component';
import { draftDoor } from 'src/app/shared/shell/doors';
import { DfMayOpenService } from 'src/app/shared/shell/may-open.service';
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
import { inText } from 'src/app/shared/calls/when';
import { McpAgentApiService } from '../mcp-agent-api.service';
import {
  ADMIN_IDENTITY,
  Identity,
  McpContext,
  McpContextService,
  PersonalTable,
  identityLabel,
  maskedThrough,
  personalIn,
  realThrough,
  savedApis,
  whoFor,
} from '../mcp-context.service';
import { mcpConfirm } from '../df-mcp-confirm-dialog.component';
import { DfMcpPersonalComponent } from '../df-mcp-personal.component';
import { DfMcpCommentsComponent } from '../df-mcp-comments.component';
import { DfMcpProofComponent, proofCall } from '../df-mcp-proof.component';
import { DfMcpToolListComponent } from '../df-mcp-tool-list.component';
import { openTry } from '../df-mcp-try/df-mcp-try.component';
import {
  CHATGPT_TOOLS,
  McpClientId,
  clientName,
  firstClient,
  fromInternet,
  goesTo,
  modelIsHere,
  rememberClient,
  rememberModelHere,
  rememberedClient,
} from '../mcp-client-choice';
import { DfMcpClientChoiceComponent } from '../df-mcp-client-choice.component';
import { McpTab } from '../df-mcp-details/df-mcp-details.component';
import {
  McpServedTool,
  isLoopback,
  isPublicAddress,
  isWriteCapableCustomTool,
} from '../mcp-effective';
import { McpPaidService } from '../mcp-paid.service';
import { reachOf, reachSentence, rowsThroughServer } from '../mcp-reach';
import { McpEditorStore } from '../mcp-store';
import { ToolLine, toolLines } from '../mcp-tool-words';
import { LiveLine, clientCalls, liveLine } from '../mcp-usage-view';

/**
 * 'auth'    → an HTTP 401/403: reachable AND the sign-in challenge is live.
 * 'open'    → any other HTTP response: reachable, but NO auth claim is made.
 * 'seen'    → something answers there, but this page may not read what.
 * 'unknown' → network failure.
 */
type ProbeState = 'stopped' | 'pending' | 'auth' | 'open' | 'seen' | 'unknown';
const PROBE_TEXT: Record<ProbeState, string> = {
  pending: 'Checking the endpoint…',
  stopped: 'Stopped. Nobody can connect.',
  auth: 'Reachable, asks for a sign-in or a key',
  open: 'Reachable, but it did not ask for sign-in',
  seen: 'Reachable',
  unknown: 'This browser cannot reach the endpoint',
};
type AuthVariant = 'oauth' | 'apikey';

export const CLAUDE_CALLBACK_URI = 'https://claude.ai/api/mcp/auth_callback';
const API_KEY_HEADER = 'X-DreamFactory-API-Key';
const NO_KEY = 'YOUR_API_KEY';
/** Programs that send a key, and can do nothing else as they are set up here. */
const KEY_ONLY: ReadonlySet<McpClientId> = new Set(['claude-desktop', 'goose']);
/** Lets Claude Desktop reach a server that is not on the internet. Tested with
 *  this version. */
const HELPER = 'mcp-remote@0.18.3';
const POLL_MS = 3_000;
/** The tool the page offers to try. */

interface ApiLine {
  name: string;
  label: string;
  words: TranslatableText;
}

interface SignIn {
  /** Those with the role; null when not known, or where it is no role. */
  who: string[] | null;
  /** Those it can be given to. */
  others: PersonRecord[];
  /** What signing in as an administrator opens, where that differs. */
  admin: string;
}

/** What the page says about the chosen client and role. */
interface Reach {
  reach: ReturnType<typeof reachOf>;
  /** One line per API, from two on. */
  apis: ApiLine[];
  personal: PersonalTable[];
  /** Whether they come masked with this role. */
  masked: boolean | null;
  /** Some of it is as stored until somebody decides. */
  undecided: boolean;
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
    MatMenuModule,
    MatSelectModule,
    TranslocoPipe,
    DfAlertComponent,
    DfCallerValuesComponent,
    DfDisclosureComponent,
    DfMcpClientChoiceComponent,
    DfMcpPersonalComponent,
    DfMcpCommentsComponent,
    DfMcpProofComponent,
    DfMcpToolListComponent,
    DfRequestTextComponent,
    DfServerAddressComponent,
  ],
})
export class DfMcpConnectComponent implements OnInit, OnChanges, OnDestroy {
  @Input({ required: true }) store!: McpEditorStore;
  @Input({ required: true }) mcpUrl!: string;
  @Input() address: McpAddress | null = null;
  /** The APIs behind the server are known. */
  @Input() loading = false;
  /** Whether the saved server runs. */
  @Input() running = true;
  @Output() goToTab = new EventEmitter<McpTab>();

  readonly claudeCallback = CLAUDE_CALLBACK_URI;

  readonly PROBE_TEXT = PROBE_TEXT;
  readonly identityLabel = identityLabel;
  probe: ProbeState = 'pending';
  secretRevealed = false;

  /** What this person picked here before; null = nothing yet. */
  private chosenClient: McpClientId | null = null;
  private chosenAuth: AuthVariant | null = null;

  context: McpContext | null = null;
  /** Kept for the whole page: its headline is about the same one. */
  get who(): Identity {
    return this.store.who() ?? ADMIN_IDENTITY;
  }
  set who(who: Identity) {
    this.store.who.set(who);
  }
  reach: Reach | null = null;
  creatingKey = false;

  live: LiveLine | null = null;
  private calls: number | null = null;
  private before: number | null = null;
  private last: { name: string; at: Date } | null = null;
  private arrivedAt: Date | null = null;
  /** The last call from this admin interface that worked; undefined = not looked up. */
  private tested?: Date | null;

  private polling?: Subscription;
  private reading?: Subscription;

  constructor(
    private snackbarService: DfSnackbarService,
    public presentation: DfPresentationService,
    private contexts: McpContextService,
    private api: McpAgentApiService,
    private accessApi: DfMcpAccessApiService,
    private dialog: MatDialog,
    private readers: TableReadersService,
    private paid: McpPaidService,
    private may: DfMayOpenService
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
      this.calls = this.before = this.last = this.arrivedAt = null;
      this.tested = undefined;
      this.lastClient = undefined;
      this.proofFirst = false;
      this.restoreClientChoice();
      this.watchCalls();
    }
    if (url && !url.firstChange) {
      this.probe = 'pending';
      this.runProbe();
    }
    const { running } = changes;
    const switched = !!running && !running.firstChange && !changes['store'];
    if (switched) {
      this.probe = 'pending';
      this.runProbe();
    }
    // Keys can be stopped or started together with the server.
    if (!this.loading) this.readContext(switched);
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
      .catch(async () => {
        // Another address of this server may answer without letting this page
        // read it.
        const seen = await fetch(url, {
          mode: 'no-cors',
          credentials: 'omit',
        }).then(
          () => true,
          () => false
        );
        if (url === this.mcpUrl) this.probe = seen ? 'seen' : 'unknown';
      });
  }

  /* ------------------------------ whose access ----------------------------- */
  readContext(fresh = false, select?: number): void {
    if (this.store.isSystemMcp) return;
    this.reading?.unsubscribe();
    this.reading = this.contexts.load(this.store, fresh).subscribe(context => {
      this.context = context;
      this.store.context.set(context);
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
      this.readPeople(fresh);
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

  /** Who can sign in and gets just what is said above, and who gets more. */
  signIn: SignIn | null = null;
  giving = false;
  private people: PersonRecord[] | null = null;

  private readPeople(fresh = false): void {
    this.readers.rights(fresh).subscribe(({ people }) => {
      this.people = people;
      this.describeSignIn();
    });
  }

  private describeSignIn(): void {
    this.signIn = null;
    if (!this.context) return;
    const { roleId, keyId } = this.who;
    const reach = (rows: AccessRow[]) =>
      reachSentence(
        this.clientLabel,
        reachOf(
          this.store.savedCfg,
          savedApis(this.store),
          rows,
          this.context?.tables ?? new Map(),
          this.context?.unasked
        )
      );
    const admin = reach(ADMIN_IDENTITY.rows);
    const people = this.people?.filter(({ active }) => active) ?? null;
    const has = (p: PersonRecord) => !!roleId && p.roleIds.includes(roleId);
    this.signIn = {
      who:
        roleId === null || !people
          ? null
          : people.filter(has).map(({ name }) => name),
      // A role is given for one key.
      others: keyId ? (people ?? []).filter(p => !has(p)) : [],
      admin: roleId === null || admin === reach(this.who.rows) ? '' : admin,
    };
  }

  /** "Paula and Tom", "Paula, Tom and 3 more" */
  signInWords(names: string[]): string {
    if (!names.length) {
      return `Nobody has the role ${this.who.name} to sign in with yet.`;
    }
    const all =
      names.length > 3
        ? [...names.slice(0, 2), `${names.length - 2} more`]
        : names;
    const list = all.join(', ').replace(/, ([^,]*)$/, ' and $1');
    return `${this.running ? '' : 'Once it runs, '}${list} can sign in with this role.`;
  }

  giveRole(person: PersonRecord): void {
    const { roleId, keyId, name } = this.who;
    if (!roleId || !keyId || this.giving) return;
    this.giving = true;
    this.accessApi.giveRole(person.id, roleId, keyId).subscribe({
      next: () => {
        this.giving = false;
        this.snackbarService.openSnackBar(
          `${person.name} can sign in as ${name}.`,
          'success'
        );
        this.readPeople(true);
      },
      error: err => {
        this.giving = false;
        const { message } = normalizeError(err);
        this.snackbarService.openSnackBar(
          /^Multiple user-to-app/.test(message)
            ? `${person.name} already has another role for this key. It is changed on their own page.`
            : message,
          'error'
        );
      },
    });
  }

  /** Whom the switch for real values is about; null where there is none. */
  valuesOf: Who | null = null;

  private describe(): void {
    this.valuesOf = null;
    this.describeSignIn();
    if (!this.context) return;
    const cfg = this.store.savedCfg;
    const apis = savedApis(this.store);
    const reach = reachOf(
      cfg,
      apis,
      this.who.rows,
      this.context.tables,
      this.context.unasked
    );
    this.proofTool =
      proofCall(this.store, this.context, this.who, api => this.paid.costs(api))
        ?.tool ?? '';
    const { id } = this.store.service;
    const { values } = this.context;
    const who = whoFor(id, this.who);
    const caller = values?.byCaller ? callerOf(values, who) : null;
    if (caller) this.valuesOf = who;
    const personal = personalIn(reach, this.context.personal);
    const real = realThrough(values, id, this.who, personal);
    this.reach = {
      reach,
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
      personal: real?.length ? real : personal,
      masked: real ? !real.length : maskedThrough(values, id, this.who),
      undecided: !!caller?.waiting?.length,
    };
  }

  /** Always about the client that is chosen now. */
  /** Until the server, or the key, runs, nobody can do any of it. */
  get once(): string {
    return !this.running
      ? 'Once it runs, '
      : this.keyMode && this.who.stopped
        ? 'Once the key runs, '
        : '';
  }

  sentence({ reach }: Reach): string {
    return `${this.once}${reachSentence(this.clientLabel, reach)}`;
  }

  /** What keeps the chosen way from working; it stands above the text to
   *  copy. */
  get signInWaits(): boolean {
    return !!this.address?.differs && !this.keyMode;
  }

  /** Programs of one's own can send a key; Claude and ChatGPT sign in. */
  get canUseKey(): boolean {
    return !fromInternet(this.selectedClient) && !this.store.isSystemMcp;
  }

  /** A role without a key cannot be shown; neither can a stopped server. */
  get canProve(): boolean {
    return (
      this.running &&
      !this.store.isSystemMcp &&
      (this.who.roleId === null ||
        (!!this.who.apiKey && this.store.savedCfg.allowApiKeyAuth))
    );
  }

  choosing = false;

  setRoleChoice(on: boolean): void {
    if (this.choosing) return;
    this.choosing = true;
    this.api.setRoleChoice(this.store, on).subscribe({
      next: () => (this.choosing = false),
      error: err => {
        this.choosing = false;
        this.snackbarService.openSnackBar(normalizeError(err).message, 'error');
      },
    });
  }

  /** With a key, the server's own address does not matter. */
  useKey(): void {
    if (this.store.cfg.allowApiKeyAuth) this.setAuthVariant('apikey');
    else this.allowKeys(() => this.setAuthVariant('apikey'));
  }

  allowKeys(then: () => void = () => undefined): void {
    if (this.creatingKey) return;
    this.creatingKey = true;
    this.api.allowKeys(this.store).subscribe({
      next: () => {
        this.creatingKey = false;
        this.snackbarService.openSnackBar('API keys are allowed.', 'success');
        then();
      },
      error: err => {
        this.creatingKey = false;
        this.snackbarService.openSnackBar(normalizeError(err).message, 'error');
      },
    });
  }

  get clientLabel(): string {
    return clientName(this.selectedClient);
  }

  /** The snippet needs a key and this role has none. */
  get needsKey(): boolean {
    return this.keyMode && !!this.who.roleId && !this.who.apiKey;
  }

  /** Without it the copied text would get no answer. */
  startKey(): void {
    const { keyId, keyName, roleId } = this.who;
    if (keyId === null || this.creatingKey) return;
    this.creatingKey = true;
    this.api.startKeys([{ id: keyId, name: keyName }]).subscribe(stopped => {
      this.creatingKey = false;
      this.snackbarService.openSnackBar(
        stopped.length
          ? `${keyName} could not be started.`
          : `${keyName} is running.`,
        stopped.length ? 'error' : 'success'
      );
      if (!stopped.length) this.readContext(true, roleId ?? undefined);
    });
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
  readonly trackByPerson = (_: number, { id }: PersonRecord): number => id;
  readonly usersRoute = '/admin-settings/users';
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
        exhaustMap(() => this.api.clientUsage(store.service)),
        tap(usage => (this.lastClient = usage?.last)),
        map(
          usage =>
            usage &&
            clientCalls(usage) -
              // Where calls are listed one by one, tests are left out already.
              (usage.last === undefined ? store.ownCalls : 0)
        ),
        // One failed read in between says nothing.
        filter(calls => calls !== null || this.calls === null),
        tap(calls => this.noteCalls(calls)),
        takeWhile(() => !this.arrivedAt)
      )
      .subscribe();
  }

  /** Undefined where the server does not list tool calls. */
  private lastClient?: { name: string; at: Date } | null;

  private noteCalls(calls: number | null): void {
    this.calls = calls;
    if (calls === 0 && this.tested === undefined) {
      this.tested = null;
      this.api.lastTest(this.store.service.name).subscribe(at => {
        this.tested = at;
        this.refreshLive();
      });
    }
    this.before ??= calls;
    if (calls !== null && this.before !== null && calls > this.before) {
      this.arrivedAt = new Date();
      this.last = null;
      this.accessApi.access(this.store.service).subscribe(access => {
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

  /** One row that it gets stands above the set-up: it was just made, or
   *  somebody has called. An answer that stands there stays where it is. */
  proofFirst = false;
  private readonly openedAt = new Date();

  readonly when = (date: Date): string => inText(date);
  readonly over = (date: Date): boolean => date.getTime() < Date.now();

  get hasCalled(): boolean {
    return !!this.calls;
  }

  private place(): void {
    const tried = this.store.tried();
    if (tried && tried.at >= this.openedAt) return;
    this.proofFirst = this.canProve && (this.store.created || this.hasCalled);
  }

  private refreshLive(): void {
    this.place();
    if (this.before === null && this.calls === null && !this.polling) return;
    this.live = liveLine({
      calls: this.calls,
      before: this.before ?? 0,
      // Another client has nothing yet to call with.
      expecting:
        this.store.copied &&
        (this.store.copiedFor ?? this.selectedClient) === this.selectedClient,
      client: this.clientLabel,
      last: this.calls ? (this.lastClient ?? this.last) : null,
      arrivedAt: this.arrivedAt,
      tested: this.tested,
    });
  }

  private readonly LIVE_LIGHT = {
    none: 'warn',
    waiting: 'warn',
    works: 'ok',
    failed: 'open',
    unknown: 'idle',
  };

  /** An earlier call is no sign that the server answers now. */
  liveLight(state: LiveLine['state']): string {
    return state === 'works' && this.store.answers === false
      ? 'idle'
      : this.LIVE_LIGHT[state];
  }

  /* ------------------------------ its tools ------------------------------- */
  private proofTool = '';
  private linesOf?: { catalog: unknown; lines: ToolLine[] };

  get toolLines(): ToolLine[] {
    const { serverCatalog: catalog } = this.store;
    if (this.linesOf?.catalog !== catalog) {
      const custom = new Map(
        (this.store.savedCfg.customTools ?? []).map((t: any) => [t?.name, t])
      );
      this.linesOf = {
        catalog,
        lines: toolLines(catalog?.tools ?? [], name =>
          custom.has(name)
            ? isWriteCapableCustomTool(custom.get(name))
            : !/^(get_|list_|search_|describe_)/.test(name)
        ),
      };
    }
    return this.linesOf.lines;
  }

  get toolNote(): string {
    return this.store.serverCatalog?.lazy
      ? 'The client gets these and finds the others with them.'
      : '';
  }

  /** Whose call stands above the list: made, or offered. */
  get shownTool(): string {
    return this.canProve && this.context ? this.proofTool : '';
  }

  /** Whose answer stands there: only after a press. */
  get triedTool(): string {
    return this.store.tried()?.who === this.who.id ? this.shownTool : '';
  }

  /** A draft for one more key that gets the same. */
  get another() {
    const door = draftDoor({ kind: 'agent', like: `key:${this.who.keyId}` });
    return this.who.keyId && this.may.mayOpen(door.path) ? door : null;
  }

  tryCall(tool: string): void {
    openTry(this.dialog, { store: this.store, tool, as: this.who.id })
      ?.afterClosed()
      .subscribe(() => {
        this.tested = undefined;
        this.noteCalls(this.calls);
      });
  }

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
    this.store.copiedFor = this.selectedClient;
    this.store.copied = true;
    if (waiting) {
      this.refreshLive();
      return;
    }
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

  askingAddress = false;
  readonly addressRequest = addressRequest;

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
      title: 'Replace the client secret?',
      text: 'Clients using the old secret stop connecting once you save.',
      action: 'Replace secret',
    }).subscribe(yes => {
      if (!yes) return;
      this.store.cfg.oauthClientSecret = randomHex64();
      this.store.touch(); // dirty bar picks it up — the shell owns Save
      this.snackbarService.openSnackBar(
        'New client secret made. Save to apply.',
        'success'
      );
    });
  }

  /* ------------------------------- clients ------------------------------- */
  get selectedClient(): McpClientId {
    return this.chosenClient ?? firstClient(this.origin);
  }

  /** claude.ai and ChatGPT themselves, not a program on somebody's computer. */
  get cannotReach(): boolean {
    return fromInternet(this.selectedClient) && !isPublicAddress(this.origin);
  }

  private restoreClientChoice(): void {
    this.chosenClient = rememberedClient(this.serviceName);
    this.modelHere = modelIsHere(this.serviceName);
  }

  /** Somebody said that the model runs in this network. */
  modelHere = false;

  setModelHere(here: boolean): void {
    this.modelHere = here;
    rememberModelHere(this.serviceName, here);
  }

  /** Who gets what is read. Nothing is said where nothing can be read. */
  get goes() {
    return this.reach?.reach.apis.some(({ reached }) => reached)
      ? goesTo(this.selectedClient, this.modelHere)
      : null;
  }

  selectClient(id: McpClientId): void {
    this.chosenClient = id;
    rememberClient(this.serviceName, id);
    this.describe();
    this.refreshLive();
  }

  get lacksChatGptTools(): boolean {
    return (
      this.selectedClient === 'chatgpt' &&
      CHATGPT_TOOLS.some(tool => this.store.savedCfg.disabledTools.has(tool))
    );
  }

  turningOn = false;

  turnOnChatGptTools(): void {
    if (this.turningOn) return;
    this.turningOn = true;
    this.api.turnOnTools(this.store, CHATGPT_TOOLS).subscribe({
      next: () => (this.turningOn = false),
      error: err => {
        this.turningOn = false;
        this.snackbarService.openSnackBar(normalizeError(err).message, 'error');
      },
    });
  }

  get showAuthToggle(): boolean {
    return (
      this.store.cfg.allowApiKeyAuth &&
      !KEY_ONLY.has(this.selectedClient) &&
      !fromInternet(this.selectedClient)
    );
  }

  /** It goes in with a key, which this server does not take yet. */
  get lacksKeys(): boolean {
    return KEY_ONLY.has(this.selectedClient) && !this.store.cfg.allowApiKeyAuth;
  }

  /** Whoever is on the same network could read what goes along. */
  get unencrypted(): boolean {
    return this.origin.startsWith('http:') && !isLoopback(this.origin);
  }

  /** A key that is there already works at once; a sign-in takes a person. */
  get authVariant(): AuthVariant {
    return (
      this.chosenAuth ??
      (this.context?.identities.some(i => i.apiKey || i.stopped)
        ? 'apikey'
        : 'oauth')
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
    return KEY_ONLY.has(this.selectedClient)
      ? this.store.cfg.allowApiKeyAuth
      : this.showAuthToggle && this.authVariant === 'apikey';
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
    if (this.who.roleId) return this.who.apiKey || NO_KEY;
    return this.store.createdApiKey || NO_KEY;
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
  get snippet(): { where: string; text: string; whole?: boolean } {
    switch (this.selectedClient) {
      case 'claude-desktop':
        return {
          where: `In Claude Desktop: Settings, Developer, Edit Config${
            this.wholeFile ? '' : ', under mcpServers'
          }`,
          text: this.inFile(this.desktopEntry),
          whole: true,
        };
      case 'claude-code':
        return { where: 'Run in a terminal', text: this.claudeCodeSnippet };
      case 'cursor':
        return {
          where: this.wholeFile
            ? 'Save as ~/.cursor/mcp.json'
            : 'Add under mcpServers in ~/.cursor/mcp.json',
          text: this.inFile(this.serverEntry(false)),
          whole: true,
        };
      case 'vscode':
        return { where: 'Run in a terminal', text: this.vscodeSnippet };
      case 'goose':
        return {
          where: 'Add under extensions in ~/.config/goose/config.yaml',
          text: this.gooseSnippet,
        };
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
          where: 'In claude.ai: Settings, Connectors, Add custom connector',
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

  /** Claude Desktop starts programs only, so a helper makes the calls. No space
   *  after the colon: not every system keeps such an argument in one piece. */
  private get desktopEntry(): Record<string, unknown> {
    return {
      command: 'npx',
      args: [
        '-y',
        HELPER,
        this.mcpUrl,
        ...(this.origin.startsWith('http:') ? ['--allow-http'] : []),
        '--transport',
        'http-only',
        '--header',
        `${API_KEY_HEADER}:\${DF_API_KEY}`,
      ],
      env: { DF_API_KEY: this.apiKeyValue },
    };
  }

  /** The file holds nothing yet; else the entry goes beside the others in it. */
  wholeFile = false;

  private inFile(entry: Record<string, unknown>): string {
    return this.wholeFile
      ? JSON.stringify({ mcpServers: { [this.serviceName]: entry } }, null, 2)
      : `${JSON.stringify(this.serviceName)}: ${JSON.stringify(entry, null, 2)}`;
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

  get vscodeSnippet(): string {
    const entry = { name: this.serviceName, ...this.serverEntry(true) };
    return `code --add-mcp '${JSON.stringify(entry)}'`;
  }

  /** Every value is quoted as JSON, which YAML reads as well. */
  get gooseSnippet(): string {
    const name = JSON.stringify(this.serviceName);
    return [
      `  ${name}:`,
      '    enabled: true',
      '    type: streamable_http',
      `    name: ${name}`,
      `    description: ${JSON.stringify(this.store.service.label || this.serviceName)}`,
      `    uri: ${JSON.stringify(this.mcpUrl)}`,
      '    headers:',
      `      ${API_KEY_HEADER}: ${JSON.stringify(this.apiKeyValue)}`,
      '    timeout: 300',
    ].join('\n');
  }

  get genericSnippet(): string {
    return JSON.stringify(
      { mcpServers: { [this.serviceName]: this.serverEntry(true) } },
      null,
      2
    );
  }
}
