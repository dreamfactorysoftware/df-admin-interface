import type { OpenedKey } from 'src/app/adf-key-link/opened-key';
import { AccessRow, VERB, Verb, tableVerbs } from '../access/access-rule';
import type { Caller } from '../access/access.types';
import { tablesIn } from '../components/df-scope-map/api-lookup.service';

/** So many tables the page of a link shows by name. */
const MOST_TABLES = 3;
/** From outside; what only scripts or agents may do is not for the receiver. */
const OUTSIDE = 1;
const LETTERS: Array<[string, number]> = [
  ['r', VERB.GET],
  ['c', VERB.POST],
  ['u', VERB.PUT | VERB.PATCH],
  ['d', VERB.DELETE],
];

const verbsIn = ({ verbMask }: AccessRow): string[] =>
  (Object.keys(VERB) as Verb[]).filter(verb => verbMask & VERB[verb]);

/** What a link to this key would give, as far as its role says it. Without the
 *  key. */
export function previewOf(
  { name, active, rows, limits }: Caller,
  origin: string
): OpenedKey {
  const own = rows.filter(row => row.requestorMask & OUTSIDE && row.verbMask);
  const services = [...new Set(own.map(({ service }) => service))];
  const tables = services
    .flatMap(service =>
      service === null
        ? []
        : tablesIn(
            own
              .filter(row => row.service === service)
              .map(({ component }) => component ?? '')
          ).map(table => {
            const verbs = tableVerbs(own, service, table);
            return {
              service,
              table,
              can: LETTERS.filter(([, mask]) => verbs & mask)
                .map(([letter]) => letter)
                .join(''),
              address: `${origin}/${service}/_table/${table}`,
              rows: null,
              rows_why: null,
            };
          })
    )
    .filter(({ can }) => can)
    .sort((a, b) => +b.can.includes('r') - +a.can.includes('r'));
  return {
    name,
    active,
    api_key: '',
    made_by: null,
    expires_at: '',
    can: own.map(row => ({
      service: row.service,
      label: null,
      type: null,
      components: [row.component ?? ''],
      verbs: verbsIn(row),
    })),
    tables: tables.slice(0, MOST_TABLES),
    more_tables: Math.max(0, tables.length - MOST_TABLES),
    limits: (limits ?? []).map(({ rate, period }) => ({
      calls: rate,
      per: period,
    })),
  };
}
