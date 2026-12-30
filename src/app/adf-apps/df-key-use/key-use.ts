import { Call } from 'src/app/shared/calls/calls.types';
import type { Way } from 'src/app/shared/access/what-arrives';
import { personalIn } from 'src/app/shared/calls/call-words';
import { listed } from 'src/app/shared/news/news.logic';
import { AccessRow, canCall } from 'src/app/shared/access/access-rule';
import { AddressReply } from '../df-key-addresses/key-addresses.service';

/** Which personal data the answers of some calls held. */
export interface PersonalUse {
  /** Columns that went out as they are stored. */
  real: string[];
  /** Columns that only went out covered. */
  masked: string[];
  /** Columns of which nothing went out. */
  nothing: string[];
  /** Answered calls that nobody can tell it of, out of `of`. */
  unknown: number;
  of: number;
}

/** Null where the server does not write that down at all. */
export function personalUse(calls: Call[]): PersonalUse | null {
  const answered = calls.filter(({ outcome }) => outcome === 'ok');
  if (
    answered.length &&
    answered.every(({ realFields }) => realFields === undefined)
  ) {
    return null;
  }
  const known = answered.flatMap(call => personalIn(call) ?? []);
  const names = (way: Way) => [...new Set(known.flatMap(one => one[way]))];
  const [real, covered] = [names('stored'), names('covered')];
  const seen = new Set([...real, ...covered]);
  return {
    real,
    masked: covered.filter(name => !real.includes(name)),
    nothing: names('nothing').filter(name => !seen.has(name)),
    unknown: answered.length - known.length,
    of: answered.length,
  };
}

export interface AddressUse {
  /** So many called; '20+' when there are more than were read. */
  count: string;
  names: string;
  /** Calls whose address is not known. */
  without: number;
}

export function addressUse(reply: AddressReply | null): AddressUse | null {
  if (!reply) return null;
  // One that only sent tests from these pages is no caller.
  const names = (reply.resource ?? []).flatMap(({ address, calls }) =>
    address && calls ? [address] : []
  );
  return {
    count: `${names.length}${reply.meta?.truncated ? '+' : ''}`,
    names: reply.meta?.truncated ? '' : listed(names),
    without: reply.meta?.withoutAddress?.calls ?? 0,
  };
}

/** One table that was read, and the personal data in the answers. */
export interface TableRead extends PersonalUse {
  service: string;
  table: string;
  rows: number;
}

/** Every table that was read, the ones with personal data first. */
export function tablesRead(calls: Call[]): TableRead[] {
  const byTable = new Map<string, Call[]>();
  for (const call of calls) {
    if (call.outcome !== 'ok' || call.verb !== 'GET' || !call.table) continue;
    const name = `${call.service}/${call.table}`;
    byTable.set(name, [...(byTable.get(name) ?? []), call]);
  }
  return [...byTable.values()]
    .flatMap(own => {
      const personal = personalUse(own);
      return personal
        ? [
            {
              ...personal,
              service: own[0].service,
              table: own[0].table ?? '',
              rows: own.reduce((n, { rows }) => n + (rows ?? 0), 0),
            },
          ]
        : [];
    })
    .sort(
      (a, b) =>
        b.real.length - a.real.length || b.masked.length - a.masked.length
    );
}

/** Personal columns that the key may read and that were in no answer. */
export function couldRead(
  access: AccessRow[],
  personal: ReadonlyMap<string, ReadonlyMap<string, string[]>>,
  read: TableRead[]
): Array<{ table: string; columns: string[] }> {
  return [...personal].flatMap(([service, tables]) =>
    [...tables].flatMap(([table, columns]) => {
      if (!canCall(access, service, 'GET', `_table/${table}`)) return [];
      const seen = read.find(r => r.service === service && r.table === table);
      const rest = columns.filter(
        column =>
          !seen?.real.includes(column) &&
          !seen?.masked.includes(column) &&
          !seen?.nothing.includes(column)
      );
      return rest.length ? [{ table, columns: rest }] : [];
    })
  );
}
