import type {
  Reader,
  Sight,
  TableReaders,
  Way,
} from 'src/app/adf-data-explorer/table-readers';
import type { RealValues } from 'src/app/shared/access/real-values';
import { newKeyGets } from 'src/app/shared/access/values-state';
import type { CompareSubject } from './df-compare.service';
import { Picture } from './compare.logic';

/** A text of the scope, with what goes into it: other texts too. */
export interface Words {
  key: string;
  params?: Record<string, unknown>;
}

export interface Group {
  sight: Sight | 'unscanned';
  names: Words[];
}

const ORDER: Sight[] = [
  'clear',
  'partly',
  'check',
  'undecided',
  'masked',
  'unknown',
  'none',
];
const MOST_FIELDS = 6;

const NAMED = {
  key: 'key',
  agent: 'agent',
  person: 'person',
  admin: 'adminName',
} as const;

/** An assistant shows each of them something else, so each has a name. */
const wayWords = (name: string, { by, name: key }: Way): Words => ({
  key: { key: 'agentKey', person: 'agentPerson', admin: 'agentAdmin' }[by],
  params: { name, key },
});

/** A key with the people who use it, or else the one who made it. */
function keyWords(
  id: number,
  name: string,
  values: RealValues | null,
  forAi: boolean
): Words {
  const caller = values?.callers.find(
    c => c.kind === 'key' && c.id === String(id)
  );
  const words: Words = { key: forAi ? 'keyAi' : NAMED.key, params: { name } };
  if (caller?.people.length) {
    return {
      key: 'usedBy',
      params: { name: words, people: caller.people.join(', ') },
    };
  }
  return caller?.createdBy
    ? { key: 'createdBy', params: { name: words, person: caller.createdBy } }
    : words;
}

/** Everybody who can read the table, by what they get. */
export function readerGroups(
  readers: TableReaders | null,
  scanned = true,
  values: RealValues | null = null
): Group[] {
  const groups = new Map<Sight, Words[]>();
  const add = (sight: Sight, words: Words, someRows = false) =>
    groups.set(sight, [
      ...(groups.get(sight) ?? []),
      someRows ? { key: 'someRows', params: { name: words } } : words,
    ]);
  // An assistant that comes in with a key and gets what the key gets is the
  // same caller, so it stands in that line and is not counted again.
  const own =
    (key: { name: string; sight: Sight; someRows?: boolean }) => (way: Way) =>
      way.by === 'key' &&
      way.name === key.name &&
      way.sight === key.sight &&
      !!way.someRows === !!key.someRows;
  const agentWays = (readers?.agents ?? []).flatMap(({ ways }) => ways);
  const lists: Array<[Reader[] | null | undefined, string]> = [
    [readers?.keys, 'unreadKeys'],
    [readers?.agents, 'unreadAgents'],
    [readers?.people, 'unreadPeople'],
    [readers?.admins, 'unreadAdmins'],
  ];
  for (const [list, unread] of lists) {
    if (!list) {
      add('unknown', { key: unread });
      continue;
    }
    for (const { kind, id, name, sight, ways, someRows } of list) {
      for (const way of ways) {
        if (readers?.keys?.some(key => own(key)(way))) continue;
        add(way.sight, wayWords(name, way), way.someRows);
      }
      if (!ways.length) {
        add(
          sight,
          kind === 'key'
            ? keyWords(
                id,
                name,
                values,
                agentWays.some(own({ name, sight, someRows }))
              )
            : { key: NAMED[kind], params: { name } },
          someRows
        );
      }
    }
  }
  return ORDER.filter(sight => groups.has(sight)).map(sight => ({
    // Nothing found is not the same as never looked.
    sight: sight === 'none' && !scanned ? 'unscanned' : sight,
    names: groups.get(sight) as Words[],
  }));
}

/** A key made later would get personal data of this table as it is stored. */
export const newKeysReal = ({
  service,
  table,
  personal,
  values,
}: Pick<
  CompareSubject,
  'service' | 'table' | 'personal' | 'values'
>): boolean =>
  !!values?.present &&
  personal.some(
    column => newKeyGets(values, { service, table, column }) === 'real'
  );

/** What nobody has dealt with yet. */
export function stillOpen(
  subject: Pick<
    CompareSubject,
    'service' | 'table' | 'scan' | 'personal' | 'unchecked' | 'values'
  >,
  picture: Picture
): Words[] {
  const { table, scan, unchecked } = subject;
  // The same group as on Data masking; a column no scan has read is in none.
  const listed = scan ?? [];
  const grouped = new Set(
    listed.filter(c => c.stands).map(({ column }) => column)
  );
  const review = new Set([
    ...listed
      .filter(c => (c.stands ?? c.verdict) === (c.stands ? 'decide' : 'review'))
      .map(({ column }) => column),
    ...(scan ? unchecked.filter(name => !grouped.has(name)) : []),
  ]);
  const open = picture.lines.some(
    ({ kind, outcome }) =>
      kind === 'none' && ['everything', 'masked'].includes(outcome)
  );
  const fields = (key: string, all: string[]): Words[] =>
    all.length
      ? [
          {
            key,
            params: {
              names:
                all.length > MOST_FIELDS
                  ? {
                      key: 'moreNames',
                      params: {
                        names: all.slice(0, MOST_FIELDS).join(', '),
                        count: all.length - MOST_FIELDS,
                      },
                    }
                  : all.join(', '),
            },
          },
        ]
      : [];
  return [
    ...(open ? [{ key: 'noKey', params: { table } }] : []),
    ...(scan ? [] : [{ key: 'notScanned', params: { table } }]),
    ...fields('review', [...review]),
    ...(newKeysReal(subject) ? [{ key: 'newKeysReal' }] : []),
  ];
}
