/**
 * Semantic catalog (df-semantic) model and the pure helpers behind the admin
 * editor. Shapes are the backend's verbatim snake_case: the case interceptor
 * skips /system/semantic so definitions round-trip exactly as agents get them
 * (maps_to, group_by, verified_queries, run_with).
 *
 * The client-side checks mirror only the cheap parts of the server's
 * validation (required fields, `*` only with COUNT, limit range, declared vs
 * used {placeholders}); the server stays the authority on tables and columns.
 */

import { MaskingNote } from 'src/app/adf-data-explorer/masking-notice';
import { BASE_URL } from 'src/app/shared/constants/urls';

export type SemanticKind = 'term' | 'metric' | 'query' | 'note';

/**
 * Translates a key under `semanticCatalog.` (the components pass
 * TranslocoService bound to that scope), so the pure helpers below carry no
 * English of their own.
 */
export type Translate = (
  key: string,
  params?: Record<string, unknown>
) => string;
export type NoteSeverity = 'warning' | 'info';
export type SemanticStatus = 'draft' | 'approved' | 'stale';

/** Display order: the long list (terms) goes last, so it buries nothing. */
export const SEMANTIC_KINDS: SemanticKind[] = [
  'metric',
  'query',
  'note',
  'term',
];
export const NOTE_SEVERITIES: NoteSeverity[] = ['warning', 'info'];
export const SEMANTIC_STATUSES: SemanticStatus[] = [
  'draft',
  'approved',
  'stale',
];

export const AGGREGATE_FUNCTIONS = ['SUM', 'COUNT', 'AVG', 'MIN', 'MAX'];
export const PARAM_TYPES = ['string', 'number', 'integer', 'boolean', 'date'];

export interface SemanticParam {
  name: string;
  type: string;
  required?: boolean;
  description?: string;
}

/** A stored value a term stands for: any JSON scalar, null included. */
export type MappedValue = string | number | boolean | null;

export interface TermMapping {
  table: string;
  field?: string;
  value?: MappedValue;
  filter?: string;
}

export interface TermDefinition {
  meaning: string;
  synonyms?: string[];
  maps_to?: TermMapping;
  /** Shown to every role, even with no table (else: only roles that read every table). */
  service_wide?: boolean;
}

export interface MetricAggregate {
  function: string;
  field: string;
  alias?: string;
}

export interface MetricDefinition {
  table: string;
  aggregates: MetricAggregate[];
  filter?: string;
  group_by?: string[];
  unit?: string;
  params?: SemanticParam[];
  examples?: string[];
}

export interface QueryDefinition {
  question: string;
  table: string;
  fields?: string[];
  filter?: string;
  order?: string;
  limit?: number;
  related?: string;
  params?: SemanticParam[];
  examples?: string[];
}

export interface NoteTarget {
  table: string;
  field?: string;
}

/** A caveat agents must know: test rows, a misleading view name, a sentinel date. */
export interface NoteDefinition {
  text: string;
  severity: NoteSeverity;
  applies_to?: NoteTarget[];
  service_wide?: boolean;
}

export type SemanticDefinition =
  | TermDefinition
  | MetricDefinition
  | QueryDefinition
  | NoteDefinition;

export interface SemanticEntry {
  id: number;
  service: string;
  kind: SemanticKind;
  name: string;
  description: string | null;
  definition: any;
  status: SemanticStatus;
  source: string;
  stale_reason: string | null;
  approved_date: string | null;
  approved_by_id: number | null;
  created_date: string;
  last_modified_date: string;
}

export interface SemanticRunWith {
  tool: string;
  service?: string;
  arguments: Record<string, unknown>;
}

export interface SemanticPreviewBlock {
  guidance?: string;
  /** Approved warning notes, one sentence each, listed before the metrics. */
  warnings?: string[];
  glossary?: Array<{
    term: string;
    meaning: string;
    synonyms?: string[];
    /** The mapping, inlined by the server (older servers nest it as maps_to). */
    table?: string;
    field?: string;
    value?: MappedValue;
    filter?: string;
    maps_to?: TermMapping;
  }>;
  metrics?: Array<{
    name: string;
    description?: string;
    unit?: string;
    examples?: string[];
    params?: SemanticParam[];
    run_with: SemanticRunWith;
  }>;
  verified_queries?: Array<{
    name: string;
    question: string;
    description?: string;
    examples?: string[];
    params?: SemanticParam[];
    run_with: SemanticRunWith;
  }>;
  /** Approved info notes, after the queries. */
  notes?: string[];
  omitted?: unknown;
}

