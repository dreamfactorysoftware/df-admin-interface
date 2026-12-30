import { MaskingMode } from '../adf-data-masking/data-masking.types';
import { BaselineControl, BaselineDetail } from './compliance.types';
import { ClearedColumn } from './report-readers';

/** One database that Data Masking covers. */
export interface DatabaseState {
  scannedAt: string | null;
  /** The last scan could not read it, or its history is not known. */
  unsure: boolean;
  /** It has no tables, so there is nothing to scan. */
  empty: boolean;
}

/** What the checks depend on, as it is now. */
export interface MaskingState {
  mode: MaskingMode;
  /** Columns the last scans read. */
  columns: number;
  /** Null or missing: not known, so the server's answer stands. */
  databases?: DatabaseState[] | null;
  /** Checks about readers who get real values now, whatever new keys get.
   *  Missing where values are not set reader by reader. */
  concerns?: string[];
}

/** They set what masking does: with masking off they do nothing. */
const NEEDS_MASKING = [
  'masking.format',
  'access.ai',
  'access.admins_all',
  'access.grant_expiry',
  'access.roles_restricted',
  'platform.root_admin',
];
/** They look at the scanned columns. */
const NEEDS_COLUMNS = [
  'masking.scanned',
  'masking.review',
  'masking.classes',
  'masking.format',
];

/** The server says it is set and only waits for masking. */
const WAITS = /, but masking is (in Preview|off)/i;
const waits = (c: BaselineControl) =>
  c.code ? c.code === 'waits_for_masking' : WAITS.test(c.detail ?? '');

/**
 * What a check about scanning says when databases without tables do not count.
 * Null when that changes nothing.
 */
function withoutEmpty(
  c: BaselineControl,
  state: MaskingState,
  now: number
): 'pass' | 'empty' | null {
  const all = state.databases ?? [];
  const rest = all.filter(d => !d.empty);
  const days = /(\d+) days/.exec(c.title)?.[1];
  const about =
    c.id === 'masking.mode'
      ? state.mode === 'on'
      : c.id === 'masking.scanned' && !!days;
  if (c.status !== 'fail' || !about || rest.length === all.length) return null;
  if (!rest.length) return 'empty';
  const since = c.id === 'masking.scanned' ? now - +days! * 86_400_000 : 0;
  return rest.every(
    d => !d.unsure && !!d.scannedAt && Date.parse(d.scannedAt) >= since
  )
    ? 'pass'
    : null;
}

/**
 * A check as it stands. A setting that waits for masking is not in force yet.
 * One that found no column to look at has nothing to check yet. A check that fails
 * keeps failing, unless there was nothing it could have looked at.
 */
export function trueControl(
  c: BaselineControl,
  state: MaskingState,
  now = Date.now()
): BaselineControl {
  const status = withoutEmpty(c, state, now);
  if (status) {
    return {
      ...c,
      status,
      detail: null,
      fix: { kind: 'none', route: null },
    };
  }
  const nothing = state.columns === 0 && NEEDS_COLUMNS.includes(c.id);
  // "Not scanned" is a finding of its own.
  if (nothing && (c.status === 'pass' || c.id !== 'masking.scanned')) {
    return c.status === 'pass' || c.status === 'fail'
      ? { ...c, status: 'empty', fix: { kind: 'none', route: null } }
      : c;
  }
  if (
    state.mode !== 'on' &&
    (c.status === 'pass'
      ? // A server that gives codes looks at the mode itself.
        !c.code && (NEEDS_MASKING.includes(c.id) || c.id === 'masking.mode')
      : c.status === 'fail' &&
        NEEDS_MASKING.includes(c.id) &&
        waits(c) &&
        !state.concerns?.includes(c.id))
  ) {
    return { ...c, status: 'inactive' };
  }
  return c;
}

export function trueDetail(
  d: BaselineDetail,
  state: MaskingState | null
): BaselineDetail {
  const now = state ?? stateFrom(d);
  return { ...d, controls: d.controls.map(c => trueControl(c, now)) };
}

