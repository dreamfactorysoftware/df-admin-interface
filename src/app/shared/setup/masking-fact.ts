import { Observable, catchError, of } from 'rxjs';
import type { DfDataMaskingApiService } from 'src/app/adf-data-masking/data-masking-api.service';
import type {
  MaskedColumn,
  ServiceTables,
} from 'src/app/adf-data-masking/data-masking.types';
import { isLikely } from 'src/app/adf-data-masking/column-state';
import { RealValues, columnId, onlyColumns } from '../access/real-values';
import { silent } from '../utilities/http-contexts';
import type { MaskingFact } from './setup.logic';

/** More than this are not read for the sake of a number. */
const MOST_COLUMNS = 1000;

const columnsOf = (services: ServiceTables[]): number =>
  services
    .flatMap(({ tables = [] }) => tables)
    .reduce((n, { strip = [] }) => n + strip.length, 0);

/** The columns, to count those to check as everywhere; null
 *  where they are too many or could not be read. */
export const columnsToCount = (
  services: ServiceTables[],
  api: DfDataMaskingApiService,
  service?: string
): Observable<MaskedColumn[] | null> => {
  const count = columnsOf(services);
  return count && count <= MOST_COLUMNS
    ? api.columns(service, silent()).pipe(catchError(() => of(null)))
    : of(null);
};

/**
 * Personal data as it is counted everywhere: columns that hold some, and beside
 * them those that probably do and wait for a decision. Without the columns the second
 * number is only what the scan is not sure about. Who gets real values is asked
 * of both: what probably is personal goes out like the rest.
 */
export function maskingFact(
  services: ServiceTables[],
  values: RealValues,
  columns: MaskedColumn[] | null
): MaskingFact {
  const personal = new Set<string>();
  const facts = services.map(({ service, scannedAt, tables = [] }) => {
    const count = (of: 'masked' | 'review') =>
      tables.reduce((sum, t) => sum + (t.columns?.[of] ?? 0), 0);
    for (const { name: table, strip = [] } of tables) {
      for (const { column, mark } of strip) {
        if (mark !== 'clear') {
          personal.add(columnId({ service, table, column }));
        }
      }
    }
    const review = columns
      ? columns.filter(c => c.service === service && isLikely(c)).length
      : count('review');
    return [
      service,
      {
        scanned: !!scannedAt,
        masked: count('masked'),
        review,
        ...(!columns && { reviewCut: true }),
      },
    ];
  });
  // A server that does not list them is taken at its word.
  return {
    values: columnsOf(services) ? onlyColumns(values, personal) : values,
    services: Object.fromEntries(facts),
  };
}
