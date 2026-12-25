import { shareOrigin } from '../../utilities/local-address';
import { TranslocoService } from '@ngneat/transloco';
import { reachableTables } from '../../access/access-rule';
import { describeAccess } from '../../access/access-words';
import { Caller } from '../../access/access.types';
import { API_KEY_HEADER } from '../../constants/http-headers';
import { BASE_URL } from '../../constants/urls';

/** What a developer needs to call one API. */
export interface Handover {
  serviceName: string;
  serviceLabel: string;
  /** Tables of the API; empty for one without tables. */
  tables: string[];
  /** Leaves a placeholder for the key when missing. */
  caller?: Caller;
}

/** Longer lists are in the docs that the text links to. */
const MAX_TABLES = 30;

/** The text behind "Copy for developer": address, key, reach, docs, a call. */
export function handoverText(
  { serviceName, serviceLabel, tables, caller }: Handover,
  transloco: TranslocoService,
  origin = shareOrigin()
): string {
  const t = (key: string) => transloco.translate(`giveAccess.developer.${key}`);
  const service = encodeURIComponent(serviceName);
  const base = `${origin}${BASE_URL}/${service}`;
  const header = `${API_KEY_HEADER}: ${caller?.apiKey || 'YOUR_API_KEY'}`;
  const readable = caller
    ? reachableTables(caller.rows, serviceName, tables)
    : tables;
  const reach = caller && describeAccess(caller.rows, serviceName, tables);
  const table = readable[0];
  return [
    caller ? `${caller.name}: ${serviceLabel}` : serviceLabel,
    '',
    `${t('baseUrl')}: ${base}`,
    `${t('header')}: ${header}`,
    ...(reach ? [transloco.translate(reach.key, reach.params)] : []),
    ...(caller && readable.length > 2 && readable.length <= MAX_TABLES
      ? [`${t('tables.read')}: ${readable.join(', ')}`]
      : []),
    // Answers any key; it lists what this one may use.
    `${t('docs')}: ${origin}${BASE_URL}/api_docs/${service}`,
    ...(table
      ? [
          '',
          `curl '${base}/_table/${encodeURIComponent(table)}?limit=5' \\`,
          `  -H '${header}'`,
        ]
      : []),
  ].join('\n');
}
