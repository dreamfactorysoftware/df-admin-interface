import { Answer } from '../access/one-record';
import {
  Seen,
  firstKeys,
  forMeeting,
  fullest,
  maskedByValue,
  pictureOf,
  queryOf,
  whichRecord,
} from './compare.logic';

const ROW = {
  id: 3,
  full_name: 'Paula Raman',
  ssn: '921-16-3429',
  plan: 'Gold',
};
const MASKED = { ...ROW, full_name: 'NAME_bf4e6260', ssn: '•••••••3429' };

const answer = (row: Answer['row'], masked: string[] = []): Answer => ({
  status: 200,
  row,
  masked,
});
const refused: Answer = { status: 401, row: null, masked: [] };
const you: Seen = { id: 'you', kind: 'you', name: '', answer: answer(ROW) };
const key = (name: string, a: Answer | null): Seen => ({
  id: name,
  kind: 'key',
  name,
  answer: a,
});
const line = (picture: ReturnType<typeof pictureOf>, id: string) =>
  picture.lines.find(l => l.id === id)!;

describe('one record for several callers', () => {
  it('begins with what is stored where nobody gets all of it', () => {
    const none = { ...MASKED, ssn: null };
    const seen = [
      { ...you, answer: answer(MASKED, ['full_name', 'ssn']) },
      key('partner', answer(MASKED, ['full_name', 'ssn'])),
      key('billing', refused),
    ];
    const [first] = pictureOf(seen, ['full_name', 'ssn'], true).lines;
    expect([first.id, first.outcome]).toEqual(['stored', 'stored']);
    expect(first.cells.map(c => c.kind)).toEqual([
      'real',
      'stored',
      'stored',
      'real',
    ]);
    // Nothing in it can be uncovered.
    expect(first.cells.some(c => c.personal)).toBe(false);
    const empty = pictureOf(
      [{ ...you, answer: answer(none, ['ssn']) }],
      ['ssn'],
      true
    );
    expect(empty.lines[0].cells[2].kind).toBe('unknown');
    const open = pictureOf([you, ...seen.slice(1)], ['ssn'], true);
    expect(open.lines[0].id).toBe('you');
  });

  it('says what each of them gets', () => {
    const picture = pictureOf(
      [
        you,
        key('billing', refused),
        key('partner', answer(MASKED, ['full_name', 'ssn'])),
        key('care', answer(ROW)),
      ],
      ['full_name', 'ssn'],
      true
    );
    // From everything to nothing.
    expect(picture.lines.map(l => [l.id, l.outcome])).toEqual([
      ['you', 'everything'],
      ['care', 'everything'],
      ['partner', 'masked'],
      ['billing', 'nothing'],
    ]);
    expect(line(picture, 'partner').masked).toBe(2);
    const ssn = line(picture, 'partner').cells[2];
    expect(ssn.text).toBe('•••••••3429');
  });

  it('shows the column somebody came for first, then the undecided ones', () => {
    const wide = Object.fromEntries(
      ['id', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(name => [name, '1'])
    );
    const fields = (asked?: string[]) =>
      pictureOf(
        [{ ...you, answer: answer(wide) }],
        ['a', 'b', 'c', 'd', 'e', 'f'],
        true,
        [],
        ['id'],
        null,
        asked
      ).fields;
    expect(fields()).toEqual(['id', 'a', 'b', 'c', 'd', 'e']);
    expect(fields(['h', 'g', 'gone'])).toEqual(['h', 'g', 'id', 'a', 'b', 'c']);
  });

  it('shows every kind of mask', () => {
    const cell = (value: unknown) => {
      const picture = pictureOf(
        [
          { ...you, answer: answer({ a: 'x' }) },
          key('app', answer({ a: value }, ['a'])),
        ],
        [],
        true
      );
      const [one] = line(picture, 'app').cells;
      return [one.kind, one.text, !!one.blank];
    };
    expect(cell('USER_d6cdaa79')).toEqual(['masked', 'USER_d6cdaa79', false]);
    expect(cell(-31163)).toEqual(['masked', '-31163', false]);
    expect(cell(null)).toEqual(['masked', '', true]);
    expect(cell('1960-••')).toEqual(['masked', '1960-••', false]);
  });

  it('knows a mask by its value where the answer does not name it', () => {
    const told = (row: Answer['row'], own = answer(ROW)) =>
      maskedByValue(row!, own, ['full_name', 'ssn']);
    expect(told(MASKED)).toEqual({ masked: ['full_name', 'ssn'] });
    expect(told({ ...ROW, ssn: null })).toEqual({ masked: ['ssn'] });
    expect(told(ROW)).toEqual({ masked: [] });
    const own = answer(MASKED, ['full_name', 'ssn']);
    expect(told(MASKED, own)).toEqual({ masked: ['full_name', 'ssn'] });
    expect(told(ROW, own)).toEqual({ masked: [], partial: true });
  });

  it('covers for all what is covered for one', () => {
    const picture = pictureOf(
      [you, key('partner', answer(MASKED, ['full_name', 'ssn']))],
      [],
      true
    );
    const covered = line(picture, 'you').cells.map(c => c.personal);
    expect(covered).toEqual([false, true, true, false]);
  });

  it('shows a masked value as it comes', () => {
    const note = { id: 1, note: 'Call •••••• in Ohio' };
    const picture = pictureOf(
      [
        { ...you, answer: answer({ id: 1, note: 'Call Paula in Ohio' }) },
        key('partner', answer(note, ['note'])),
      ],
      [],
      true
    );
    const [id, text] = line(picture, 'partner').cells;
    expect(id.personal).toBe(false);
    expect(text.personal).toBe(false);
    expect(text.text).toBe('Call •••••• in Ohio');
  });

  it('covers fields that nobody has judged, without preferring them', () => {
    const many = Object.fromEntries(
      Array.from({ length: 9 }, (_, i) => [`c${i}`, i])
    );
    const own = { ...you, answer: answer({ ...many, note: 'x' }) };
    const { fields, lines } = pictureOf([own], [], true, ['c0', 'note']);
    expect(fields).toEqual(['c0', 'c1', 'c2', 'c3', 'c4', 'c5']);
    expect(lines[0].cells.map(c => c.personal)).toEqual([
      true,
      ...Array(5).fill(false),
    ]);
  });

  it('does not call another value the real one', () => {
    const picture = pictureOf(
      [
        { ...you, answer: answer({ id: 1, name: 'Ada', rate: 410 }) },
        key('care', answer({ id: 1, name: 'xxx', rate: '410.00' })),
      ],
      ['name'],
      true
    );
    expect(line(picture, 'care').cells.map(c => c.kind)).toEqual([
      'real',
      'masked',
      'real',
    ]);
  });

  it('counts the fields a caller got', () => {
    const picture = pictureOf(
      [you, key('care', answer({ id: 3, plan: 'Gold' }))],
      [],
      true
    );
    expect(line(picture, 'care').given).toBe(2);
    expect(picture.total).toBe(4);
  });

  it('keeps the fields that differ when there are many', () => {
    const many = Object.fromEntries(
      Array.from({ length: 20 }, (_, i) => [`c${i}`, i])
    );
    const picture = pictureOf(
      [{ ...you, answer: answer({ ...many, email: 'a@example.com' }) }],
      ['email'],
      true
    );
    expect(picture.fields).toHaveLength(6);
    expect(picture.fields).toContain('email');
    expect(picture.more).toHaveLength(15);
  });

  it('names personal fields that arrived as stored and have no room', () => {
    const names = Array.from({ length: 6 }, (_, i) => `name_${i}`);
    const row = {
      ...Object.fromEntries(names.map(name => [name, 'A'])),
      phone: '+1 202-555-0143',
      plan: 'basic',
    };
    const picture = pictureOf(
      [{ ...you, answer: answer(row) }, key('care', answer(row, names))],
      [...names, 'phone'],
      true
    );
    expect(picture.more).toEqual(['phone', 'plan']);
    expect(picture.moreReal).toEqual(['phone']);
  });

  it('does not take another record for the same one', () => {
    const other = key('care', answer({ ...ROW, id: 4, plan: 'Silver' }));
    expect(pictureOf([you, other], [], false).lines[1].outcome).toBe('other');
  });

  it('needs no comparison where every field comes covered', () => {
    const all = key('care', answer({ ...ROW, id: -7 }, Object.keys(ROW)));
    expect(pictureOf([you, all], [], false).lines[1].outcome).toBe('masked');
  });

  it('tells an empty answer, a limit and a failure apart', () => {
    const outcomes = [
      answer(null),
      { ...refused, status: 429 },
      { ...refused, status: 500 },
      null,
    ].map(a => pictureOf([you, key('a', a)], [], true).lines[1].outcome);
    expect(outcomes).toEqual(['notThis', 'busy', 'failed', 'failed']);
  });

  it('does not call a field real when the server named only some', () => {
    const partial = { ...answer(ROW, ['ssn']), partial: true };
    const picture = pictureOf([you, key('a', partial)], [], true);
    expect(line(picture, 'a').cells[1].kind).toBe('unknown');
  });
});

describe('forMeeting', () => {
  it('joins callers who get the same, and no others', () => {
    const masked = () => answer(ROW, ['ssn']);
    const picture = forMeeting(
      pictureOf(
        [you, key('a', masked()), key('b', masked()), key('c', refused)],
        ['ssn'],
        true
      )
    );
    const names = picture.lines
      .filter(({ kind }) => kind === 'key')
      .map(({ name }) => name);
    expect(names).toHaveLength(2);
    expect(names[0]).toContain(', ');
  });

  it('leaves each key its line on screen', () => {
    const masked = () => answer(ROW, ['ssn']);
    const picture = forMeeting(
      pictureOf([you, key('a', masked()), key('b', masked())], ['ssn'], true),
      false
    );
    expect(picture.lines.map(({ id }) => id)).toEqual(['you', 'a', 'b']);
  });
});

describe('a line of the page for a meeting', () => {
  const agent = (id: string, a: Answer, via?: string) =>
    ({ ...key(id, a), name: 'Bot', kind: 'agent', via }) as Seen;

  it('covers exactly what the screen covers', () => {
    const picture = pictureOf([you], ['ssn'], true, ['id']);
    expect(forMeeting(picture).lines[0].cells).toEqual(picture.lines[0].cells);
  });

  it('an agent stands with the key or the admin it comes in as', () => {
    const picture = forMeeting(
      pictureOf(
        [
          you,
          { ...key('Portal', answer(ROW, ['ssn'])), id: 'key-1' },
          agent('agent-1', answer(ROW, ['ssn']), 'Portal'),
          agent('agent-admin', answer(ROW)),
        ],
        ['ssn'],
        true
      )
    );
    expect(picture.lines.map(({ id, agents }) => [id, agents])).toEqual([
      ['you', [{ name: 'Bot', via: undefined }]],
      ['key-1', [{ name: 'Bot', via: 'Portal' }]],
    ]);
  });

  it('but has its own line when it gets something else', () => {
    const picture = forMeeting(
      pictureOf([you, agent('agent-admin', answer(ROW, ['ssn']))], [], true)
    );
    expect(picture.lines).toHaveLength(2);
  });
});

describe('agents on the page for a meeting', () => {
  const agent = (id: string, a: Answer, via?: string) =>
    ({ ...key(id, a), name: id, kind: 'agent', via }) as Seen;
  const masked = () => answer(ROW, ['ssn']);

  it('stand with a key that gets the same, whatever they come in with', () => {
    const { lines } = forMeeting(
      pictureOf(
        [you, key('Web', masked()), agent('Bot', masked())],
        ['ssn'],
        true
      )
    );
    expect(lines.map(({ name }) => name)).toEqual(['', 'Web']);
    expect(lines[1].agents).toEqual([{ name: 'Bot', via: undefined }]);
  });

  it('share a line when they get the same', () => {
    const { lines } = forMeeting(
      pictureOf(
        [you, agent('Bot', masked(), 'Web'), agent('Chat', masked())],
        ['ssn'],
        true
      )
    );
    expect(lines).toHaveLength(2);
    expect(lines[1].agents).toHaveLength(1);
  });
});

describe('what is left of a date', () => {
  it.each(['1984-06', '1984-••-••', '1984'])('%s is shown', value => {
    const got = answer({ ...ROW, ssn: value }, ['ssn']);
    const web = line(pictureOf([you, key('k', got)], ['ssn'], true), 'k');
    const cell = web.cells.find(({ kind }) => kind === 'masked');
    expect(cell?.personal).toBe(false);
  });
});

describe('A new key would get', () => {
  const of = (gets: 'masked' | 'real', own = answer(ROW)) =>
    line(
      pictureOf([{ ...you, answer: own }], ['ssn'], true, [], [], {
        personal: gets === 'masked' ? ['ssn'] : [],
      }),
      'new-key'
    );

  it('says what is set, from the record of the admin', () => {
    expect(of('masked').cells.map(({ kind }) => kind)).toEqual([
      'real',
      'real',
      'masked',
      'real',
    ]);
    expect(of('masked').outcome).toBe('masked');
    expect(of('real').outcome).toBe('everything');
    expect(of('real').cells[2].personal).toBe(true);
  });

  it('looks like the answer of a key that gets it masked already', () => {
    const code = { ...ROW, ssn: 'SSN_1a2b3c4d' };
    const picture = pictureOf(
      [
        { ...you, answer: answer(ROW) },
        { id: 'k', kind: 'key', name: 'Portal', answer: answer(code, ['ssn']) },
      ],
      ['ssn'],
      true,
      [],
      [],
      { personal: ['ssn'] }
    );
    expect(line(picture, 'new-key').cells[2].text).toBe('SSN_1a2b3c4d');
  });

  it('gets it covered although nothing arrives at another key', () => {
    const picture = pictureOf(
      [
        { ...you, answer: answer(ROW) },
        {
          id: 'k',
          kind: 'key',
          name: 'Portal',
          answer: answer({ ...ROW, ssn: null }, ['ssn']),
        },
      ],
      ['ssn'],
      true,
      [],
      [],
      { personal: ['ssn'], forms: { ssn: { format: 'last4', example: '' } } }
    );
    expect(line(picture, 'k').cells[2].blank).toBe(true);
    const later = line(picture, 'new-key').cells[2];
    expect(later.blank).toBeFalsy();
    expect(later.text).toMatch(/3429$/);
  });

  it('has the form of the column where nobody gets it masked', () => {
    const cell = (format: 'last4' | 'token' | 'redact', example = '') =>
      line(
        pictureOf([{ ...you, answer: answer(ROW) }], ['ssn'], true, [], [], {
          personal: ['ssn'],
          forms: { ssn: { format, example } },
        }),
        'new-key'
      ).cells[2];
    // The code itself is worked out on the server.
    expect(cell('token', 'SSN_9f9f9f9f').text).toMatch(/^SSN_/);
    expect(cell('last4').text).toMatch(/3429$/);
    expect(cell('redact').kind).toBe('masked');
    expect(cell('redact').text).not.toContain('3429');
  });

  it('knows that there is a value, but not which, where the admin gets a mask', () => {
    expect(of('real', answer(MASKED, ['ssn'])).cells[2].kind).toBe('stored');
  });
});

describe('fullest', () => {
  it('is the record with the most personal fields filled', () => {
    expect(
      fullest(
        [
          { a: null, b: 1 },
          { a: 'x', b: 1 },
          { a: 'y', b: 2 },
        ],
        ['a']
      )
    ).toBe(1);
    expect(fullest([], ['a'])).toBe(0);
  });
});

describe('whichRecord', () => {
  it('asks by the key where there is one', () => {
    expect(queryOf(whichRecord(ROW, [], ['id'], 2))).toBe('ids=3');
  });

  it('asks by the place without a usable key', () => {
    for (const [masked, keys] of [
      [[], []],
      [['id'], ['id']],
      [[], ['id', 'plan']],
    ]) {
      expect(queryOf(whichRecord(ROW, masked, keys, 2))).toBe(
        'limit=1&offset=2'
      );
    }
  });
});

describe('firstKeys', () => {
  it('begins with one of each kind', () => {
    expect(
      firstKeys([
        { id: 1, sight: 'real' },
        { id: 2, sight: 'real' },
        { id: 3, sight: 'refused' },
        { id: 4, sight: 'masked' },
      ])
    ).toEqual([1, 4, 3]);
    expect(firstKeys([])).toEqual([]);
  });
});
