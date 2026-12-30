import type { MaskFormat } from 'src/app/adf-data-masking/data-masking.catalog';
import type { Alike, ScannedValue } from './one-record';

/** Column names that say by themselves that they hold personal data. A masking
 *  scan knows better; this is for tables it has not seen. */
const PERSONAL =
  /(^|_)(ssn|social_security(_\w+)?|national_id|tax_id|tin|passport\w*|driver\w*_licen[cs]e\w*|date_of_birth|birth_?da(te|y)|dob|e_?mail(_address)?|phone(_(number|no))?|mobile(_(number|no))?|(first|last|full|middle|maiden)_?name|surname|(street|home|postal|mailing)_address|iban|(credit_)?card_(number|no)|cvv2?|(bank_)?account_(number|no)|routing_number|salary|diagnos[ie]s|medical\w*|ethnicity|religion|password\w*|passwd)(_|$)/;

/** "fullName", "Full Name" and "full_name" are the same column name. */
const plain = (name: string) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .toLowerCase();

export function looksPersonal(name: string): boolean {
  return PERSONAL.test(plain(name));
}

export interface ScannedColumn {
  table: string;
  column: string;
  verdict: 'masked' | 'review' | 'clear';
  /** Its group on Data masking; older servers do not send it. */
  stands?: string;
  /** How it comes masked, and what that looks like. */
  format?: MaskFormat | null;
  example?: string | null;
  /** The others that name the same record, where this one follows them. */
  alike?: Alike | null;
}

/** A key that names the same record as a personal column is masked with it, so
 *  it is listed like one, with the stand-in of the other. `among`: where to
 *  look for the others, if that is more than this list. */
export function withAlike<T extends ScannedValue>(
  columns: T[],
  among: ScannedValue[] = columns
): T[] {
  return columns.map(column => {
    const { alike, service } = column;
    if (column.verdict !== 'clear' || !alike?.with.length) return column;
    const like = among.find(
      c => c.verdict !== 'clear' && alike.with.includes(placeOf(c, service))
    );
    const stand = alike.asLinked
      ? { label: '', ...alike.asLinked }
      : like?.formats?.find(({ format }) => STAND_INS.includes(format));
    return {
      ...column,
      // It waits for a decision as long as the other does.
      verdict: like?.verdict ?? 'masked',
      class: alike.class,
      format: stand?.format ?? like?.format ?? null,
      example: stand?.example ?? like?.example,
      formats: stand ? [stand] : [],
    };
  });
}
const placeOf = ({ service, table, column }: ScannedValue, own = '') =>
  `${service ?? own}.${table}.${column}`;

/** Forms that give the same record the same stand-in. */
export const STAND_INS: Array<string | null | undefined> = ['number', 'token'];

/** Table -> the columns that a scan marked as personal, those that wait for a
 *  decision too: the server masks both. A table that was scanned and is clear
 *  has an empty list. */
export function personalByScan(
  columns: ScannedColumn[]
): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const { table, column, verdict } of columns) {
    const list = found.get(table) ?? [];
    if (verdict !== 'clear') list.push(column);
    found.set(table, list);
  }
  return found;
}
