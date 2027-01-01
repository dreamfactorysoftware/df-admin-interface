/**
 * Shared editor state for the MCP service page. The shell component owns one
 * instance and hands it to every tab; tabs mutate the draft config through
 * it and call touch(). All effective math funnels through effective().
 */
import { signal } from '@angular/core';
import { Subject } from 'rxjs';
import {
  SystemMcpTool,
  systemMcpTools,
} from '../adf-services/df-service-details/system-mcp-tools';
import type { Identity, McpContext } from './mcp-context.service';
import {
  AccessState,
  CatalogStats,
  EffectiveBreakdown,
  McpHealth,
  ServerCatalog,
  catalogStats,
  McpBackendService,
  McpConfig,
  accessState,
  allKeys,
  effectiveTools,
  exposedRows,
  ExposedRow,
  isCustomToolEnabled,
  isWriteCapableCustomTool,
  keyBelongsTo,
  orphanedKeys,
  parseMcpConfig,
  readOnlyKeys,
  toolKey,
  withSavedFlags,
} from './mcp-effective';

import { AGGREGATOR_TOOLS, GLOBAL_TOOLS, groupsOf } from './mcp-catalog';

const GENERAL_TOOLS: ReadonlySet<string> = new Set(
  [...GLOBAL_TOOLS, ...AGGREGATOR_TOOLS].map(t => t.verb)
);

export type McpServiceType = 'mcp' | 'system_mcp';

export interface McpServiceRecord {
  id: number;
  name: string;
  label: string;
  description: string;
  isActive: boolean;
  type: McpServiceType;
  /** Raw camelCased service row from the resolver, for save spreads. */
  raw: any;
}

function cloneCfg(c: McpConfig): McpConfig {
  return {
    ...c,
    exposedServices: [...c.exposedServices],
    disabledTools: new Set(c.disabledTools),
    redirectUris: [...c.redirectUris],
    customTools: (c.customTools ?? []).map((t: any) => ({ ...t })),
    rest: { ...c.rest },
  };
}

function cfgFingerprint(c: McpConfig): string {
  return JSON.stringify({
    e: [...c.exposedServices],
    d: [...c.disabledTools].sort(),
    s: c.toolStyle,
    l: c.lazyMode,
    k: c.allowApiKeyAuth,
    w: c.allowWrites,
    rr: c.requireRoleAccess,
    st: c.semanticTools,
    sc: c.semanticCatalog,
    cr: c.compactResults,
    ci: c.oauthClientId,
    cs: c.oauthClientSecret,
    lu: c.customLoginUrl,
    ao: c.autoOauthService,
    r: [...c.redirectUris],
    ct: c.customTools,
    od: draftsOnlyIn(c),
    in: instructionsIn(c),
  });
}

/** null where the server does not have the setting, or not yet. */
function draftsOnlyIn({ rest }: McpConfig): boolean | null {
  const set = rest?.['draftsOnly'] ?? rest?.['drafts_only'];
  return typeof set === 'boolean' ? set : null;
}

/** What can be set of the text a client is told when it connects. */
export interface InstructionSettings {
  /** The own text of this server. */
  own: string;
  /** DreamFactory's text is sent. */
  standard: boolean;
  /** The sentence about instructions inside data is sent. */
  notice: boolean;
}

/** null where the server does not have the settings. */
function instructionsIn({ rest }: McpConfig): InstructionSettings | null {
  const standard =
    rest?.['standardInstructions'] ?? rest?.['standard_instructions'];
  if (typeof standard !== 'boolean') return null;
  return {
    own: rest['instructions'] ?? '',
    standard,
    notice: !!(rest['dataNotice'] ?? rest['data_notice']),
  };
}

function withInstructions(
  c: McpConfig,
  { own, standard, notice }: InstructionSettings
): McpConfig {
  const { standard_instructions: _, data_notice: __, ...rest } = c.rest;
  return {
    ...c,
    rest: {
      ...rest,
      instructions: own,
      standardInstructions: standard,
      dataNotice: notice,
    },
  };
}

