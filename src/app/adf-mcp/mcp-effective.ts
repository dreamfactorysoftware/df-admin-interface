/**
 * Pure model + math for the MCP editor: the stored-config contract
 * (exposed_services / disabled_tools / tool_style / lazy_mode / auth fields),
 * and the single effective-tools computation that feeds the rail, the row
 * fractions, the tab label and the preview drawer.
 *
 * Everything here is side-effect free and unit-testable without Angular.
 */
import {
  AGGREGATOR_TOOLS,
  aggregatorsFor,
  DEFAULT_BYTES_PER_TOOL,
  GLOBAL_TOOLS,
  LAZY_FACADE_TOOLS,
  LAZY_THRESHOLD_BYTES,
  McpServiceKind,
  McpToolDef,
  McpVerbGroup,
  SEMANTICS_TOOL,
  WRITE_GROUP_KEYS,
  WRITE_VERBS,
  serviceKindOf,
  verbGroupsFor,
  verbsFor,
} from './mcp-catalog';

/* ------------------------------------------------------------------ */
/* Stored config                                                       */
/* ------------------------------------------------------------------ */

export type ToolStyle = 'prefixed' | 'merged';
/**
 * Catalog-delivery contract shared with the PHP schema picklist and the
 * daemon's server.ts: only these three values are ever stored.
 */
export type LazyMode = 'auto' | 'on' | 'off';

/**
 * Read-side tolerance for legacy rows: 'always'/true → 'on',
 * 'never'/false → 'off', null/absent/anything else → 'auto'.
 */
export function normalizeLazyMode(v: unknown): LazyMode {
  if (v === 'on' || v === 'always' || v === true) return 'on';
  if (v === 'off' || v === 'never' || v === false) return 'off';
  return 'auto';
}

/** Parsed, normalized view of an mcp service's config blob. */
export interface McpConfig {
  exposedServices: string[];
  disabledTools: Set<string>;
  /** null = column empty; serves as prefixed but labeled "server default". */
  toolStyle: ToolStyle | null;
  lazyMode: LazyMode;
  allowApiKeyAuth: boolean;
  /** false = read-only server: the daemon never registers write verbs or writing custom tools. */
  allowWrites: boolean;
  /** true = only roles granted access to this MCP service may connect (admins always pass). */
  requireRoleAccess: boolean;
  /** Opt-in: each approved semantic metric / verified query becomes a named tool. */
  semanticTools: boolean;
  /** Opt-in: get_semantics and the catalog-aware data model. */
  semanticCatalog: boolean;
  /** Opt-in: smaller tool results (row/group limits, compact JSON, model index). */
  compactResults: boolean;
  /**
   * Which of semanticCatalog / compactResults the loaded record carried. A
   * flag that is off and was never stored is left out of the save, so a
   * server whose column does not exist yet (or never will) gets the payload
   * it always got.
   */
  storedFlags?: ReadonlySet<'semanticCatalog' | 'compactResults'>;
  oauthClientId: string;
  oauthClientSecret: string;
  customLoginUrl: string;
  autoOauthService: string | null;
  redirectUris: string[];
  /**
   * Read-only projection of URIs OAuth clients registered for themselves
   * (dynamic registration). Never edited here, never folded into
   * redirectUris — re-emitted verbatim on save so the column survives.
   */
  registeredRedirectUris: string[];
  customTools: any[];
  /** Untouched fields, spread back on save so we never drop columns. */
  rest: Record<string, any>;
}

