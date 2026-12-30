import { Observable, filter, map } from 'rxjs';
import { BASE_URL, URLS } from '../constants/urls';
import { systemWrites$ } from '../utilities/system-writes';

/** What pages say something about, whoever changes it. */
export type StateKind =
  | 'apis'
  | 'keys'
  | 'roles'
  | 'limits'
  | 'servers'
  | 'agents'
  | 'people'
  | 'values';

export const STATE_KINDS: readonly StateKind[] = [
  'apis',
  'keys',
  'roles',
  'limits',
  'servers',
  'agents',
  'people',
  'values',
];

/** An address and everything that is different after a write to it. */
const MOVES: Array<[string, readonly StateKind[]]> = [
  // With an API go its grants, limits and personal data. MCP servers are
  // services too.
  [
    URLS.SYSTEM_SERVICE,
    ['apis', 'servers', 'agents', 'keys', 'roles', 'limits', 'values'],
  ],
  [`${BASE_URL}/api_builder`, ['apis']],
  [URLS.APP, ['keys', 'agents', 'values']],
  // The key is another one, and it is switched on.
  [`${URLS.SYSTEM}/key_replace`, ['keys', 'agents']],
  [URLS.ROLES, ['roles', 'keys', 'limits', 'agents', 'values']],
  [URLS.LIMITS, ['limits']],
  [URLS.SYSTEM_USER, ['people', 'values']],
  [URLS.SYSTEM_ADMIN, ['people', 'values']],
  [`${BASE_URL}/agents/agents`, ['agents', 'values']],
  [`${URLS.SYSTEM}/data_masking`, ['values']],
  [`${URLS.SYSTEM}/security_baseline`, ['values']],
  [`${URLS.SYSTEM}/contact`, ['people', 'keys']],
  // Who decides, what they were asked, and an answer that takes effect.
  [`${URLS.SYSTEM}/data_decision`, ['people', 'values']],
  // Checking a draft changes nothing.
  [`${URLS.SYSTEM}/rule_draft/check`, []],
  [`${URLS.SYSTEM}/rule_draft`, STATE_KINDS],
  // Taking a change back can touch any of them.
  [`${URLS.SYSTEM}/change_log`, STATE_KINDS],
  [`${URLS.SYSTEM}/import`, STATE_KINDS],
  [`${URLS.SYSTEM}/package`, STATE_KINDS],
  [URLS.CONFIG_PACKAGE, STATE_KINDS],
];

const isAt = (url: string, start: string) =>
  url.startsWith(start) && /^([/?]|$)/.test(url.slice(start.length));

/** What a write to this address changed. */
export const movedBy = (url: string): readonly StateKind[] =>
  MOVES.find(([start]) => isAt(url, start))?.[1] ?? [];

/** Emits after every change of one of these, made anywhere in this browser
 *  window: on the page, or in a dialog on top of it. */
export const changesOf = (
  ...kinds: StateKind[]
): Observable<readonly StateKind[]> =>
  systemWrites$.pipe(
    map(movedBy),
    filter(moved => moved.some(kind => kinds.includes(kind)))
  );