/** A glossary entry's mapping as "table.field = value" / "table where filter". */
export function glossaryTarget(
  g: {
    table?: string;
    field?: string;
    value?: unknown;
    filter?: string;
    maps_to?: TermMapping;
  },
  t: Translate
): string {
  const m = g.maps_to ?? g;
  if (!m.table) return '';
  let out = m.field ? `${m.table}.${m.field}` : m.table;
  if (m.value !== undefined && m.value !== '') out += ` = ${m.value}`;
  if (m.filter) out += t('summary.where', { filter: m.filter });
  return out;
}

export interface SemanticSeedReport {
  candidates: number;
  created: number;
  skipped: number;
  failed?: SemanticRejected[];
  entries: SemanticEntry[];
  dry_run?: boolean;
}

export interface SemanticRejected {
  index?: number;
  kind: string;
  name: string;
  reason: string;
}

export interface SemanticDraftReport {
  ai_service: string;
  model: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
  proposed: number;
  created: number;
  rejected: SemanticRejected[];
  /** Accepted, but not stored. */
  failed?: SemanticRejected[];
  truncated?: boolean;
  note?: string;
  entries: SemanticEntry[];
  dry_run?: boolean;
}

export interface SemanticDraftRequest {
  ai_service: string;
  tables?: string[];
  max_entries?: number;
  model?: string;
  /** Opt-in: include sample rows in what the model reads. */
  include_samples?: boolean;
}

export interface SemanticImportReport {
  created: number;
  updated: number;
  unchanged: number;
  approved: number;
  failed: SemanticRejected[];
}

export interface SemanticExportDoc {
  service?: string;
  exported_at?: string;
  entries: Array<{
    kind: SemanticKind;
    name: string;
    description?: string | null;
    definition: any;
    status?: SemanticStatus;
  }>;
}

export const columnId = (table: string, field: string): string =>
  `${table}.${field}`.toLowerCase();

/** The columns that a term or a note of the catalog is about. */
export function explainedColumns(
  entries: ReadonlyArray<Pick<SemanticEntry, 'kind' | 'status' | 'definition'>>
): Set<string> {
  return new Set(
    entries
      .filter(({ status }) => status !== 'stale')
      .flatMap(
        ({ kind, definition }): Array<Partial<NoteTarget>> =>
          kind === 'term'
            ? [definition?.maps_to ?? {}]
            : kind === 'note'
              ? (definition?.applies_to ?? [])
              : []
      )
      .flatMap(({ table, field }) =>
        table && field ? [columnId(table, field)] : []
      )
  );
}

/** An export document from pasted text, or null when it is not one. */
export function parseExportDoc(text: string): SemanticExportDoc | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const entries = Array.isArray(parsed)
    ? parsed
    : (parsed as { entries?: unknown })?.entries;
  if (!Array.isArray(entries)) return null;
  const doc = (Array.isArray(parsed) ? {} : parsed) as Record<string, unknown>;
  return { ...doc, entries } as SemanticExportDoc;
}

export interface AiConnectionRow {
  id: number;
  name: string;
  label?: string;
}

export interface SemanticValidateResult {
  checked: number;
  stale: Array<{
    id: number;
    kind: SemanticKind;
    name: string;
    reason: string;
  }>;
  /** Entries this session could not check; their status is unchanged. */
  unchecked?: Array<{
    id: number;
    kind: SemanticKind;
    name: string;
    reason: string;
  }>;
}

/** One database in GET /system/semantic?all=true. */
export interface SemanticOverviewRow {
  service: string;
  label?: string | null;
  type?: string | null;
  counts: Partial<
    Record<SemanticKind, Partial<Record<SemanticStatus, number>>>
  >;
}

/** Entry counts of one overview row, summed over the kinds. */
export function overviewTotals(
  row: Pick<SemanticOverviewRow, 'counts'>
): Record<SemanticStatus, number> {
  const out = { draft: 0, approved: 0, stale: 0 };
  for (const byStatus of Object.values(row.counts ?? {})) {
    for (const s of SEMANTIC_STATUSES) out[s] += byStatus?.[s] ?? 0;
  }
  return out;
}