const KNOWN_KEYS = [
  'exposed_services',
  'exposedServices',
  'disabled_tools',
  'disabledTools',
  'tool_style',
  'toolStyle',
  'lazy_mode',
  'lazyMode',
  'allow_api_key_auth',
  'allowApiKeyAuth',
  'allow_writes',
  'allowWrites',
  'require_role_access',
  'requireRoleAccess',
  'semantic_tools',
  'semanticTools',
  'semantic_catalog',
  'semanticCatalog',
  'compact_results',
  'compactResults',
  'oauth_client_id',
  'oauthClientId',
  'oauth_client_secret',
  'oauthClientSecret',
  'custom_login_url',
  'customLoginUrl',
  'auto_oauth_service',
  'autoOauthService',
  'redirect_uris',
  'redirectUris',
  'registered_redirect_uris',
  'registeredRedirectUris',
  'custom_tools',
  'customTools',
];

function pick(raw: Record<string, any>, snake: string, camel: string): any {
  if (raw[snake] !== undefined) return raw[snake];
  return raw[camel];
}

const OPT_IN_FLAGS = ['semanticCatalog', 'compactResults'] as const;

/**
 * After a save: a flag that went out on it is stored from now on, so turning
 * it off again in the same session is sent too.
 */
export function withSavedFlags(c: McpConfig): McpConfig {
  const stored = new Set(c.storedFlags ?? []);
  for (const flag of OPT_IN_FLAGS) if (c[flag]) stored.add(flag);
  return { ...c, storedFlags: stored };
}

/** Accepts either snake_case (API) or camelCase (legacy resolver) blobs. */
export function parseMcpConfig(
  raw: Record<string, any> | null | undefined
): McpConfig {
  const r = raw ?? {};
  const exposed = pick(r, 'exposed_services', 'exposedServices');
  const disabled = pick(r, 'disabled_tools', 'disabledTools');
  const style = pick(r, 'tool_style', 'toolStyle');
  // No fallback between the two: redirect_uris is the admin-managed list,
  // registered_redirect_uris the clients' read-only projection.
  const redirect = pick(r, 'redirect_uris', 'redirectUris');
  const registered = pick(
    r,
    'registered_redirect_uris',
    'registeredRedirectUris'
  );
  const rest: Record<string, any> = {};
  for (const k of Object.keys(r)) {
    if (!KNOWN_KEYS.includes(k)) rest[k] = r[k];
  }
  return {
    exposedServices: Array.isArray(exposed) ? [...exposed] : [],
    disabledTools: new Set(Array.isArray(disabled) ? disabled : []),
    toolStyle:
      style === 'merged' ? 'merged' : style === 'prefixed' ? 'prefixed' : null,
    lazyMode: normalizeLazyMode(pick(r, 'lazy_mode', 'lazyMode')),
    allowApiKeyAuth: !!pick(r, 'allow_api_key_auth', 'allowApiKeyAuth'),
    // Column defaults: allow_writes true; require_role_access false on
    // rows that predate it (new services are created with it on).
    allowWrites: pick(r, 'allow_writes', 'allowWrites') !== false,
    requireRoleAccess: !!pick(r, 'require_role_access', 'requireRoleAccess'),
    // Opt-in, column default false.
    semanticTools: pick(r, 'semantic_tools', 'semanticTools') === true,
    semanticCatalog: pick(r, 'semantic_catalog', 'semanticCatalog') === true,
    compactResults: pick(r, 'compact_results', 'compactResults') === true,
    storedFlags: new Set(
      (
        [
          ['semantic_catalog', 'semanticCatalog'],
          ['compact_results', 'compactResults'],
        ] as const
      )
        .filter(([snake, camel]) => pick(r, snake, camel) !== undefined)
        .map(([, camel]) => camel)
    ),
    oauthClientId: pick(r, 'oauth_client_id', 'oauthClientId') ?? '',
    oauthClientSecret:
      pick(r, 'oauth_client_secret', 'oauthClientSecret') ?? '',
    customLoginUrl: pick(r, 'custom_login_url', 'customLoginUrl') ?? '',
    autoOauthService: pick(r, 'auto_oauth_service', 'autoOauthService') ?? null,
    redirectUris: Array.isArray(redirect) ? [...redirect] : [],
    registeredRedirectUris: Array.isArray(registered) ? [...registered] : [],
    customTools: pick(r, 'custom_tools', 'customTools') ?? [],
    rest,
  };
}

