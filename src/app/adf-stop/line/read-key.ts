import { inject } from '@angular/core';
import { TranslocoService } from '@ngneat/transloco';
import {
  Observable,
  catchError,
  map,
  of,
  startWith,
  switchMap,
  take,
} from 'rxjs';
import type { Caller } from 'src/app/shared/access/access.types';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import {
  callerDoor,
  callsDoor,
  columnsDoor,
  rulesDoor,
  stopDoor,
} from 'src/app/shared/shell/doors';
import type { Reader, Reading } from 'src/app/shared/shell/line-readers';
import type { PaletteEntry } from 'src/app/shared/shell/palette/palette-index';
import { parseCurl } from 'src/app/shared/utilities/curl-parser';
import { findKey } from '../find-key';

type Say = (key: string, params?: Record<string, unknown>) => string;

const NUMBER = /\b[0-9a-f]{8}-[0-9a-f-]{12,}\b/i;
const ADDRESS = /\b\d{1,3}(?:\.\d{1,3}){3}\b/;
const STATUS = /\b[45]\d\d\b/;
const KEY = /^[0-9a-f]{32,}$/i;
/** A key with its name before it, as in a header or an address. */
const NAMED_KEY = /\bapi[-_]?key["']?\s*[:=]\s*["']?([0-9a-f]{32,})\b/i;
const CURL = /^\s*(?:\$\s*)?curl\s/i;
/** The API and the table in an address of this server. */
const PLACE = /\/api\/v2\/([^/?#]+)(?:\/_(?:table|schema)\/([^/?#]+))?/i;

const plain = (part: string | undefined): string | null => {
  try {
    return part ? decodeURIComponent(part) : null;
  } catch {
    return part ?? null;
  }
};

/** What a pasted call says: whose key, which API, which table. */
interface Pasted {
  key: string | null;
  method: string;
  api: string | null;
  table: string | null;
}

/** Null where it is no call to an API of a server like this one. */
export function pastedCall(text: string): Pasted | null {
  if (!CURL.test(text)) return null;
  try {
    const call = parseCurl(text.trim().replace(/^\$\s*/, ''));
    const place = PLACE.exec(call.baseUrl);
    if (!place) return null;
    const sent = [...call.headers, ...call.parameters]
      .find(({ name }) => /api[-_]?key$/i.test(name))
      ?.value.trim();
    return {
      key: sent && KEY.test(sent) ? sent : null,
      method: call.method,
      api: plain(place[1]),
      table: plain(place[2]),
    };
  } catch {
    return null;
  }
}

/** The key in what was pasted: alone, in a header, or in a call. */
const keyIn = (text: string): string | null =>
  KEY.test(text)
    ? text
    : (pastedCall(text)?.key ?? NAMED_KEY.exec(text)?.[1] ?? null);

const outcomeOf = (status: string): string =>
  status === '429'
    ? 'limited'
    : status === '401' || status === '403'
      ? 'refused'
      : 'failed';

const callsEntry = (
  id: string,
  label: string,
  query: Record<string, string>
): PaletteEntry => ({
  id: `line-${id}`,
  kind: 'answer',
  label,
  ...callsDoor(query),
});

/** What stands in the line, when it is one of these; null leaves it to the
 *  search. The key itself is in none of the entries. */
export function readKeyText(
  text: string,
  keys: Caller[] | null,
  say: Say
): Reading | null {
  const asked = text.trim();
  const call = pastedCall(asked);
  const value = keyIn(asked);
  if (value || call) return readCall(value, call, keys, say);
  const number = asked.match(NUMBER)?.[0];
  if (number) {
    return one(say, 'stop.line.number.as', number, [
      callsEntry('number', say('stop.line.number.open'), { number }),
    ]);
  }
  const address = asked.match(ADDRESS)?.[0];
  if (address) {
    return one(say, 'stop.line.address.as', address, [
      callsEntry('address', say('stop.line.address.open', { address }), {
        address,
      }),
    ]);
  }
  // A number among other words can be anything.
  const status = asked.match(STATUS)?.[0];
  if (!status || asked.split(/\s+/).length > 2) return null;
  const outcome = outcomeOf(status);
  return one(say, 'stop.line.status.as', status, [
    callsEntry('status', say(`stop.line.status.${outcome}`), { outcome }),
  ]);
}

/** A key, alone or in the call it was sent with. The call says what it was
 *  about, so that comes first. */
function readCall(
  value: string | null,
  call: Pasted | null,
  keys: Caller[] | null,
  say: Say
): Reading | null {
  // What is known without the list of keys is said without it.
  if (value && !keys) return null;
  const key = value ? findKey(value, keys ?? []).keys[0] : undefined;
  const { api = null, table = null } = call ?? {};
  const words = [
    ...(value
      ? [
          {
            text: `${value.slice(0, 8)}…`,
            as: key?.name ?? say('stop.line.call.unknownKey'),
          },
        ]
      : []),
    ...(api ? [{ text: api, as: say('stop.line.call.api') }] : []),
    ...(table ? [{ text: table, as: say('stop.line.call.table') }] : []),
  ];
  const place = table ?? api;
  // The server's own parts are in no rule.
  const ruled = !!api && api !== 'system' && api !== 'user';
  return {
    as: call ? 'stop.line.call.as' : 'stop.line.key.as',
    words,
    unknown: [],
    entries: [
      ...(call && !value
        ? [
            {
              id: 'line-call-who',
              kind: 'answer' as const,
              label: say('stop.line.call.noKey', { place }),
              ...(ruled ? rulesDoor({ api, table }) : rulesDoor()),
            },
          ]
        : []),
      ...(value && !key
        ? [
            {
              id: 'line-key',
              kind: 'answer' as const,
              label: say('stop.line.key.none'),
              ...stopDoor(),
            },
          ]
        : []),
      ...(key && ruled && key.roleId !== null
        ? [
            {
              id: 'line-call-gets',
              kind: 'answer' as const,
              label: say('stop.line.call.gets', { name: key.name, place }),
              ...(table
                ? columnsDoor({ caller: `key:${key.keyId}`, api, table })
                : rulesDoor({ caller: `key:${key.keyId}`, api })),
            },
          ]
        : []),
      ...(key ? keyEntries(key, call ? api : null, say) : []),
    ],
  };
}

/** What people do with a key they were sent. */
function keyEntries(key: Caller, api: string | null, say: Say): PaletteEntry[] {
  const { name } = key;
  const record = callerDoor(`key:${key.keyId}`);
  return [
    {
      id: 'line-key',
      kind: 'answer',
      label: say('stop.line.key.open', { name }),
      ...record,
    },
    {
      id: 'line-key-stop',
      kind: 'action',
      label: say(key.active ? 'stop.line.key.stop' : 'stop.line.key.stopped', {
        name,
      }),
      ...stopDoor(key.keyId),
    },
    {
      id: 'line-key-replace',
      kind: 'action',
      label: say('stop.line.key.replace', { name }),
      path: record?.path,
      query: { replace: 1 },
    },
    callsEntry(
      'key-calls',
      say(api ? 'stop.line.call.calls' : 'stop.line.key.calls', { name, api }),
      { key: `${key.keyId}`, ...(api && { api }) }
    ),
  ];
}

/** Said while the keys are read: what it is can be seen from its shape. */
const checking = (text: string, say: Say): Reading => ({
  as: pastedCall(text) ? 'stop.line.call.as' : 'stop.line.key.as',
  words: [
    {
      text: `${keyIn(text)?.slice(0, 8)}…`,
      as: say('stop.line.key.checking'),
    },
  ],
  unknown: [],
  entries: [],
  pending: true,
});

const one = (
  say: Say,
  as: string,
  text: string,
  entries: PaletteEntry[]
): Reading => ({
  as,
  words: [{ text, as: say(as) }],
  unknown: [],
  entries,
});

/** A pasted key, a request number, an address, a status code. */
export const readKey: Reader = {
  read(text): Observable<Reading | null> {
    const transloco = inject(TranslocoService);
    const say: Say = (key, params) => transloco.translate(key, params);
    const asked = text.trim();
    const callers = inject(DfCallersService);
    // The line is on every page, these texts are not.
    return transloco.load(`stop/${transloco.getActiveLang()}`).pipe(
      switchMap(() =>
        keyIn(asked)
          ? callers.all().pipe(
              take(1),
              catchError(() => of(null)),
              map(keys => readKeyText(asked, keys, say)),
              startWith(checking(asked, say))
            )
          : of(readKeyText(asked, null, say))
      )
    );
  },
};
