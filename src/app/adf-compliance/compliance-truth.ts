import { MaskingMode } from '../adf-data-masking/data-masking.types';
import { BaselineControl, BaselineDetail } from './compliance.types';

/** What the checks depend on, as it is now. */
export interface MaskingState {
  mode: MaskingMode;
  /** Columns the last scans read. */
  columns: number;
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

/**
 * A check as it stands. A setting that waits for masking is not in force yet.
 * One that found no column to look at has nothing to check yet. A check that fails
 * keeps failing, unless there was nothing it could have looked at.
 */
export function trueControl(
  c: BaselineControl,
  state: MaskingState
): BaselineControl {
  const nothing = state.columns === 0 && NEEDS_COLUMNS.includes(c.id);
  // "Not scanned" is a finding of its own.
  if (nothing && (c.status === 'pass' || c.id !== 'masking.scanned')) {
    return c.status === 'pass' || c.status === 'fail'
      ? { ...c, status: 'empty', fix: { kind: 'none', route: null } }
      : c;
  }
  if (
    c.status === 'pass' &&
    state.mode !== 'on' &&
    (NEEDS_MASKING.includes(c.id) || c.id === 'masking.mode')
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
  mode: MaskingMode | null;
  /** ISO time. */
  at: string;
  /** What a check that is not in force, or has nothing to check, says. */
  inactive: string;
  empty: string;
}

const FILE_STATUS: Partial<Record<BaselineControl['status'], string>> = {
  inactive: 'not in force',
  empty: 'nothing to check yet',
};
const fileStatus = (c: BaselineControl) => FILE_STATUS[c.status] ?? c.status;
/** The words for a check that is not in force or has nothing to check. */
const fileDetail = (c: BaselineControl, facts: ExportFacts) =>
  c.status === 'inactive' || c.status === 'empty' ? facts[c.status] : c.detail;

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
    },
    null,
    2
  );
}

/** A cell stays text in a spreadsheet, whatever it starts with. */
function cell(value: string): string {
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