/**
 * Emits the camelCase config payload the app's HTTP layer expects — the
 * global case interceptor converts it to snake_case on the wire.
 * `custom_tools` handling mirrors the legacy editor: included for `mcp`
 * (mapped shape, ids preserved), omitted for `system_mcp`.
 */
export function serializeMcpConfig(
  c: McpConfig,
  serviceType: 'mcp' | 'system_mcp' = 'mcp'
): Record<string, any> {
  const out: Record<string, any> = {
    ...c.rest,
    exposedServices: [...c.exposedServices],
    disabledTools: [...c.disabledTools].sort(),
    toolStyle: c.toolStyle,
    // The stored contract is exactly auto|on|off, whatever we were handed.
    lazyMode: normalizeLazyMode(c.lazyMode),
    allowApiKeyAuth: c.allowApiKeyAuth,
    allowWrites: c.allowWrites !== false,
    requireRoleAccess: !!c.requireRoleAccess,
    semanticTools: !!c.semanticTools,
    oauthClientId: c.oauthClientId,
    oauthClientSecret: c.oauthClientSecret,
    customLoginUrl: c.customLoginUrl || null,
    autoOauthService: c.autoOauthService,
    redirectUris: [...c.redirectUris],
    // Read-only field, re-emitted verbatim so saves never drop the column.
    registeredRedirectUris: [...(c.registeredRedirectUris ?? [])],
  };
  for (const flag of OPT_IN_FLAGS) {
    if (c[flag] || c.storedFlags?.has(flag)) out[flag] = !!c[flag];
  }
  if (serviceType === 'mcp') {
    out['customTools'] = (c.customTools ?? []).map((tool: any) => ({
      id: tool.id,
      toolType: tool.toolType || 'api',
      name: tool.name,
      description: tool.description,
      httpMethod: tool.httpMethod,
      url: tool.url,
      parameters: tool.parameters,
      headers: tool.headers,
      function: tool.function || '',
      enabled: tool.enabled,
      storageServiceId: tool.storageServiceId || null,
      scmRepository: tool.scmRepository || '',
      scmReference: tool.scmReference || '',
      storagePath: tool.storagePath || '',
    }));
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Instance services (what the picker and rows are built from)          */
/* ------------------------------------------------------------------ */

/** One backend service the daemon could serve tools for. */
export interface McpBackendService {
  /** system/service id — role_service_access rows key on it. */
  id?: number;
  name: string;
  label: string;
  kind: McpServiceKind;
  /** Service type: `mysql`. */
  type?: string;
  active: boolean;
}

/** Build from GET system/service rows + service type groups. */
export function toBackendServices(
  rows: Array<{
    id?: number;
    name: string;
    label?: string;
    type: string;
    isActive?: boolean;
    is_active?: boolean;
  }>,
  typeGroups: Record<string, string>
): McpBackendService[] {
  const out: McpBackendService[] = [];
  for (const r of rows) {
    const kind = serviceKindOf(typeGroups[r.type] ?? '', r.type);
    if (!kind) continue;
    out.push({
      id: r.id,
      name: r.name,
      label: r.label || r.name,
      kind,
      type: r.type,
      active: r.isActive ?? (r as any).is_active ?? true,
    });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Derivations                                                          */
/* ------------------------------------------------------------------ */

export function toolKey(serviceName: string, verb: string): string {
  return `${serviceName}_${verb}`;
}

export interface ServiceFraction {
  on: number;
  total: number;
}

export function serviceFraction(
  svc: McpBackendService,
  disabled: ReadonlySet<string>,
  groups = verbGroupsFor(svc.kind)
): ServiceFraction {
  const verbs = groups.flatMap(g => g.verbs);
  return {
    on: verbs.filter(v => !disabled.has(toolKey(svc.name, v.verb))).length,
    total: verbs.length,
  };
}

export type GroupState = 'on' | 'off' | 'part';

export function groupState(
  svc: McpBackendService,
  group: McpVerbGroup,
  disabled: ReadonlySet<string>
): GroupState {
  const on = group.verbs.filter(
    v => !disabled.has(toolKey(svc.name, v.verb))
  ).length;
  if (on === 0) return 'off';
  return on === group.verbs.length ? 'on' : 'part';
}

export type AccessKind = 'full' | 'ro' | 'custom' | 'zero';

export interface AccessState {
  kind: AccessKind;
  /** e.g. "Full", "Read-only", "Custom 11 of 16", "0 of 16" */
  label: string;
}

export function accessState(
  svc: McpBackendService,
  disabled: ReadonlySet<string>,
  groups = verbGroupsFor(svc.kind)
): AccessState {
  const f = serviceFraction(svc, disabled, groups);
  if (f.on === 0) return { kind: 'zero', label: `0 of ${f.total}` };
  if (f.on === f.total) return { kind: 'full', label: 'Full' };
  const writeOff = groups
    .filter(g => WRITE_GROUP_KEYS.has(g.key))
    .every(g => groupState(svc, g, disabled) === 'off');
  const readOn = groups
    .filter(g => !WRITE_GROUP_KEYS.has(g.key))
    .every(g => groupState(svc, g, disabled) === 'on');
  if (writeOff && readOn) return { kind: 'ro', label: 'Read-only' };
  return { kind: 'custom', label: `Custom ${f.on} of ${f.total}` };
}

/** disabled_tools keys that make one service read-only. */
export function readOnlyKeys(svc: McpBackendService): string[] {
  return verbGroupsFor(svc.kind)
    .filter(g => WRITE_GROUP_KEYS.has(g.key))
    .flatMap(g => g.verbs.map(v => toolKey(svc.name, v.verb)));
}

/** All prefixed keys for one service (used by Reset to all / Full access). */
export function allKeys(svc: McpBackendService): string[] {
  return (
    svc.kind === 'db' ? dbVerbs({ semanticCatalog: true }) : verbsFor(svc.kind)
  ).map(v => toolKey(svc.name, v.verb));
}

/**
 * Whether the daemon serves this verb: not curated off, and not a write
 * verb on a server with allow_writes=false.
 */
export function isVerbServed(
  cfg: Pick<McpConfig, 'disabledTools' | 'allowWrites'>,
  serviceName: string,
  verb: string
): boolean {
  if (cfg.allowWrites === false && WRITE_VERBS.has(verb)) return false;
  return !cfg.disabledTools.has(toolKey(serviceName, verb));
}

/** The database verbs this config registers: the catalog, plus opt-ins. */
export function dbVerbs(
  cfg: Pick<McpConfig, 'semanticCatalog'>
): readonly McpToolDef[] {
  return cfg.semanticCatalog
    ? [SEMANTICS_TOOL, ...verbsFor('db')]
    : verbsFor('db');
}

/* ------------------------------------------------------------------ */
/* Custom tools                                                         */
/* ------------------------------------------------------------------ */

/** enabled-flag semantics shared with the legacy editor. */
export function isCustomToolEnabled(t: any): boolean {
  return !!t && t.enabled !== false && t.enabled !== 0;
}

/** Enabled AND served: allow_writes=false hides write-capable custom tools. */
export function isCustomToolServed(
  cfg: Pick<McpConfig, 'allowWrites'>,
  t: any
): boolean {
  return (
    isCustomToolEnabled(t) &&
    (cfg.allowWrites !== false || !isWriteCapableCustomTool(t))
  );
}

/**
 * A custom tool that can change state or execute code: server-side
 * function tools, and API tools with any HTTP method other than GET.
 * (Classification only — pair with isCustomToolEnabled for "live".)
 */
export function isWriteCapableCustomTool(t: any): boolean {
  if (!t) return false;
  if ((t.toolType || 'api') === 'function') return true;
  return String(t.httpMethod ?? 'GET').toUpperCase() !== 'GET';
}

/* ------------------------------------------------------------------ */
/* Key ownership                                                        */
/* ------------------------------------------------------------------ */

const DB_VERB_SET: ReadonlySet<string> = new Set([
  ...verbsFor('db').map(v => v.verb),
  SEMANTICS_TOOL.verb,
]);
const FILE_VERB_SET: ReadonlySet<string> = new Set(
  verbsFor('file').map(v => v.verb)
);

/**
 * True when `key` is exactly `{serviceName}_{verb}` for a verb in the given
 * kind's catalog — both catalogs when the kind is unknown (orphans). Bare
 * `startsWith(name + '_')` over-claims sibling services (service `db` would
 * claim `db_backup_list_files`), so every ownership decision funnels here.
 */
export function keyBelongsTo(
  key: string,
  serviceName: string,
  kind?: McpServiceKind | null
): boolean {
  const prefix = serviceName + '_';
  if (!key.startsWith(prefix)) return false;
  const verb = key.slice(prefix.length);
  if (kind === 'db') return DB_VERB_SET.has(verb);
  if (kind === 'file') return FILE_VERB_SET.has(verb);
  return DB_VERB_SET.has(verb) || FILE_VERB_SET.has(verb);
}

/* ------------------------------------------------------------------ */
/* The one effective computation                                        */
/* ------------------------------------------------------------------ */

export interface ExposedRow {
  name: string;
  svc: McpBackendService | null; // null => orphan (renamed/deleted)
}

export function exposedRows(
  cfg: McpConfig,
  services: McpBackendService[]
): ExposedRow[] {
  return cfg.exposedServices.map(name => ({
    name,
    svc: services.find(s => s.name === name) ?? null,
  }));
}

function activeExposed(
  cfg: McpConfig,
  services: McpBackendService[],
  kind?: McpServiceKind
): McpBackendService[] {
  return exposedRows(cfg, services)
    .map(r => r.svc)
    .filter(
      (s): s is McpBackendService =>
        !!s && s.active && (!kind || s.kind === kind)
    );
}

export interface EffectiveBreakdown {
  total: number;
  /** What a client sees them called. */
  names: string[];
  /** merged: shared verb count; prefixed: sum of per-db enabled verbs. */
  dbTools: number;
  dbServices: number;
  fileTools: number;
  fileServices: number;
  globalTools: number;
  aggregators: number;
  customTools: number;
  /**
   * SERVED write/execute-capable tools (Appendix A math): merged style =
   * distinct db write verbs enabled in ≥1 exposed db + per-service file
   * write instances; prefixed style = per-service instances for dbs and
   * files. Enabled write-capable custom tools count in both styles.
   */
  writeVerbs: number;
  /** Enabled custom tools that are write/execute-capable. */
  writeCapableCustoms: number;
  /** services with any write/execute verb enabled */
  writeReach: number;
  writeReachDb: number;
  readOnly: boolean;
  /** Tokens a client carries per turn (facade when lazy) — client-side estimate. */
  tokenEstimate: number;
  lazyEngaged: boolean;
  effectiveStyle: ToolStyle;
}

export function effectiveTools(
  cfg: McpConfig,
  services: McpBackendService[]
): EffectiveBreakdown {
  const style: ToolStyle = cfg.toolStyle === 'merged' ? 'merged' : 'prefixed';
  const dbs = activeExposed(cfg, services, 'db');
  const files = activeExposed(cfg, services, 'file');
  const disabled = cfg.disabledTools;

  // In merged style a verb is one tool for all services of a kind; in prefixed
  // style every service has its own.
  const namesOf = (list: McpBackendService[], verbs: readonly McpToolDef[]) =>
    style === 'merged'
      ? verbs
          .filter(v => list.some(s => isVerbServed(cfg, s.name, v.verb)))
          .map(v => v.verb)
      : list.flatMap(s =>
          verbs
            .filter(v => isVerbServed(cfg, s.name, v.verb))
            .map(v => emittedDbToolName(style, s.name, v.verb))
        );
  const dbNames = namesOf(dbs, dbVerbs(cfg));
  const fileNames = namesOf(files, verbsFor('file'));
  const dbTools = dbNames.length;
  const fileTools = fileNames.length;
  // Global tools disable by their bare name in the same disabled_tools list.
  const on = ({ verb }: McpToolDef) => !disabled.has(verb);
  // Counted as the server counts: what any client is offered.
  const globalNames = GLOBAL_TOOLS.filter(t => !t.agentsOnly && on(t)).map(
    t => t.verb
  );
  const globalTools = globalNames.length;
  const aggregatorNames = aggregatorsFor(dbs.length, files.length)
    .filter(on)
    .map(t => t.verb);
  const aggregators = aggregatorNames.length;
  const enabledCustoms = (cfg.customTools ?? []).filter(t =>
    isCustomToolServed(cfg, t)
  );
  const customTools = enabledCustoms.length;
  const writeCapableCustoms = enabledCustoms.filter(
    isWriteCapableCustomTool
  ).length;

  // Write math mirrors the served-tool math above: in merged style a verb is
  // one shared tool for databases and one for file services; in prefixed style
  // every service contributes its own instance.
  const dbWriteVerbSet = new Set<string>();
  const fileWriteVerbSet = new Set<string>();
  let dbWriteInstances = 0;
  let fileWriteInstances = 0;
  let writeReach = 0;
  let writeReachDb = 0;
  // allow_writes=false: nothing served can write (the get_stored_* listings
  // left in the procs group are reads).
  for (const s of cfg.allowWrites === false ? [] : [...dbs, ...files]) {
    const on = verbGroupsFor(s.kind)
      .filter(g => WRITE_GROUP_KEYS.has(g.key))
      .flatMap(g => g.verbs)
      .filter(v => isVerbServed(cfg, s.name, v.verb));
    if (on.length) {
      writeReach++;
      if (s.kind === 'db') {
        writeReachDb++;
        dbWriteInstances += on.length;
        on.forEach(v => dbWriteVerbSet.add(v.verb));
      } else {
        fileWriteInstances += on.length;
        on.forEach(v => fileWriteVerbSet.add(v.verb));
      }
    }
  }
  const dbWriteTools =
    style === 'merged' ? dbWriteVerbSet.size : dbWriteInstances;
  const fileWriteTools =
    style === 'merged' ? fileWriteVerbSet.size : fileWriteInstances;
  const writeVerbs = dbWriteTools + fileWriteTools + writeCapableCustoms;

  const total = dbTools + fileTools + globalTools + aggregators + customTools;
  const est = estimateCatalog(total, cfg.lazyMode);

  return {
    total,
    names: [
      ...dbNames,
      ...fileNames,
      ...aggregatorNames,
      ...enabledCustoms.map(({ name }) => name),
      ...globalNames,
    ],
    dbTools,
    dbServices: dbs.length,
    fileTools,
    fileServices: files.length,
    globalTools,
    aggregators,
    customTools,
    writeVerbs,
    writeCapableCustoms,
    writeReach,
    writeReachDb,
    readOnly: writeVerbs === 0,
    tokenEstimate: est.tokens,
    lazyEngaged: est.lazy,
    effectiveStyle: style,
  };
}

/** In merged style: how many exposed DBs a verb reaches. */
export function verbReach(
  verb: string,
  cfg: McpConfig,
  services: McpBackendService[]
): { on: string[]; total: number } {
  const dbs = activeExposed(cfg, services, 'db');
  return {
    on: dbs.filter(d => isVerbServed(cfg, d.name, verb)).map(d => d.name),
    total: dbs.length,
  };
}

/**
 * disabled_tools entries no service owns (per keyBelongsTo's exact
 * `{service}_{verb}` rule) and which aren't bare global/aggregator/custom
 * tool names. `extraBareNames` lets the caller add catalog names disabled by
 * bare name — e.g. SYSTEM_MCP_TOOLS names for a system_mcp server — without
 * this module importing them.
 */
export function orphanedKeys(
  cfg: McpConfig,
  services: McpBackendService[],
  extraBareNames: Iterable<string> = []
): string[] {
  const bare = new Set<string>([
    ...GLOBAL_TOOLS.map(t => t.verb),
    ...AGGREGATOR_TOOLS.map(t => t.verb),
    ...(cfg.customTools ?? []).map((t: any) => t?.name).filter(Boolean),
    ...extraBareNames,
  ]);
  const names = new Set(services.map(s => s.name));
  // Exposed-but-missing entries still claim their keys (dormant, not
  // orphaned); their kind is unknown, so both verb catalogs apply.
  const exposedOrphans = cfg.exposedServices.filter(n => !names.has(n));
  const owned = (key: string) =>
    bare.has(key) ||
    services.some(s => keyBelongsTo(key, s.name, s.kind)) ||
    exposedOrphans.some(n => keyBelongsTo(key, n));
  return [...cfg.disabledTools].filter(k => !owned(k));
}

/** Emitted tool name a client sees for a db or file verb in the given style. */
export function emittedDbToolName(
  style: ToolStyle,
  serviceName: string,
  verb: string
): string {
  return style === 'merged' ? verb : toolKey(serviceName, verb);
}

/* ------------------------------------------------------------------ */
/* Catalog size + lazy delivery (bytes, as the daemon decides)          */
/* ------------------------------------------------------------------ */

/** tools/list size and what a client carries per turn. */
export interface CatalogStats {
  /** Tools in the full catalog; null when the server hid it behind the facade. */
  count: number | null;
  /** Full catalog JSON size. */
  bytes: number;
  /** Facade JSON size, served instead when lazy. */
  facadeBytes: number;
  lazy: boolean;
  /** Rough tokens per turn: served bytes / 4. */
  tokens: number;
  /** 'server' = the daemon's own numbers for the saved config; 'estimate' = simulated. */
  source: 'server' | 'estimate';
}

/**
 * Nic's shapeCatalog/shapeFixedCatalog size model over a tool count: bytes
 * scale per tool, lazy_mode auto flips to the facade above the daemon's
 * byte threshold, tokens ≈ bytes / 4 of whatever is actually sent.
 */
export function estimateCatalog(
  count: number,
  lazyMode: LazyMode,
  bytesPerTool = DEFAULT_BYTES_PER_TOOL
): CatalogStats {
  const bytes = count * bytesPerTool;
  const facadeBytes = LAZY_FACADE_TOOLS.length * bytesPerTool;
  const lazy =
    lazyMode === 'on' || (lazyMode === 'auto' && bytes > LAZY_THRESHOLD_BYTES);
  return {
    count,
    bytes,
    facadeBytes,
    lazy,
    tokens: tokensPerTurn(lazy, bytes, facadeBytes),
    source: 'estimate',
  };
}

export function tokensPerTurn(
  lazy: boolean,
  bytes: number,
  facadeBytes: number
): number {
  return Math.round((lazy ? facadeBytes : bytes) / 4);
}

export function formatTokens(n: number): string {
  return n >= 1000 ? `~${(n / 1000).toFixed(1)}k` : `~${n}`;
}

export function formatKb(bytes: number): string {
  return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
}

/**
 * What the server reported for the SAVED config: mcp-catalog (per role /
 * app) or the admin's own tools/list over JSON-RPC.
 */
export interface ServerCatalog {
  /** Full-catalog tool count; null when only the facade was visible. */
  count: number | null;
  bytes: number;
  lazy: boolean;
  /** Each tool with what it takes; missing when only the size was asked for. */
  tools?: McpServedTool[];
}

/** One entry of the server's tool list. */
export interface McpServedTool {
  name: string;
  description?: string;
  inputSchema?: McpToolSchema;
}

/** The part of JSON Schema that tool arguments use. */
export interface McpToolSchema {
  type?: string | string[];
  description?: string;
  enum?: Array<string | number>;
  /** An empty object arrives as an empty list. */
  properties?: Record<string, McpToolSchema> | [];
  required?: string[];
  items?: McpToolSchema;
}

/** Shape a JSON-RPC tools/list result: a facade answer means lazy engaged. */
export function serverCatalogFromToolsList(
  tools: McpServedTool[]
): ServerCatalog | null {
  if (!tools.length) return null;
  const bytes = JSON.stringify({ tools }).length;
  const facade = new Set(LAZY_FACADE_TOOLS.map(t => t.verb));
  const lazy = tools.some(t => facade.has(t.name));
  return { count: lazy ? null : tools.length, bytes, lazy, tools };
}

/**
 * Server numbers when they describe what is on screen (form clean), else
 * the simulation — calibrated to the server's bytes-per-tool when known.
 */
export function catalogStats(
  simulatedCount: number,
  lazyMode: LazyMode,
  server: ServerCatalog | null,
  dirty: boolean
): CatalogStats {
  const bpt =
    server?.count && server.bytes
      ? Math.round(server.bytes / server.count)
      : DEFAULT_BYTES_PER_TOOL;
  const est = estimateCatalog(simulatedCount, lazyMode, bpt);
  if (!server || dirty) return est;
  if (server.count === null) {
    // Only the facade was visible: its size is real, the full size simulated.
    return {
      ...est,
      facadeBytes: server.bytes,
      lazy: true,
      tokens: Math.round(server.bytes / 4),
      source: 'server',
    };
  }
  const facadeBytes = LAZY_FACADE_TOOLS.length * bpt;
  return {
    count: server.count,
    bytes: server.bytes,
    facadeBytes,
    lazy: server.lazy,
    tokens: tokensPerTurn(server.lazy, server.bytes, facadeBytes),
    source: 'server',
  };
}

/* ------------------------------------------------------------------ */
/* Health (/_internal/ai/mcp-health)                                    */
/* ------------------------------------------------------------------ */

export interface McpHealthCheck {
  id: string;
  status: string;
  message: string;
  details?: Record<string, any>;
}

export interface McpHealth {
  status: string;
  checks: McpHealthCheck[];
}

export type HealthLevel = 'ok' | 'warn' | 'error';

export function healthLevel(h: McpHealth): HealthLevel {
  const s = (h.status || '').toLowerCase();
  if (s === 'ok' || s === 'healthy' || s === 'pass') return 'ok';
  if (s === 'warn' || s === 'warning' || s === 'degraded') return 'warn';
  return 'error';
}

/** An address that means "this very computer" to whoever opens it. */
export function isLoopback(origin: string): boolean {
  try {
    const host = new URL(origin).hostname.replace(/^\[|\]$/g, '');
    return host === 'localhost' || host === '::1' || /^127\./.test(host);
  } catch {
    return false;
  }
}

/** Whether a service on the internet could open this address. */
export function isPublicAddress(origin: string): boolean {
  try {
    const { protocol, hostname } = new URL(origin);
    return (
      protocol === 'https:' &&
      !isLoopback(origin) &&
      hostname.includes('.') &&
      !/^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(
        hostname
      ) &&
      !/\.(local|internal|lan|home|corp)$/.test(hostname)
    );
  } catch {
    return false;
  }
}

/** APP_URL origin from the app_url check (no trailing slash), or null. */
export function appUrlOrigin(h: McpHealth | null): string | null {
  const url = h?.checks?.find(c => c.id === 'app_url')?.details?.['app_url'];
  return typeof url === 'string' && url ? url.replace(/\/+$/, '') : null;
}
