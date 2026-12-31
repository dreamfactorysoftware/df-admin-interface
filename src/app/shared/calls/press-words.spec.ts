import type { LoggedChange, Press } from './calls.types';
import {
  madeBy,
  madeByRecords,
  originWords,
  pressWords,
  removesWords,
  undoneWords,
  whyNot,
  withoutUndos,
} from './press-words';

const at = new Date();
const entry = (id: number, more: Partial<LoggedChange>): LoggedChange => ({
  id,
  at,
  batch: null,
  actorId: 1,
  actor: 'Dora',
  via: null,
  type: 'role',
  recordId: id,
  name: 'Web',
  action: 'changed',
  changes: [],
  ...more,
});
const press = (entries: LoggedChange[], more: Partial<Press> = {}): Press => ({
  id: entries[0].id,
  at,
  actorId: 1,
  actor: 'Dora',
  via: null,
  entries,
  ...more,
});
const read = {
  field: 'access',
  old: null,
  new: { service: 'claims', component: '_table/members', verbMask: 1 },
};

describe('the words of one press', () => {
  it('names what the press was about and adds what came with it', () => {
    const { title, name, details, link } = pressWords(
      press([
        entry(4, { type: 'limit', name: '60 a minute', action: 'created' }),
        entry(3, { type: 'key', name: 'Partner', action: 'created' }),
        entry(2, { name: 'Partner', action: 'created', changes: [read] }),
      ])
    );
    expect(`${title} ${name}`).toBe('Created key Partner');
    expect(link).toBe('/api-connections/api-keys/3');
    expect(details).toEqual([
      'Created role Partner: Can only read members in claims',
      'Created rate limit 60 a minute',
    ]);
  });

  it('is about what was made, also when it was set further, and says why', () => {
    const key = { type: 'key', name: 'Loans', recordId: 9 } as const;
    const { title, details } = pressWords(
      press([
        entry(5, {
          ...key,
          changes: [{ field: 'description', old: null, new: 'For an agent' }],
        }),
        entry(4, { type: 'mcp', name: 'Loans', action: 'created' }),
        entry(3, { ...key, action: 'created', note: 'Prepared by Claude' }),
        entry(2, {
          name: 'Loans',
          action: 'created',
          note: 'Prepared by Claude',
        }),
      ])
    );
    expect(title).toBe('Created key');
    expect(details.filter(line => /Prepared/.test(line))).toEqual([
      'Prepared by Claude',
    ]);
    expect(details[0]).toBe('Prepared by Claude');
  });

  it('counts several of a kind', () => {
    const { title, name, link } = pressWords(
      press([
        entry(2, { type: 'key', name: 'A', action: 'deleted' }),
        entry(1, { type: 'key', name: 'B', action: 'deleted' }),
      ])
    );
    expect(`${title} ${name}`).toBe('Deleted 2 keys: A and B');
    expect(link).toBeNull();
  });

  it('has the column before the settings it is kept in', () => {
    const { title, name } = pressWords(
      press([
        entry(2, { type: 'masking', name: 'Data masking' }),
        entry(1, { type: 'masking', name: 'claims.members.ssn' }),
      ])
    );
    expect(`${title} ${name}`).toBe('Changed masking of claims.members.ssn');
  });

  it('says who took it back, and hides the entry that did', () => {
    const undone = { id: 9, at, actorId: 1, actor: 'Dora' };
    const first = press([entry(5, {}), entry(4, {})], { undone });
    const undo = press([entry(9, {})], { undoes: 4 });
    expect(undoneWords(first, 1)).toMatch(/^Undone today .* by you$/);
    expect(undoneWords(first, 2)).toMatch(/ by Dora$/);
    const noted = { ...first, undone: { ...undone, note: 'only a try' } };
    expect(undoneWords(noted, 2)).toMatch(/ by Dora: “only a try”$/);
    expect(withoutUndos([undo, first])).toEqual([first]);
    // Not with the change in the list, or only a part of it.
    expect(withoutUndos([undo])).toEqual([undo]);
    expect(withoutUndos([undo, { ...first, undone: null }])).toHaveLength(2);
  });

  it('says why something cannot be undone, and what an undo deletes', () => {
    const no = (reason: 'changed_since' | 'not_kept') => ({
      undo: { possible: false, reason },
    });
    expect(whyNot(press([entry(1, {})], no('changed_since')))).toContain(
      'changed again since'
    );
    expect(
      whyNot(press([entry(1, { action: 'deleted' })], no('not_kept')))
    ).toContain('deleted records are not kept');
    expect(whyNot(press([entry(1, {})]))).toBe('');
    const removes = [{ type: 'key', recordId: 3, name: 'Partner' }];
    expect(
      removesWords(press([entry(1, {})], { undo: { possible: true, removes } }))
    ).toBe('This deletes the key Partner.');
  });

  it('says where it was done, and nothing where that is not known', () => {
    expect(originWords('command_line')).toBe('Command line');
    expect(originWords('ai_client')).toBe('AI client');
    expect(originWords(null)).toBe('');
  });
});

describe('madeBy', () => {
  it('counts the lines of the list and names who made them, oneself first', () => {
    const rows = [
      press([entry(3, {})]),
      press([entry(2, { actor: 'Tom', actorId: 2 })], {
        actor: 'Tom',
        actorId: 2,
      }),
    ];
    expect(madeBy({ rows, before: null }, 2)).toEqual({
      n: 2,
      more: false,
      who: ['You', 'Dora'],
    });
    expect(madeBy({ rows, before: 1 } as never).more).toBe(true);
  });

  it('names everybody once: oneself, others, scans, programs', () => {
    const by = (more: Partial<Press>) => press([entry(1, more)], more);
    const rows = [
      by({ origin: 'ai_client', client: 'gold-check' }),
      by({ via: 'scan' }),
      by({ actor: 'Tom', actorId: 2 }),
      by({ actor: 'Tom', actorId: 2, via: 'Deploy' }),
      by({ via: 'console' }),
      by({}),
    ];
    const { n, who } = madeBy({ rows, before: null }, 1);
    expect(n).toBe(6);
    expect(who).toEqual(['You', 'Tom', 'a scan', 'gold-check']);
  });

  it('does the same with other records, without a list of changes', () => {
    const by = (ref: string, name: string) => ({ by: { ref, name }, count: 2 });
    const rows = [
      by('api:4', 'Key 4'),
      { by: null, count: 1 },
      by('tom@example.com', 'Tom'),
      by('dora@example.com', 'Dora'),
      by('tom@example.com', 'Tom'),
    ];
    expect(madeByRecords(rows, 'dora@example.com')).toEqual({
      n: 9,
      more: false,
      who: ['You', 'Tom', 'Key 4'],
    });
  });

  it('names what did it where no person is known', () => {
    const by = (more: Partial<Press>) =>
      press([entry(1, { actor: null, actorId: null, ...more })], {
        actor: null,
        actorId: null,
        ...more,
      });
    const who = (more: Partial<Press>) =>
      madeBy({ rows: [by(more)], before: null }, 1).who;
    expect(who({ via: 'console' })).toEqual(['the command line']);
    expect(who({ via: 'Deploy' })).toEqual(['the key Deploy']);
    expect(who({ via: 'link' })).toEqual(['somebody with the link']);
    expect(who({ origin: 'ai_client' })).toEqual(['an AI client']);
    expect(who({ origin: 'others_covered' })).toEqual(['the server']);
    expect(who({})).toEqual([]);
  });
});