/** Memoized derivations, all invalidated together by a version bump. */
interface McpStoreMemo {
  effective?: EffectiveBreakdown;
  savedEffective?: EffectiveBreakdown;
  rows?: ExposedRow[];
  orphans?: string[];
  totalTools?: number;
  savedTotalTools?: number;
  catalogStats?: CatalogStats;
}

/** Who the server catalog is previewed as; empty = the admin (server maximum). */
export interface McpPreviewIdentity {
  roleId?: number;
  appId?: number;
}

export interface Tried {
  /** Of the identity. */
  who: string;
  at: Date;
  state: 'ok' | 'refused' | 'failed';
}

export class McpEditorStore {
  service!: McpServiceRecord;
  /** Draft the tabs edit. */
  cfg!: McpConfig;
  /** Last-saved state, for dirty/delta math. */
  savedCfg!: McpConfig;
  /** Draft identity fields (Settings tab). */
  draftName = '';
  draftLabel = '';
  draftDescription = '';
  draftIsActive = true;

  /**
   * Monotonic edit counter, bumped by touch(). The memoized derivations
   * below key on it, so every mutation path must end in touch() (they all
   * do — the mutators here, and the tabs' direct-cfg writes).
   */
  private _version = 0;
  private memoVersion = -1;
  private memo: McpStoreMemo = {};

  get version(): number {
    return this._version;
  }

  private memoFor(): McpStoreMemo {
    if (this.memoVersion !== this._version) {
      this.memo = {};
      this.memoVersion = this._version;
    }
    return this.memo;
  }

  private _backendServices: McpBackendService[] = [];
  /** All instance services the daemon could serve (db/file), from the API. */
  get backendServices(): McpBackendService[] {
    return this._backendServices;
  }
  set backendServices(v: McpBackendService[]) {
    this._backendServices = v;
    this.touch(); // the memoized derivations depend on the service list
  }
  backendLoaded = false;

  /** First-run (arrived with ?created=1). */
  created = false;
  /** Something was copied, so a call from a client is to be expected. */
  copied = false;
  /** For which client; null for any that uses the address. */
  copiedFor: string | null = null;
  /** Calls made with a key from this page: not the ones a client made. */
  ownCalls = 0;
  /** One-shot amber banner on Connect after connection-affecting saves. */
  reconnectBanner = false;
  /**
   * API key created from the Access section this visit, shown once. Connect
   * snippets fill it in place of YOUR_API_KEY; never persisted.
   */
  createdApiKey: string | null = null;

  readonly changes = new Subject<void>();

  /** As whom the page looks at the server; null until the choice is known. */
  readonly who = signal<Identity | null>(null);
  readonly context = signal<McpContext | null>(null);
  /** The last read this page made as somebody, and what came of it. */
  readonly tried = signal<Tried | null>(null);

  /** /_internal/ai/mcp-health report; null until loaded or when unavailable. */
  health: McpHealth | null = null;
  healthChecked = false;
  /** Whether clients get an answer now; null while nobody knows. */
  get answers(): boolean | null {
    const { type, isActive } = this.service;
    if (!isActive) return false;
    const daemon = this.health?.checks?.find(c => c.id === `daemon.${type}`);
    const status = daemon?.status?.toLowerCase();
    return status === 'ok' ? true : status === 'error' ? false : null;
  }
  /** The server's own catalog numbers for the SAVED config (null = unavailable). */
  serverCatalog: ServerCatalog | null = null;
  /** The same for the changes on screen, while they are as in `of`. */
  private draftCatalog: { of: string; catalog: ServerCatalog } | null = null;
  previewIdentity: McpPreviewIdentity = {};
  /** Set by the shell: refetches serverCatalog for previewIdentity. */
  reloadServerCatalog: () => void = () => undefined;