/** An MCP service, as far as the catalog cares about it. */
export interface SemanticMcpServer {
  id: number;
  name: string;
  label: string;
  isActive: boolean;
  /** Its semantic catalog switch. One switch covers every database it exposes. */
  semanticCatalog: boolean;
  /** Approved metrics and queries are tools of their own there. */
  semanticTools?: boolean;
  /** It has get_semantics once the catalog is switched on. */
  hasLookup?: boolean;
  /** Service names it exposes, lower case; null = every database. */
  exposes: string[] | null;
}

/** "Data agent: 6 to 7 tools" */
export interface PlannedTools {
  server: string;
  from: number;
  to: number;
}

export function exposesService(
  server: Pick<SemanticMcpServer, 'exposes'>,
  service: string
): boolean {
  return (
    server.exposes === null || server.exposes.includes(service.toLowerCase())
  );
}

/** Other databases whose catalog this server hands out as well. */
export function othersOf(
  server: Pick<SemanticMcpServer, 'exposes'>,
  service: string,
  rows: SemanticOverviewRow[]
): string[] {
  const here = service.toLowerCase();
  return rows
    .filter(
      r =>
        r.service.toLowerCase() !== here &&
        exposesService(server, r.service) &&
        overviewTotals(r).approved > 0
    )
    .map(r => r.label || r.service);
}

/** Names spelled out where a switch reaches other databases. */
const NAMES_SHOWN = 5;

/** "A, B and C", or how many more there are. */
export function listed(names: string[], t: Translate, lang: string): string {
  const rest = names.length - NAMES_SHOWN;
  return new Intl.ListFormat(lang, { type: 'conjunction' }).format(
    rest > 1
      ? [...names.slice(0, NAMES_SHOWN), t('switch.more', { count: rest })]
      : names
  );
}

/** What to run: a stored entry, or a definition that is not saved yet. */
export type SemanticRunTarget =
  | { id: number }
  | { kind: SemanticKind; definition: SemanticDefinition };

/**
 * The REST request an entry stands for (POST {service}/_request). The server
 * builds it and fills the params; it does not run it. Running it is an
 * ordinary GET as the signed-in user, so roles, masking and audit apply.
 */
export interface SemanticRequest {
  method: 'GET';
  /** Relative to /api/v2, already URL-encoded: claims/_table/members */
  path: string;
  query: Record<string, string | number | boolean>;
  /**
   * Result columns in order, for metrics: what to call each one. `key` is its
   * name in a row, in any case; older servers leave it out.
   */
  columns?: Array<{ label: string; aggregate: boolean; key?: string }>;
}

export interface SemanticRunResult {
  rows: Array<Record<string, unknown>>;
  /** Total matching rows, when the request asked for it. */
  count: number | null;
  /** What Data Masking left out of the request; null when nothing. */
  masking?: MaskingNote | null;
}

/** The URL of a built request, encoded so it can be pasted anywhere. */
export function requestUrl(req: SemanticRequest, origin: string): string {
  // Filters are full of ( ) and ', which a shell would act on.
  const enc = (v: unknown) =>
    encodeURIComponent(String(v)).replace(
      /[!'()*]/g,
      c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
    );
  const query = Object.entries(req.query)
    .map(([name, value]) => `${enc(name)}=${enc(value)}`)
    .join('&');
  return `${origin}${BASE_URL}/${req.path}${query ? `?${query}` : ''}`;
}

const DECIMAL = /^(-?)(0|[1-9]\d*)(?:\.(\d+))?$/;

/**
 * A number in the reader's notation, or null when the value is not one. SQL
 * drivers return large and decimal numbers as text, so text counts too; no
 * digit goes through a float, so none is rounded away.
 */
export function numberText(value: unknown, locale: string): string | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const m = DECIMAL.exec(String(value).trim());
  if (!m) return null;
  const [, sign, whole, digits = ''] = m;
  // 4059.50 is an amount; the zeros of 92799.600000000000 are padding.
  const decimals = digits.length > 2 ? digits.replace(/0+$/, '') : digits;
  const format = new Intl.NumberFormat(locale);
  const point = format.format(1.5).charAt(1);
  return (
    (sign && /[1-9]/.test(whole + digits) ? sign : '') +
    format.format(BigInt(whole)) +
    (decimals && point + decimals)
  );
}

