import type { Used } from '../calls/calls.types';
import { parseDfDate } from '../utilities/access-usage';
import type { Calls } from './rules.types';

/** Calls of some callers; without an API or a table, of all of them. */
export type CallsOf = (
  callers: readonly string[],
  api?: string | null,
  table?: string | null
) => Calls;

/** `GET system/request_log?view=week`, after the interface renamed its keys. */
export interface WeekAnswer {
  resource: Array<{
    caller: string;
    service: string | null;
    table: string | null;
    read: number;
    create: number;
    change: number;
    delete: number;
    refused: number;
    limited: number;
    failed: number;
    lastAt: string | null;
  }>;
}

interface Row extends Calls {
  caller: string;
  api: string | null;
  table: string | null;
}

const NONE: Calls = {
  read: 0,
  written: 0,
  refused: 0,
  failed: 0,
  lastAt: null,
};
const later = (a: Date | null, b: Date | null) => (!a || (b && b > a) ? b : a);

function sums(rows: Row[]): CallsOf {
  const byCaller = new Map<string, Row[]>();
  for (const row of rows) {
    const known = byCaller.get(row.caller);
    if (known) known.push(row);
    else byCaller.set(row.caller, [row]);
  }
  return (callers, api = null, table = null) =>
    callers
      .flatMap(id => byCaller.get(id) ?? [])
      .filter(
        row =>
          (api === null || row.api === api) &&
          (table === null || row.table === table)
      )
      .reduce(
        (all, row) => ({
          read: all.read + row.read,
          written: all.written + row.written,
          refused: all.refused + row.refused,
          failed: all.failed + row.failed,
          lastAt: later(all.lastAt, row.lastAt),
        }),
        NONE
      );
}

export const callsFromWeek = ({ resource }: WeekAnswer): CallsOf =>
  sums(
    resource.map(row => ({
      caller: row.caller,
      api: row.service,
      table: row.table,
      read: row.read,
      written: row.create + row.change + row.delete,
      refused: row.refused,
      failed: row.failed + row.limited,
      lastAt: parseDfDate(row.lastAt),
    }))
  );

/** From the log as older servers count it. */
export const callsFrom = (rows: readonly Used[]): CallsOf =>
  sums(
    rows
      .filter(row => !row.keyDeleted)
      .map(row => {
        const reads = !row.verb || row.verb === 'GET';
        return {
          caller: row.appId
            ? `key:${row.appId}`
            : `person:${row.userId}:${row.roleId}`,
          api: row.service,
          table: row.table,
          read: reads ? row.ok : 0,
          written: reads ? 0 : row.ok,
          refused: row.refused,
          failed: row.failed + row.limited,
          lastAt: row.lastAt,
        };
      })
  );

/** All that were made, however they ended. */
export const madeOf = ({ read, written, refused, failed }: Calls): number =>
  read + written + refused + failed;