  /**
   * Preview the server catalog as a role or app key (mcp-catalog), or as
   * the admin with {}. Role preview UI calls this; numbers land in
   * serverCatalog and flow through catalogStats().
   */
  setPreviewIdentity(identity: McpPreviewIdentity): void {
    this.previewIdentity = { ...identity };
    this.serverCatalog = null;
    this.touch();
    this.reloadServerCatalog();
  }

  setServerCatalog(c: ServerCatalog | null): void {
    this.serverCatalog = c;
    this.touch();
  }

  /** The changes on screen that move the size of the list. */
  draftKey(): string {
    const { cfg } = this;
    return JSON.stringify([
      cfg.exposedServices,
      [...cfg.disabledTools].sort(),
      cfg.allowWrites,
      cfg.semanticCatalog,
      cfg.semanticTools,
      cfg.compactResults,
      cfg.toolStyle,
    ]);
  }
  setDraftCatalog(of: string, catalog: ServerCatalog): void {
    this.draftCatalog = { of, catalog };
    this.touch();
  }
  private exactDraft(): ServerCatalog | null {
    const { draftCatalog: draft, cfg } = this;
    return draft && cfg.lazyMode !== 'on' && draft.of === this.draftKey()
      ? draft.catalog
      : null;
  }

  init(service: McpServiceRecord, rawConfig: any): void {
    this.service = service;
    this.cfg = parseMcpConfig(rawConfig);
    this.savedCfg = cloneCfg(this.cfg);
    this.draftName = service.name;
    this.draftLabel = service.label;
    this.draftDescription = service.description;
    this.draftIsActive = service.isActive;
    // Transient page state must not leak across same-route service
    // switches (the shell re-inits this store on every resolver emission).
    this.created = false;
    this.copied = false;
    this.copiedFor = null;
    this.ownCalls = 0;
    this.reconnectBanner = false;
    this.createdApiKey = null;
    this.touch();
  }

  get isSystemMcp(): boolean {
    return this.service?.type === 'system_mcp';
  }

  touch(): void {
    this._version++;
    this.changes.next();
  }

  dirty(): boolean {
    return (
      cfgFingerprint(this.cfg) !== cfgFingerprint(this.savedCfg) ||
      this.draftName !== this.service.name ||
      this.draftLabel !== this.service.label ||
      this.draftDescription !== this.service.description ||
      this.draftIsActive !== this.service.isActive
    );
  }

  /** True when the pending changes alter what connected clients must know. */
  connectionAffecting(): boolean {
    return (
      this.draftName !== this.service.name ||
      this.cfg.allowApiKeyAuth !== this.savedCfg.allowApiKeyAuth ||
      // The daemon registers tools at connect: clients must reconnect.
      this.cfg.allowWrites !== this.savedCfg.allowWrites ||
      this.cfg.semanticTools !== this.savedCfg.semanticTools ||
      this.cfg.semanticCatalog !== this.savedCfg.semanticCatalog ||
      this.cfg.compactResults !== this.savedCfg.compactResults ||
      this.cfg.toolStyle !== this.savedCfg.toolStyle ||
      this.cfg.oauthClientSecret !== this.savedCfg.oauthClientSecret ||
      JSON.stringify(this.cfg.redirectUris) !==
        JSON.stringify(this.savedCfg.redirectUris)
    );
  }

  /** With the instructions as they were sent; typed on since, they are unsaved. */
  markSaved(sent = this.instructions): void {
    const now = this.instructions;
    this.cfg = withSavedFlags(this.cfg);
    if (sent) {
      // As the server stores it.
      const own = sent.own.trim();
      this.cfg = withInstructions(this.cfg, { ...sent, own });
    }
    this.savedCfg = cloneCfg(this.cfg);
    if (now && JSON.stringify(now) !== JSON.stringify(sent)) {
      this.cfg = withInstructions(this.cfg, now);
    }
    // It described what was saved before; the page asks again.
    this.serverCatalog = null;
    this.service.name = this.draftName;
    this.service.label = this.draftLabel;
    this.service.description = this.draftDescription;
    this.service.isActive = this.draftIsActive;
    this.touch();
  }

