import type {
  Rehearsal,
  RehearsedCaller,
  RehearsedColumn,
} from './rehearsal.types';

/** For specs: answers of a rehearsal as they come. */

export const aColumn = (
  column: string,
  over: Partial<RehearsedColumn> = {}
): RehearsedColumn => ({
  service: 'crm',
  table: 'visits',
  column,
  class: 'special_category',
  now: { values: 'real', format: null, jsonType: 'date', json: null },
  then: {
    values: 'masked',
    format: 'redact',
    jsonType: 'text',
    json: '••••••••',
  },
  read: { kinds: 1, calls: 5 },
  stops: [],
  starts: [],
  notKnown: null,
  findsExact: false,
  sameIn: [],
  ...over,
});

export const aCaller = (
  over: Partial<RehearsedCaller> = {}
): RehearsedCaller => ({
  kind: 'key',
  id: '4',
  name: 'Web',
  roleId: 7,
  verdict: 'changes',
  kinds: { total: 8, same: 6, changes: 2, notKnown: 0 },
  calls: 40,
  callsBy: { same: 30, changes: 10, notKnown: 0 },
  callsFrom: '2026-12-01T10:00:00Z',
  why: [],
  notKnown: [],
  columns: [aColumn('seen_on')],
  writes: [],
  limit: null,
  recorded: [],
  ...over,
});

export const aRehearsal = (
  callers: RehearsedCaller[] = [aCaller()],
  over: Partial<Rehearsal> = {}
): Rehearsal => ({
  callers,
  more: 0,
  unchanged: [],
  allowed: true,
  version: '7',
  callsSince: { calls: '2026-11-27T00:00:00Z', fields: '2026-12-25T00:00:00Z' },
  ...over,
});
