import type { JsonType } from './rehearsal.types';

const KINDS: Array<[JsonType, RegExp]> = [
  ['boolean', /^bool|^bit$/i],
  ['datetime', /datetime|timestamp/i],
  ['date', /date/i],
  ['year', /^year/i],
  ['number', /int|dec|num|float|double|real|money|serial/i],
];

/** What a stored value of a database type is in JSON. */
export const jsonTypeOf = (type: string | null | undefined): JsonType | null =>
  type ? (KINDS.find(([, is]) => is.test(type))?.[0] ?? 'text') : null;