  /** Keys were let in by a change of their own, whatever else is unsaved. */
  keysAllowed(): void {
    this.cfg.allowApiKeyAuth = this.savedCfg.allowApiKeyAuth = true;
    this.touch();
  }

  /** Whether an administrator is asked for a role after signing in; null where
   *  the server cannot ask. */
  get roleChoice(): boolean | null {
    const { rest } = this.savedCfg;
    const set = rest['signInRoleChoice'] ?? rest['sign_in_role_choice'];
    return typeof set === 'boolean' ? set : null;
  }

  roleChoiceSet(on: boolean): void {
    for (const cfg of [this.cfg, this.savedCfg]) {
      const { sign_in_role_choice: _, ...rest } = cfg.rest;
      cfg.rest = { ...rest, signInRoleChoice: on };
    }
    this.touch();
  }

  /** Whether an AI client of the System API only prepares changes. */
  get draftsOnly(): boolean | null {
    return this.isSystemMcp ? draftsOnlyIn(this.cfg) : null;
  }

  get instructions(): InstructionSettings | null {
    return instructionsIn(this.cfg);
  }

  setInstructions(changed: Partial<InstructionSettings>): void {
    const { instructions } = this;
    if (!instructions) return;
    this.cfg = withInstructions(this.cfg, { ...instructions, ...changed });
    this.touch();
  }

  /** For a server that knows the settings and has stored none yet. */
  offerInstructions(): void {
    const none = { own: '', standard: true, notice: false };
    this.cfg = withInstructions(this.cfg, none);
    this.savedCfg = withInstructions(this.savedCfg, none);
    this.touch();
  }

  /** Clients will be told something else once this is saved. */
  instructionsChanged(): boolean {
    return (
      JSON.stringify(this.instructions) !==
      JSON.stringify(instructionsIn(this.savedCfg))
    );
  }

  /** What a System API server hands out with the setting as it stands here. */
  systemTools(): ReadonlyArray<SystemMcpTool> {
    return systemMcpTools(this.draftsOnly);
  }

  setDraftsOnly(on: boolean): void {
    const { drafts_only: _, ...rest } = this.cfg.rest;
    this.cfg.rest = { ...rest, draftsOnly: on };
    this.touch();
  }

  /** The same for tools that were turned on. */
  toolsTurnedOn(names: string[]): void {
    for (const cfg of [this.cfg, this.savedCfg]) {
      names.forEach(name => cfg.disabledTools.delete(name));
    }
    this.touch();
  }

  discard(): void {
    this.cfg = cloneCfg(this.savedCfg);
    this.draftName = this.service.name;
    this.draftLabel = this.service.label;
    this.draftDescription = this.service.description;
    this.draftIsActive = this.service.isActive;
    this.touch();
  }

  /* ------------ derived shortcuts (all funnel through mcp-effective) --- */
  /* effective/rows/totals are memoized on the version counter: the templates
   * call them many times per change-detection pass, and at 84 services the
   * uncached math alone blows the frame budget. access() stays
   * uncached — it is cheap per row. */
  effective(): EffectiveBreakdown {
    const m = this.memoFor();
    return (m.effective ??= effectiveTools(this.cfg, this.backendServices));
  }
  savedEffective(): EffectiveBreakdown {
    const m = this.memoFor();
    return (m.savedEffective ??= effectiveTools(
      this.savedCfg,
      this.backendServices
    ));
  }
  /** Until the services are read, the count is a guess: show none. */
  get countKnown(): boolean {
    return this.isSystemMcp || this.backendLoaded;
  }

