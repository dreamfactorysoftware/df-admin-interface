import type { ColumnFormat } from 'src/app/adf-data-masking/data-masking.types';
import { AccessRow, VERB, tableVerbs } from './access-rule';
import type { Caller } from './access.types';
import type { RecordTable } from './one-record';
import { wayOf } from './what-arrives';

/** How the server answers refused calls; a server setting. */
export type StatusCodes = 'classic' | 'standard';

/**
 * What the server answers, as measured: to no key or one it does not know; to
 * a call that the role does not allow; to a key that is stopped, and to a call
 * that is allowed but asks for related records that are not.
 */
export const ANSWERS = {
  wrongKey: 400,
  notAllowed: 401,
  stopped: 403,
} as const;

/** The same with the codes that most APIs use. */
const STANDARD = { wrongKey: 401, notAllowed: 403, stopped: 403 } as const;

export const answersOf = (codes: StatusCodes) =>
  codes === 'standard' ? STANDARD : ANSWERS;

/** Status and what it means, below `giveAccess.codes`. */
export function answerRows(
  limited: boolean,
  codes: StatusCodes
): Array<[number, string]> {
  return [
    ...((codes === 'standard'
      ? [
          [400, 'mistake'],
          [STANDARD.wrongKey, 'unknownKey'],
          [STANDARD.notAllowed, 'refused'],
        ]
      : [
          [ANSWERS.wrongKey, 'wrongKey'],
          [ANSWERS.notAllowed, 'notAllowed'],
          [ANSWERS.stopped, 'stopped'],
        ]) as Array<[number, string]>),
    ...(limited ? ([[429, 'limited']] as Array<[number, string]>) : []),
  ];
}

/** What a call was sent with. */
export type Sent = 'none' | 'wrong' | 'key' | 'off';

/** Why a call was refused, below `giveAccess.codes.says`. Null: the number does
 *  not say it. */
export function meaningOf(
  status: number,
  sent: Sent,
  codes: StatusCodes
): string | null {
  const { wrongKey, notAllowed, stopped } = answersOf(codes);
  if (status === 429) return 'limited';
  if (sent === 'none' || sent === 'wrong') {
    return status === wrongKey ? sent : null;
  }
  if (sent === 'off') return status === stopped ? 'off' : null;
  if (status === notAllowed) return 'role';
  return status === stopped ? 'stopped' : null;
}

type Translate = (key: string, params?: Record<string, unknown>) => string;

/** "Limit: 60 calls a minute", one line for each limit. */
export function limitLines(
  limits: Caller['limits'] | null,
  t: Translate
): string[] {
  return (limits ?? []).map(({ rate, period }) =>
    t(`giveAccess.developer.limit.${period}`, { rate })
  );
}

/** A masked column as a program gets it. */
export interface MaskedPlace {
  /** "members.ssn" */
  place: string;
  /** A value as it is in the answer; undefined where nobody knows one. */
  example?: unknown;
  /** Columns in which the same record has the same stand-in. */
  same?: string[];
  /** Nothing of it arrives. */
  nothing?: true;
}

/** Not in a scan yet: the names, and how masking renders a value. */
export const maskedNames = (tables: RecordTable[]): MaskedPlace[] =>
  tables.flatMap(({ name, columns }) =>
    columns.map(column => ({
      place: `${name}.${column.name}`,
      example: exampleOf(column.formats, column.format),
      ...(wayOf({ gets: 'masked', ...column }) === 'nothing' && {
        nothing: true as const,
      }),
    }))
  );

/** The exact value; undefined on a server that has only the text of it. */
export const exampleOf = (
  formats: ColumnFormat[] | undefined,
  format: string | null | undefined
): unknown => formats?.find(f => f.format === format)?.json;

/** Columns with an example each; those after them only have their names. */
const MOST_EXAMPLES = 30;

function maskedLine(
  { place, example, same }: MaskedPlace,
  t: Translate
): string {
  const says =
    example === undefined
      ? place
      : t('giveAccess.developer.example', {
          place,
          example: JSON.stringify(example),
        });
  return `  ${says}${
    same?.length
      ? `, ${t('giveAccess.developer.joins', { columns: same.join(', ') })}`
      : ''
  }`;
}

/** Which personal columns come covered, of which nothing arrives and which
 *  come as they are; all of them, as leaving one out would read as if it did
 *  not exist. */
export function valueLines(
  masked: MaskedPlace[],
  real: string[],
  t: Translate
): string[] {
  const covered = masked.filter(({ nothing }) => !nothing);
  const names = (columns: MaskedPlace[]) =>
    columns.map(({ place }) => place).join(', ');
  const nothing = names(masked.filter(one => one.nothing));
  return [
    ...(covered.length ? [`${t('giveAccess.developer.masked')}:`] : []),
    ...covered.slice(0, MOST_EXAMPLES).map(column => maskedLine(column, t)),
    ...(covered.length > MOST_EXAMPLES
      ? [`  ${names(covered.slice(MOST_EXAMPLES))}`]
      : []),
    ...(nothing ? [`${t('giveAccess.developer.nothing')}: ${nothing}`] : []),
    ...(real.length
      ? [`${t('giveAccess.developer.real')}: ${real.join(', ')}`]
      : []),
  ];
}

/** Longer lists of what is only read are in the file for a developer. */
const MOST_READ = 30;

/** The methods of a call, in the order a developer thinks of them. */
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
const LEVELS = ['read', 'change', 'delete', 'write'] as const;

/** The names, for whoever cannot look them up: what can be read, and apart from
 *  it what can be changed as well, with the methods that do it. */
export function tableLines(
  rows: AccessRow[],
  service: string,
  tables: string[],
  t: Translate
): string[] {
  const found = new Map<
    number,
    { level: (typeof LEVELS)[number]; names: string[] }
  >();
  for (const table of tables) {
    const verbs = tableVerbs(rows, service, table);
    if (!verbs) continue;
    const level = !(verbs & VERB.GET)
      ? 'write'
      : verbs & VERB.DELETE
        ? 'delete'
        : verbs & (VERB.POST | VERB.PUT | VERB.PATCH)
          ? 'change'
          : 'read';
    const same = found.get(verbs) ?? { level, names: [] };
    same.names.push(table);
    found.set(verbs, same);
  }
  return [...found]
    .filter(
      ([, { level, names }]) => level !== 'read' || names.length <= MOST_READ
    )
    .sort(
      ([a, one], [b, other]) =>
        LEVELS.indexOf(one.level) - LEVELS.indexOf(other.level) || a - b
    )
    .map(([verbs, { level, names }]) => {
      const methods = METHODS.filter(method => verbs & VERB[method]);
      return `${t(`giveAccess.developer.tables.${level}`)} (${methods.join(', ')}): ${names.join(', ')}`;
    });
}

/** The refusals a developer meets first, for a text to hand over. */
export function answerLines(
  limited: boolean,
  t: Translate,
  codes: StatusCodes
): string[] {
  return [
    `${t('giveAccess.developer.answers')}:`,
    ...answerRows(limited, codes).map(
      ([status, key]) => `  ${status} ${t(`giveAccess.codes.${key}`)}`
    ),
    ...(codes === 'classic' ? [`  ${t('giveAccess.codes.differ')}`] : []),
  ];
}
