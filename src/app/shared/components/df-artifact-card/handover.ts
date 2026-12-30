import { isLocalAddress, shareOrigin } from '../../utilities/local-address';
import { TranslocoService } from '@ngneat/transloco';
import { reachableTables, verbsFor } from '../../access/access-rule';
import { describeAccess } from '../../access/access-words';
import { Caller } from '../../access/access.types';
import {
  MaskedPlace,
  StatusCodes,
  answerLines,
  limitLines,
  tableLines,
  valueLines,
} from '../../access/answers';
import { curlFor } from '../../access/give-access.logic';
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
  /** What this caller gets masked, and how it comes. */
  masked?: MaskedPlace[];
  /** The personal columns it gets as they are. */
  real?: string[];
  /** Which status codes the server answers with. */
  codes: StatusCodes;
}

/** A first call that this key may make; null for an API without tables. */
export function sampleUrl(
  { serviceName, tables, caller }: Handover,
  origin = shareOrigin()
): string | null {
  const [table] = caller
    ? reachableTables(caller.rows, serviceName, tables)
    : tables;
  return table
    ? `${origin}${BASE_URL}/${encodeURIComponent(serviceName)}` +
        `/_table/${encodeURIComponent(table)}?limit=5`
    : null;
}

/** The text behind "Copy for developer": address, key, reach, docs, a call. */
export function handoverText(
  handover: Handover,
  transloco: TranslocoService,
  origin = shareOrigin()
): string {
  const { serviceName, serviceLabel, tables, caller } = handover;
  const translate = (key: string, params?: Record<string, unknown>) =>
    transloco.translate<string>(key, params);
  const t = (key: string, params?: Record<string, unknown>) =>
    translate(`giveAccess.developer.${key}`, params);
  const service = encodeURIComponent(serviceName);
  const base = `${origin}${BASE_URL}/${service}`;
  const key = caller?.apiKey || 'YOUR_API_KEY';
  const reach = caller && describeAccess(caller.rows, serviceName, tables);
  const call = sampleUrl(handover, origin);
  // For a key that has only a part of the API, the document lists no calls.
  const whole = !caller || verbsFor(caller.rows, serviceName, '') > 0;
  return [
    caller ? `${caller.name}: ${serviceLabel}` : serviceLabel,
    '',
    `${t('baseUrl')}: ${base}`,
    ...(isLocalAddress(new URL(origin).hostname)
      ? [t('local', { origin })]
      : []),
    `${t('header')}: ${API_KEY_HEADER}: ${key}`,
    ...(caller ? [] : [t('noKey')]),
    ...(reach ? [transloco.translate(reach.key, reach.params)] : []),
    ...(caller ? tableLines(caller.rows, serviceName, tables, translate) : []),
    ...valueLines(handover.masked ?? [], handover.real ?? [], translate),
    ...limitLines(caller?.limits ?? null, translate),
    ...(whole
      ? [`${t('docs')}: ${origin}${BASE_URL}/api_docs/${service}`]
      : []),
    ...answerLines(!!caller?.limits?.length, translate, handover.codes),
    ...(call ? ['', curlFor(call, API_KEY_HEADER, key)] : []),
  ].join('\n');
}