  totalTools(): number {
    const m = this.memoFor();
    return (m.totalTools ??= this.isSystemMcp
      ? this.systemTools().filter(t => !this.cfg.disabledTools.has(t.name))
          .length
      : Math.max(
          0,
          this.savedTotalTools() +
            this.effective().total -
            this.savedEffective().total
        ));
  }
  /**
   * The number every place on the page shows. What the server really hands
   * out, where it has said so; it also knows tools made from the catalog.
   * Until then, and for changes that are not saved, it is worked out here.
   * What system_mcp has is known here, disabled by bare name.
   */
  savedTotalTools(): number {
    const m = this.memoFor();
    return (m.savedTotalTools ??= this.isSystemMcp
      ? systemMcpTools(draftsOnlyIn(this.savedCfg)).filter(
          t => !this.savedCfg.disabledTools.has(t.name)
        ).length
      : (this.serverCatalog?.count ?? this.savedEffective().total));
  }
  /**
   * Catalog size / lazy decision / tokens per turn. The server's numbers
   * while the draft matches what is saved; the simulation over
   * totalTools() once the form is dirty or the endpoint failed.
   */
  catalogStats(): CatalogStats {
    const m = this.memoFor();
    if (m.catalogStats) return m.catalogStats;
    const dirty = this.dirty();
    const exact = dirty ? this.exactDraft() : null;
    return (m.catalogStats = catalogStats(
      this.totalTools(),
      this.cfg.lazyMode,
      exact ?? this.serverCatalog,
      dirty && !exact
    ));
  }
  rows(): ExposedRow[] {
    const m = this.memoFor();
    return (m.rows ??= exposedRows(this.cfg, this.backendServices));
  }
  access(svc: McpBackendService): AccessState {
    return accessState(
      svc,
      this.cfg.disabledTools,
      groupsOf(this.cfg, svc.kind)
    );
  }
  orphans(): string[] {
    const m = this.memoFor();
    return (m.orphans ??= orphanedKeys(
      this.cfg,
      this.backendServices,
      // system_mcp disables tools by bare System API name — never orphans.
      this.isSystemMcp ? systemMcpTools(false).map(t => t.name) : []
    ));
  }
  /** Kind of the live backend service, for key-ownership checks. */
  private kindOf(name: string): McpBackendService['kind'] | undefined {
    return this._backendServices.find(s => s.name === name)?.kind;
  }

  /* ------------ mutations ------------ */
  isToolEnabled(serviceName: string, verb: string): boolean {
    return !this.cfg.disabledTools.has(toolKey(serviceName, verb));
  }
  setTool(serviceName: string, verb: string, enabled: boolean): void {
    const k = toolKey(serviceName, verb);
    enabled ? this.cfg.disabledTools.delete(k) : this.cfg.disabledTools.add(k);
    this.touch();
  }
  /** Bare-name tools (globals/aggregators) share the same disabled list. */
  isBareToolEnabled(verb: string): boolean {
    return !this.cfg.disabledTools.has(verb);
  }
  setBareTool(verb: string, enabled: boolean): void {
    enabled
      ? this.cfg.disabledTools.delete(verb)
      : this.cfg.disabledTools.add(verb);
    this.touch();
  }
  /** The settings behind the name a client calls: one per API that has the
   *  tool, or the tool's own. Empty for a name this server does not know. */
  private keysOfTool(name: string): string[] {
    if (this.isSystemMcp || GENERAL_TOOLS.has(name)) return [name];
    const live = this.rows()
      .map(r => r.svc)
      .filter((s): s is McpBackendService => !!s);
    if (this.effective().effectiveStyle === 'merged') {
      const shared = live
        .map(s => toolKey(s.name, name))
        .filter((k, i) => keyBelongsTo(k, live[i].name, live[i].kind));
      if (shared.length) return shared;
    }
    return live.some(s => keyBelongsTo(name, s.name, s.kind)) ? [name] : [];
  }

