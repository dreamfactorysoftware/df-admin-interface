import { groupOf } from '../column-state';
import { MaskedColumn } from '../data-masking.types';

type Words = (key: string) => string;

/** A cell that starts like a formula is text to a spreadsheet, too. */
const cell = (value: string | null | undefined): string => {
  const text = `${value ?? ''}`;
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
};

/** The list of columns as a file; examples are left out of it. */
export function columnsCsv(columns: MaskedColumn[], t: Words): string {
  const head = [
    'database',
    'table',
    'column',
    'type',
    'state',
    'class',
    'comesAs',
    'decidedBy',
    'decidedAt',
    'reason',
  ].map(key => t(`columns.csv.${key}`));
  const rows = columns.map(c => [
    c.service,
    c.table,
    c.column,
    c.type,
    t(`filters.${groupOf(c)}`),
    c.class && t(`classes.${c.class}`),
    c.verdict === 'clear' ? '' : t(`formats.${c.format ?? 'redact'}`),
    c.source === 'admin' ? c.decidedBy : '',
    c.source === 'admin' ? c.decidedAt : '',
    c.reason,
  ]);
  return [head, ...rows].map(row => row.map(cell).join(',')).join('\r\n');
}
