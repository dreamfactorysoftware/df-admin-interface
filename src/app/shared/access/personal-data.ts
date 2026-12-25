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
}

/** Table -> the columns whose values are masked once masking is on. */
export function maskedByScan(
  columns: ScannedColumn[]
): Map<string, Set<string>> {
  const found = new Map<string, Set<string>>();
  for (const { table, column, verdict } of columns) {
    if (verdict !== 'masked') continue;
    found.set(table, (found.get(table) ?? new Set()).add(column));
  }
  return found;
}

/** Table -> the columns that a scan marked as personal. A table that was
 *  scanned and is clear has an empty list. */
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