const PLACEHOLDER = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g;
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Distinct {placeholder} names a filter uses, in first-use order. */
export function filterPlaceholders(
  filter: string | null | undefined
): string[] {
  const out: string[] = [];
  for (const m of (filter ?? '').matchAll(PLACEHOLDER)) {
    if (!out.includes(m[1])) out.push(m[1]);
  }
  return out;
}

function trimmed(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

function cleanStrings(list: unknown): string[] | undefined {
  const rows = (Array.isArray(list) ? list : []).map(trimmed).filter(s => !!s);
  return rows.length ? rows : undefined;
}

function cleanParams(params: SemanticParam[] | undefined) {
  const rows = (params ?? [])
    .filter(p => trimmed(p.name))
    .map(p => {
      // Every parameter is required. It is always explicit: the server stores
      // it, so an untouched entry must compare equal to what it returned.
      const out: SemanticParam = {
        name: p.name.trim(),
        type: p.type,
        required: true,
      };
      if (trimmed(p.description)) out.description = p.description!.trim();
      return out;
    });
  return rows.length ? rows : undefined;
}

/**
 * The value to store for an edited mapping. Text the admin left alone keeps
 * the stored scalar (2 stays a number, null stays null); changed text keeps
 * its type when it still reads as one.
 */
export function mappedValue(
  original: MappedValue | undefined,
  text: string
): MappedValue {
  if (original !== undefined && text === String(original)) return original;
  const s = text.trim();
  const n = Number(s);
  if (typeof original === 'number' && Number.isFinite(n) && String(n) === s) {
    return n;
  }
  if (typeof original === 'boolean' && (s === 'true' || s === 'false')) {
    return s === 'true';
  }
  return s;
}

/**
 * Drop empty optionals so the stored definition is what an admin would
 * write by hand (and so a no-op edit compares equal to the original).
 */
export function cleanDefinition(
  kind: SemanticKind,
  def: any
): SemanticDefinition {
  const put = (o: any, k: string, v: unknown) => {
    if (v === undefined || v === '' || v === null) return;
    if (Array.isArray(v) && !v.length) return;
    o[k] = v;
  };
  if (kind === 'term') {
    const out: any = { meaning: trimmed(def.meaning) };
    put(
      out,
      'synonyms',
      (def.synonyms ?? []).map(trimmed).filter((s: string) => !!s)
    );
    const m = def.maps_to;
    if (m && trimmed(m.table)) {
      const map: any = { table: m.table };
      put(map, 'field', trimmed(m.field));
      // Not put(): 0, false, null and '' are values, only undefined is none.
      if (trimmed(m.field) && m.value !== undefined) map.value = m.value;
      put(map, 'filter', trimmed(m.filter));
      out.maps_to = map;
    }
    // Stored only when on, so an older entry round-trips unchanged.
    if (def.service_wide === true) out.service_wide = true;
    return out;
  }
  if (kind === 'note') {
    const out: any = {
      text: trimmed(def.text),
      severity: def.severity === 'info' ? 'info' : 'warning',
    };
    put(
      out,
      'applies_to',
      (def.applies_to ?? [])
        .filter((t: NoteTarget) => trimmed(t?.table))
        .map((t: NoteTarget) => {
          const target: any = { table: t.table };
          put(target, 'field', trimmed(t.field));
          return target;
        })
    );
    if (def.service_wide === true) out.service_wide = true;
    return out;
  }
  if (kind === 'metric') {
    const out: any = {
      table: def.table,
      aggregates: (def.aggregates ?? []).map((a: MetricAggregate) => {
        const agg: any = { function: a.function, field: a.field };
        put(agg, 'alias', trimmed(a.alias));
        return agg;
      }),
    };
    put(out, 'filter', trimmed(def.filter));
    put(out, 'group_by', def.group_by);
    put(out, 'unit', trimmed(def.unit));
    put(out, 'params', cleanParams(def.params));
    put(out, 'examples', cleanStrings(def.examples));
    return out;
  }
  const out: any = { question: trimmed(def.question), table: def.table };
  put(out, 'fields', def.fields);
  put(out, 'filter', trimmed(def.filter));
  put(out, 'order', trimmed(def.order));
  if (def.limit !== null && def.limit !== undefined && def.limit !== '') {
    out.limit = Number(def.limit);
  }
  put(out, 'related', trimmed(def.related));
  put(out, 'params', cleanParams(def.params));
  put(out, 'examples', cleanStrings(def.examples));
  return out;
}

function checkParams(
  params: SemanticParam[] | undefined,
  errors: string[],
  t: Translate
) {
  const seen = new Set<string>();
  for (const p of params ?? []) {
    const n = trimmed(p.name);
    if (!n) continue;
    if (!IDENTIFIER.test(n)) {
      errors.push(t('validation.paramName', { name: n }));
    }
    if (seen.has(n)) errors.push(t('validation.paramTwice', { name: n }));
    seen.add(n);
    if (!PARAM_TYPES.includes(p.type)) {
      errors.push(t('validation.paramType', { name: n }));
    }
  }
}

/** Blocking problems the server would reject anyway. Empty = OK to save. */
export function validateDefinition(
  kind: SemanticKind,
  def: any,
  name: string,
  t: Translate
): string[] {
  const errors: string[] = [];
  if (!trimmed(name)) errors.push(t('validation.name'));
  if (kind === 'term') {
    if (!trimmed(def.meaning)) errors.push(t('validation.meaning'));
    const m = def.maps_to;
    if (m && m.value !== undefined && m.value !== '' && !trimmed(m.field)) {
      errors.push(t('validation.mapValueField'));
    }
    return errors;
  }
  if (kind === 'note') {
    if (!trimmed(def.text)) errors.push(t('validation.text'));
    (def.applies_to ?? []).forEach((target: NoteTarget, i: number) => {
      if (!trimmed(target?.table)) {
        errors.push(t('validation.targetTable', { n: i + 1 }));
      }
    });
    return errors;
  }
  if (!trimmed(def.table)) errors.push(t('validation.table'));
  if (kind === 'metric') {
    const aggs: MetricAggregate[] = def.aggregates ?? [];
    if (!aggs.length) errors.push(t('validation.aggregates'));
    aggs.forEach((a, i) => {
      if (!AGGREGATE_FUNCTIONS.includes(a.function)) {
        errors.push(t('validation.aggFunction', { n: i + 1 }));
      }
      if (!trimmed(a.field)) {
        errors.push(t('validation.aggField', { n: i + 1 }));
      } else if (a.field === '*' && a.function !== 'COUNT') {
        errors.push(t('validation.aggStar', { n: i + 1 }));
      }
    });
    checkParams(def.params, errors, t);
    return errors;
  }
  if (!trimmed(def.question)) errors.push(t('validation.question'));
  if (def.limit !== null && def.limit !== undefined && def.limit !== '') {
    const n = Number(def.limit);
    if (!Number.isInteger(n) || n < 1 || n > 1000) {
      errors.push(t('validation.limit'));
    }
  }
  checkParams(def.params, errors, t);
  return errors;
}

/** Key-order independent JSON, for "did the definition change" checks. */
export function stableStringify(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter(k => o[k] !== undefined)
      .sort()
      .map(k => `${JSON.stringify(k)}:${stableStringify(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v);
}

/**
 * Plain text from a message whose HTML entities the server encoded, decoded
 * once. A textarea's content is text only, so no markup is ever built.
 */
function decodeEntities(s: string): string {
  if (!s.includes('&')) return s;
  const el = document.createElement('textarea');
  el.innerHTML = s;
  return el.value;
}

/** The server's error text for a failed call (400 bodies are not camelCased). */
export function serverMessage(err: any, t: Translate): string {
  const raw = err?.raw ?? err?.error;
  const msg =
    raw?.error?.message ??
    (typeof raw?.message === 'string' ? raw.message : null) ??
    err?.message;
  return typeof msg === 'string' && msg
    ? decodeEntities(msg)
    : t('errors.requestFailed');
}

/** How many table names a picker renders at once; typing narrows the rest. */
export const TABLE_PICKER_LIMIT = 50;

/**
 * Table names matching a typed query (case-insensitive substring, names that
 * start with it first), capped at `limit`. `hidden` is how many more matched.
 */
export function filterTables(
  tables: readonly string[],
  query: string,
  limit = TABLE_PICKER_LIMIT
): { matches: string[]; hidden: number } {
  const q = (query ?? '').trim().toLowerCase();
  const hits = q
    ? tables.filter(t => t.toLowerCase().includes(q))
    : [...tables];
  if (q) {
    const rank = (t: string) => (t.toLowerCase().startsWith(q) ? 0 : 1);
    hits.sort((a, b) => rank(a) - rank(b));
  }
  return {
    matches: hits.slice(0, limit),
    hidden: Math.max(0, hits.length - limit),
  };
}
