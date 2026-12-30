/** What a table says about one of its columns. */
export interface SampleField {
  name: string;
  type: string;
  allowNull?: boolean;
  autoIncrement?: boolean;
  isPrimaryKey?: boolean;
}

/** A value that shows what kind of value belongs there. */
export function sampleValue(type: string): unknown {
  switch ((type || '').toLowerCase()) {
    case 'integer':
    case 'int':
    case 'id':
    case 'reference':
    case 'number':
    case 'float':
    case 'double':
    case 'decimal':
      return 0;
    case 'boolean':
    case 'bool':
      return false;
    case 'timestamp':
    case 'datetime':
    case 'datetime_on_create':
    case 'datetime_on_update':
      return '2025-01-01T00:00:00Z';
    case 'date':
      return '2025-01-01';
    case 'time':
      return '00:00:00';
    default:
      return 'string';
  }
}

/** Enough to show the shape of a record without filling the page. */
const SHOWN = 6;

/** A new record: every column that has to have a value, then others. */
export function sampleRecord(fields: SampleField[]): Record<string, unknown> {
  const own = fields.filter(
    ({ autoIncrement, type }) => !autoIncrement && type !== 'id'
  );
  const must = own.filter(({ allowNull }) => allowNull === false);
  const rest = own.filter(field => !must.includes(field));
  const shown = new Set([
    ...must,
    ...rest.slice(0, Math.max(0, SHOWN - must.length)),
  ]);
  return Object.fromEntries(
    own
      .filter(f => shown.has(f))
      .map(({ name, type }) => [name, sampleValue(type)])
  );
}