/** Masking could not be read: the server's own check says whether it is on. */
function stateFrom(d: BaselineDetail): MaskingState {
  const mode = d.controls.find(c => c.id === 'masking.mode');
  return { mode: mode?.status === 'pass' ? 'on' : 'off', columns: -1 };
}

export interface CheckCounts {
  pass: number;
  fail: number;
  inactive: number;
  empty: number;
  manual: number;
  /** Everything the interface can check; manual ones are not. */
  checked: number;
}

/** Only a check that is true now counts for the score; none is left out. */
export function countChecks(controls: BaselineControl[]): CheckCounts {
  const n = { pass: 0, fail: 0, inactive: 0, empty: 0, manual: 0, na: 0 };
  for (const c of controls) n[c.status]++;
  const { pass, fail, inactive, empty, manual } = n;
  return {
    pass,
    fail,
    inactive,
    empty,
    manual,
    checked: pass + fail + inactive + empty,
  };
}

// ---------------------------------------------------------------- files

export interface ExportFacts {
  instance: string;
  preparedBy: string;
  mode: string | null;
  /** ISO time. */
  at: string;
  /** What a check that is not in force, or has nothing to check, says. */
  inactive: string;
  empty: string;
  /** What a passing check leaves out, or null. */
  note: (c: BaselineControl) => string | null;
  /** Columns a person marked not sensitive; null = could not be read. */
  cleared: ClearedColumn[] | null;
}

const FILE_STATUS: Partial<Record<BaselineControl['status'], string>> = {
  inactive: 'not in force',
  empty: 'nothing to check yet',
};
const fileStatus = (c: BaselineControl) => FILE_STATUS[c.status] ?? c.status;
/** The words for a check that is not in force or has nothing to check. */
const fileDetail = (c: BaselineControl, facts: ExportFacts) =>
  c.status === 'inactive' || c.status === 'empty'
    ? facts[c.status]
    : [...new Set([c.detail, facts.note(c)])].filter(Boolean).join(' ') || null;

/** The server's evidence file with the checks as they stand. */
export function exportJson(
  serverText: string,
  d: BaselineDetail,
  facts: ExportFacts
): string {
  const report = JSON.parse(serverText) as Record<string, unknown>;
  const { pass, fail, inactive, empty, manual } = countChecks(d.controls);
  const byId = new Map(d.controls.map(c => [c.id, c]));
  const controls = (report['controls'] ?? []) as Array<Record<string, unknown>>;
  return JSON.stringify(
    {
      ...report,
      prepared_by: facts.preparedBy,
      opened_at: facts.instance,
      score: {
        pass,
        fail,
        not_in_force: inactive,
        nothing_to_check_yet: empty,
        manual,
        total: d.controls.length,
      },
      controls: controls.map(c => {
        const now = byId.get(String(c['id']));
        return now
          ? { ...c, status: fileStatus(now), detail: fileDetail(now, facts) }
          : c;
      }),
      marked_not_sensitive_by_a_person:
        facts.cleared?.map(c => ({
          column: c.id,
          decided_by: c.by,
          decided_at: c.at,
          reason: c.reason,
        })) ?? null,
    },
    null,
    2
  );
}

/** A cell stays text in a spreadsheet, whatever it starts with. */
export function cell(value: string): string {
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function exportCsv(
  d: BaselineDetail,
  facts: ExportFacts,
  disclaimer: string
): string {
  const head = [
    'baseline_id',
    'baseline',
    'control_id',
    'title',
    'status',
    'detail',
    'references',
    'generated_at',
    'frameworks',
    'disclaimer',
    'instance',
    'prepared_by',
    'masking_mode',
  ];
  const rows = d.controls.map(c => [
    d.id,
    d.name,
    c.id,
    c.title,
    fileStatus(c),
    fileDetail(c, facts) ?? '',
    c.refs.join('; '),
    facts.at,
    d.frameworks.join('; '),
    disclaimer,
    facts.instance,
    facts.preparedBy,
    facts.mode ?? 'unknown',
  ]);
  return [head, ...rows].map(r => r.map(cell).join(',')).join('\n') + '\n';
}
