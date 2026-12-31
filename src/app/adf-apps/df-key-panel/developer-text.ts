import { verbsFor } from 'src/app/shared/access/access-rule';
import { unseenText } from 'src/app/shared/access/access-words';
import { Caller } from 'src/app/shared/access/access.types';
import {
  StatusCodes,
  answerLines,
  limitLines,
  tableLines,
  valueLines,
} from 'src/app/shared/access/answers';
import {
  maskedOf,
  placesOf,
} from 'src/app/shared/access/df-personal-columns.service';
import { RoleAccess } from 'src/app/shared/components/df-scope-map/df-access-words.component';
import { API_KEY_HEADER } from 'src/app/shared/constants/http-headers';
import { isLocalAddress } from 'src/app/shared/utilities/local-address';

type Translate = (key: string, params?: Record<string, unknown>) => string;

export interface KeyHandover {
  name: string;
  apiKey: string;
  /** Up to and with /api/v2. */
  baseUrl: string;
  access: RoleAccess | null;
  /** False: every call with it is refused for now. */
  active?: boolean;
  /** Rate limits on its role; null while they are not known. */
  limits?: Caller['limits'] | null;
  /** False when they could not be read, which the text then says. */
  limitsKnown?: boolean;
  /** Which status codes the server answers with; null where that is not
   *  known. */
  codes: StatusCodes | null;
  /** A call that works. */
  command: string;
}

/** Where to call, with what, and how often. */
function firstLines(key: Omit<KeyHandover, 'command'>, t: Translate) {
  return [
    key.name,
    '',
    `${t('giveAccess.developer.baseUrl')}: ${key.baseUrl}`,
    ...(isLocalAddress(new URL(key.baseUrl).hostname)
      ? [
          t('giveAccess.developer.local', {
            origin: new URL(key.baseUrl).origin,
          }),
        ]
      : []),
    `${t('giveAccess.developer.header')}: ${API_KEY_HEADER}: ${key.apiKey}`,
    ...(key.active === false ? [t('giveAccess.developer.stopped')] : []),
    ...limitLines(key.limits ?? null, t),
    ...(key.limitsKnown === false ? [t('scopeMap.limitsFailed')] : []),
  ];
}

/** After a key was replaced, for an app that is already built. */
export const replacedText = (
  {
    name,
    apiKey,
    active,
    oldUntil,
  }: {
    name: string;
    apiKey: string;
    active: boolean;
    /** When the old key ends, in words; null where it has ended, undefined
     *  while that is not known. */
    oldUntil?: string | null;
  },
  t: Translate
): string =>
  [
    name,
    '',
    t('apps.handover.onlyKey'),
    ...(oldUntil === undefined
      ? []
      : [
          oldUntil
            ? t('apps.handover.oldUntil', { until: oldUntil })
            : t('apps.handover.oldEnded'),
        ]),
    `${t('giveAccess.developer.header')}: ${API_KEY_HEADER}: ${apiKey}`,
    ...(active ? [] : [t('giveAccess.developer.stopped')]),
  ].join('\n');

/** The whole hand-over as text: where to call, with what, what for. */
export function developerText(key: KeyHandover, t: Translate): string {
  const lines = [
    ...firstLines(key, t),
    ...(key.codes ? answerLines(!!key.limits?.length, t, key.codes) : []),
  ];
  for (const { name, label, words, tables } of key.access?.apis ?? []) {
    const says = t(words.key, words.params);
    if (name === null) {
      const rest = [...(key.access?.given ?? [])].filter(
        ([api]) => !key.access?.apis.some(({ name }) => name === api)
      );
      const masked = rest.flatMap(([api, columns]) =>
        maskedOf(columns.masked).map(column => ({
          ...column,
          place: `${api}/${column.place}`,
        }))
      );
      const real = rest.flatMap(([api, columns]) =>
        placesOf(columns.real).map(place => `${api}/${place}`)
      );
      lines.push(
        '',
        `${t('scopeMap.everyApi')}: ${says}`,
        ...valueLines(masked, real, t)
      );
      continue;
    }
    const path = encodeURIComponent(name);
    // Said at each API: two of them can have a table with the same name.
    const given = key.access?.given?.get(name);
    // An MCP server has an address of its own, for a client and not for calls.
    if (words.key === 'access.words.tools') {
      lines.push(
        '',
        `${label}: ${says}`,
        `${t('giveAccess.developer.mcp')}: ${
          new URL(key.baseUrl).origin
        }/mcp/${path}`
      );
      continue;
    }
    lines.push(
      '',
      `${label}: ${says}`,
      ...tableLines(key.access?.rows ?? [], name, tables, t),
      ...valueLines(maskedOf(given?.masked), placesOf(given?.real), t),
      `${key.baseUrl}/${path}`,
      // For a key that has only a part of the API, it lists no calls.
      ...(verbsFor(key.access?.rows ?? [], name, '') > 0
        ? [`${t('giveAccess.developer.docs')}: ${key.baseUrl}/api_docs/${path}`]
        : [])
    );
  }
  const more = unseenText(
    // Without a verb, or for scripts alone, no call with the key gets there.
    (key.access?.rows ?? []).filter(
      ({ verbMask, requestorMask }) => verbMask && requestorMask & 1
    ),
    'notNamed'
  );
  if (more) lines.push('', t(more.key, more.params));
  if (key.command) lines.push('', key.command);
  return lines.join('\n');
}