  private customTool(name: string): any {
    return (this.cfg.customTools ?? []).find((t: any) => t?.name === name);
  }

  /** On if a client gets it from any API; null when it cannot be switched. */
  isServedTool(name: string): boolean | null {
    const custom = this.customTool(name);
    if (custom) return isCustomToolEnabled(custom);
    const keys = this.keysOfTool(name);
    return keys.length ? keys.some(k => !this.cfg.disabledTools.has(k)) : null;
  }

  /** Turns the tool on or off wherever it is offered. */
  setServedTool(name: string, enabled: boolean): void {
    const custom = this.customTool(name);
    if (custom) custom.enabled = enabled;
    else {
      for (const k of this.keysOfTool(name)) {
        enabled
          ? this.cfg.disabledTools.delete(k)
          : this.cfg.disabledTools.add(k);
      }
    }
    this.touch();
  }
  setServiceFull(svc: McpBackendService): void {
    allKeys(svc).forEach(k => this.cfg.disabledTools.delete(k));
    this.touch();
  }
  setServiceReadOnly(svc: McpBackendService): void {
    allKeys(svc).forEach(k => this.cfg.disabledTools.delete(k));
    readOnlyKeys(svc).forEach(k => this.cfg.disabledTools.add(k));
    this.touch();
  }
  /**
   * Expose services, applying read-only compilation when asked. Never touches
   * keys of services that stay exposed (migration-safety rule 3); re-exposed
   * services keep their dormant curation unless an access choice overrides it.
   */
  exposeServices(names: string[], access: 'ro' | 'rw' | 'keep'): void {
    for (const name of names) {
      if (!this.cfg.exposedServices.includes(name)) {
        this.cfg.exposedServices.push(name);
      }
      const svc = this.backendServices.find(s => s.name === name);
      if (!svc || access === 'keep') continue;
      if (access === 'ro') this.setServiceReadOnly(svc);
      else this.setServiceFull(svc);
    }
    this.touch();
  }
  /**
   * Remove from exposure. Curation keys are kept unless clearCuration —
   * and only keys the service actually owns (`{name}_{catalog verb}`) are
   * cleared, so siblings like `sales` / `sales_eu` never claim each other's.
   */
  removeService(name: string, clearCuration = false): void {
    this.cfg.exposedServices = this.cfg.exposedServices.filter(n => n !== name);
    if (clearCuration) {
      const kind = this.kindOf(name);
      for (const k of [...this.cfg.disabledTools]) {
        if (keyBelongsTo(k, name, kind)) this.cfg.disabledTools.delete(k);
      }
    }
    this.touch();
  }
  /** Rename-successor flow: repoint an orphaned entry and re-prefix its keys. */
  renameExposedEntry(oldName: string, newName: string): void {
    this.cfg.exposedServices = this.cfg.exposedServices.map(n =>
      n === oldName ? newName : n
    );
    const kind = this.kindOf(oldName);
    for (const k of [...this.cfg.disabledTools]) {
      if (keyBelongsTo(k, oldName, kind)) {
        this.cfg.disabledTools.delete(k);
        this.cfg.disabledTools.add(newName + k.slice(oldName.length));
      }
    }
    this.touch();
  }
  /**
   * Zero write/execute-capable tools anywhere: compiles read-only across
   * every active exposed service AND disables write-capable custom tools
   * (function tools, non-GET API tools).
   */
  makeReadOnly(): void {
    for (const row of this.rows()) {
      if (row.svc && row.svc.active) this.setServiceReadOnly(row.svc);
    }
    for (const tool of this.cfg.customTools ?? []) {
      if (isWriteCapableCustomTool(tool)) tool.enabled = false;
    }
    this.touch();
  }
  dormantCurationCount(name: string): number {
    const kind = this.kindOf(name);
    let n = 0;
    for (const k of this.cfg.disabledTools) {
      if (keyBelongsTo(k, name, kind)) n++;
    }
    return n;
  }
}
