import {
  LIGHT,
  asToday,
  breaksOf,
  concernsSomebody,
  conclusionOf,
  programsOf,
} from './rehearsal.logic';
import { aCaller, aColumn, aRehearsal } from './rehearsal.fixture';
import type { Rehearsal, RehearsedCaller } from './rehearsal.types';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const en = require('../../../assets/i18n/rehearsal/en.json');

const when = (date: Date) => date.toISOString().slice(0, 10);
const textOf = (key: string, params: Record<string, unknown> = {}): string => {
  const text = key.split('.').reduce((at, part) => at?.[part], en);
  if (typeof text !== 'string') throw new Error(`No words for ${key}`);
  return text.replace(/{{(\w+)}}/g, (_, name) => {
    if (params[name] === undefined) throw new Error(`${key} lacks ${name}`);
    return `${params[name]}`;
  });
};
function read(over: Partial<RehearsedCaller>, more: Partial<Rehearsal> = {}) {
  const [{ state, verdict, notes, name }] = programsOf(
    aRehearsal([aCaller(over)], more),
    when
  );
  return {
    state,
    light: LIGHT[state],
    says: `${name} ${textOf(verdict.key, verdict.params)}`,
    notes: notes.map(({ key, params }) => textOf(key, params)),
  };
}

describe('the verdict on a program', () => {
  it('says what it reads first, then counts', () => {
    expect(read({})).toEqual({
      state: 'other',
      light: 'warn',
      says: 'Web reads seen_on and gets it covered',
      notes: [
        'No recorded call looked for or sorted by a value that comes covered.',
        '6 of its 8 kinds of calls stay as before, 2 changed.',
        '10 of its 40 answered calls since 2026-12-01 would have come out otherwise.',
      ],
    });
  });

  it('says how many of them are not known, and why', () => {
    const { notes } = read({
      kinds: { total: 8, same: 2, changes: 3, notKnown: 3 },
      notKnown: [
        { code: 'script', kinds: 1, calls: 1 },
        { code: 'not_recorded', kinds: 2, calls: 73 },
      ],
    });
    expect(notes.join()).toContain('3 changed, 3 not known');
    expect(notes).toContain(
      'Not known: 73 calls from before 2026-12-25, recorded without columns.'
    );
    expect(notes).toContain('Not known for another reason: 1 call.');
    expect(notes).toContain(
      'If it looks something up by seen_on, it finds nothing.'
    );
  });

  it('has a sentence for each number of kinds', () => {
    const kinds = (
      total: number,
      same: number,
      changes: number,
      notKnown = 0
    ) => read({ kinds: { total, same, changes, notKnown } }).notes[1];
    expect(kinds(1, 0, 1)).toBe(
      'It makes one kind of call, and that one changes.'
    );
    expect(kinds(3, 0, 3)).toBe('All 3 kinds of calls it makes change.');
    expect(kinds(3, 0, 1, 2)).toBe(
      '1 of its 3 kinds of calls changed, 2 not known.'
    );
  });

  it('names what no longer works, each once for all columns', () => {
    const { notes } = read({
      columns: [
        aColumn('seen_on', {
          stops: [
            { code: 'filter', kinds: 1, calls: 3 },
            { code: 'sort', kinds: 1, calls: 1 },
          ],
        }),
        aColumn('left_on', {
          stops: [{ code: 'filter', kinds: 1, calls: 3 }],
        }),
        aColumn('name', {
          findsExact: true,
          stops: [{ code: 'filter', kinds: 1, calls: 3 }],
        }),
      ],
    });
    expect(notes).toContain('Searching by seen_on or left_on finds nothing.');
    expect(notes).toContain('Sorting by seen_on is left out.');
    expect(notes.join()).toContain('The whole value is still found.');
    expect(notes.join()).not.toContain('No recorded call');
  });

  it('says that a stopped key is refused', () => {
    const stopped = {
      why: [{ code: 'key_stopped', kinds: 8, calls: 40 }],
      columns: [],
    };
    expect(read(stopped)).toEqual({
      state: 'stops',
      light: 'bad',
      says: 'Web stops',
      notes: [
        'Every call is refused at once. 40 were answered since 2026-12-01.',
      ],
    });
    expect(read({ ...stopped, kind: 'agent' }).says).toBe(
      'Web stops for whoever connects with this key'
    );
  });

  it('counts what a role refuses', () => {
    const { state, says, notes } = read({
      columns: [],
      why: [
        {
          code: 'not_allowed',
          service: 'crm',
          table: 'visits',
          verb: 'GET',
          kinds: 1,
          calls: 12,
        },
      ],
    });
    expect(state).toBe('stops');
    expect(says).toBe(
      'Web is refused 12 of its 40 answered calls since 2026-12-01'
    );
    expect(notes).toEqual(['GET visits is no longer allowed: 12 calls.']);
  });

  it('counts what a limit would have refused', () => {
    const { says, notes } = read(
      {
        columns: [],
        why: [{ code: 'over_limit', kinds: 2, calls: 9 }],
      },
      { limit: { rate: 5, period: 'minute', shared: true } }
    );
    expect(says).toBe(
      'Web would have had 9 of its 40 calls since 2026-12-01 refused'
    );
    expect(notes).toEqual([
      'Everybody with this limit together made more than 5 calls in a minute.',
    ]);
    expect(
      read(
        { columns: [], why: [{ code: 'over_limit', kinds: 2, calls: 9 }] },
        { limit: { rate: 5, period: 'minute', shared: false } }
      ).notes
    ).toEqual(['It made more than 5 calls in a minute.']);
    // A limit also counts calls that found nothing.
    expect(
      read(
        {
          columns: [],
          why: [{ code: 'over_limit', kinds: null, calls: 50 }],
          limit: { calls: 60, over: 50, from: '2026-12-02T00:00:00Z' },
        },
        { limit: { rate: 5, period: 'minute', shared: false } }
      ).says
    ).toBe('Web would have had 50 of its 60 calls since 2026-12-02 refused');
  });

  it('goes on as today where nothing it reads changes', () => {
    const { state, light, says, notes } = read({
      verdict: 'same',
      kinds: { total: 8, same: 8, changes: 0, notKnown: 0 },
    });
    expect([state, light]).toEqual(['same', 'ok']);
    expect(says).toBe('Web goes on as today');
    expect(notes).toEqual([
      'None of its 40 answered calls since 2026-12-01 read seen_on.',
    ]);
  });

  it('says what comes to whoever has not called, and that it has not', () => {
    const none = {
      verdict: 'unused' as const,
      kinds: null,
      calls: 0,
      callsFrom: null,
    };
    const web = read(none);
    expect(web.says).toBe('Web will get dots instead of seen_on');
    expect(web.notes).toContain(
      'It has had no answered call since 2026-11-27.'
    );
    const admins = read({ ...none, kind: 'admins', name: 'Administrators' });
    expect(admins.says).toBe('Administrators will get dots instead of seen_on');
    expect(admins.notes.join()).not.toContain('no answered call');
  });

  it('says that it has not called', () => {
    const none = {
      verdict: 'unused' as const,
      kinds: null,
      calls: 0,
      columns: [],
    };
    expect(read({ ...none, callsFrom: null }).says).toBe(
      'Web has had no answered call since 2026-11-27'
    );
    expect(read({ ...none, callsFrom: null }, { callsSince: null }).says).toBe(
      'Web has had no answered call'
    );
  });

  it('never says of an unknown one that it goes on', () => {
    const unknown = { verdict: 'not_known' as const, kinds: null, calls: null };
    expect(read(unknown)).toMatchObject({
      state: 'unknown',
      light: 'idle',
      says: 'Web gets seen_on covered. What it would notice is not known.',
    });
    const real = aColumn('a', {
      now: aColumn('a').then,
      then: aColumn('a').now,
    });
    expect(read({ ...unknown, columns: [real] }).says).toBe(
      'Web gets a as it is stored'
    );
    expect(read({ ...unknown, columns: [real, aColumn('b')] }).says).toContain(
      'gets 2 other values'
    );
    expect(read({ ...unknown, columns: [] }).says).toBe(
      'Web not known how it goes on'
    );
  });

  it('says who can read a column where the calls do not tell', () => {
    const canRead = { columns: [readable('seen_on', ['key'])], more: 0 };
    const unknown = { verdict: 'not_known' as const, kinds: null };
    const before = { code: 'not_recorded', kinds: 1, calls: 3 };
    const { says, notes } = read(
      { ...unknown, notKnown: [before] },
      { canRead }
    );
    expect(says).toBe('Web can read seen_on');
    expect(notes[0]).toBe(
      'Whether it does is not on record before 2026-12-25: ask the owner, or look again in a week.'
    );
    for (const code of ['no_log', 'script']) {
      const other = { ...unknown, notKnown: [{ ...before, code }] };
      expect(read(other, { canRead }).notes[0]).toContain('ask the owner');
      expect(
        read({ ...other, kind: 'admins' }, { canRead }).notes[0]
      ).toBeTruthy();
    }
  });

  it('has words for every reason of not knowing', () => {
    for (const code of [
      'not_recorded',
      'shape_incomplete',
      'list_over_25',
      'related',
      'routine',
      'description',
      'script',
      'insert_values',
      'record_filter',
      'path',
      'signs_in_with_key',
      'no_log',
      'not_told_apart',
    ]) {
      for (const calls of [1, 4]) {
        for (const kind of ['key', 'agent'] as const) {
          for (const callsSince of [null, undefined]) {
            const { notes } = read(
              {
                kind,
                verdict: 'not_known',
                notKnown: [{ code, kinds: 1, calls }],
              },
              callsSince === null ? { callsSince } : {}
            );
            expect(notes.length).toBeGreaterThan(0);
          }
        }
      }
    }
  });

  it('speaks of administrators as of several', () => {
    expect(
      read({ kind: 'admins', name: 'Administrators', verdict: 'same' }).says
    ).toBe('Administrators go on as today');
    expect(
      read({
        kind: 'admins',
        writes: [
          { service: 'crm', table: 'visits', updates: true, inserts: true },
        ],
      }).notes
    ).toContain(
      'A covered value that they send back leaves the stored one as it is. In a new record it is refused.'
    );
  });

  it('says what becomes of related records', () => {
    const join = [{ code: 'join', kinds: 1, calls: 5 }];
    expect(
      read({ columns: [aColumn('member_id', { stops: join })] }).notes
    ).toContain('Related records that are found by member_id stay out.');
    expect(
      read({ columns: [aColumn('member_id', { starts: join })] }).notes
    ).toContain('Related records that are found by member_id come along.');
  });

  it('says what happens to a masked value in a write', () => {
    const table = { service: 'crm', table: 'visits', updates: true };
    const of = (
      json: unknown[],
      writes = { ...table, inserts: true, byId: true }
    ) =>
      read({
        writes: [writes],
        columns: json.map((value, i) =>
          aColumn(`c${i}`, {
            then: { ...aColumn('').then, json: value },
          })
        ),
      }).notes.filter(note => /sends back|its id/.test(note));
    const kept =
      'A covered value that it sends back leaves the stored one as it is.';
    expect(of(['••'])).toEqual([`${kept} In a new record it is refused.`]);
    expect(of([null])).toEqual([`${kept} In a new record it stays empty.`]);
    expect(of(['••', null])).toEqual([
      `${kept} In a new record it is refused, or stays empty where it comes empty.`,
    ]);
    expect(of(['••'], { ...table, inserts: false, byId: false })).toEqual([
      'Changing a record of visits by its id is refused: the id comes covered.',
      kept,
    ]);
  });

  it('refers to the first program with the same values', () => {
    const programs = programsOf(
      aRehearsal([aCaller(), aCaller({ id: '5', name: 'Shop' })]),
      when
    );
    expect(programs.map(({ like }) => like)).toEqual([null, 'Web']);
  });
});

const readable = (column: string, kinds: string[], scripts: string[] = []) =>
  ({
    service: 'crm',
    table: 'visits',
    column,
    more: 0,
    callers: kinds.map(kind => ({ kind, id: '1', name: kind })),
    scripts: scripts.map(name => ({ kind: 'event_script', id: name, name })),
  }) as unknown as NonNullable<Rehearsal['canRead']>['columns'][number];

describe('conclusionOf', () => {
  const admins = aCaller({ kind: 'admins', id: '', verdict: 'not_known' });
  const ai = aCaller({ kind: 'agent_as_admin', id: '', verdict: 'not_known' });
  const said = (
    callers: RehearsedCaller[],
    columns: ReturnType<typeof readable>[],
    more = 0
  ) => {
    const found = conclusionOf(
      aRehearsal(callers, { canRead: { columns, more } })
    );
    return (
      found &&
      [found.head, ...found.notes].map(({ key, params }) => textOf(key, params))
    );
  };

  it('says that no app changes where none can read the column', () => {
    expect(
      said([admins, ai], [readable('ssn', ['admins', 'agent_as_admin'])])
    ).toEqual([
      'Administrators and AI signed in as one will see dots.',
      'No app can read ssn, so no app changes.',
    ]);
  });

  it('says it otherwise where an app reads it and keeps what it gets', () => {
    expect(said([admins], [readable('ssn', ['admins', 'key'])])).toEqual([
      'Administrators will see dots.',
      'No app gets anything else.',
    ]);
  });

  it('names scripts that use the table', () => {
    expect(said([ai], [readable('ssn', ['admins'], ['nightly'])])?.[2]).toBe(
      'Scripts that use this table: nightly.'
    );
  });

  it('has words for everything they may get', () => {
    const { now, then } = aColumn('');
    const sides = [now, then, { ...then, format: 'token' as const }];
    for (const then of sides) {
      for (const who of [admins, ai]) {
        const caller = { ...who, columns: [aColumn('a', { then })] };
        expect(said([caller], [readable('a', ['admins'])])).toHaveLength(2);
      }
    }
    const mixed = sides.map((then, i) => aColumn(`${i}`, { then }));
    expect(
      said([{ ...ai, columns: mixed }], [readable('a', ['admins'])])?.[0]
    ).toBe('AI signed in as an administrator will get other values.');
  });

  it('says nothing where an app is concerned or the list is not whole', () => {
    const column = readable('ssn', ['admins']);
    expect(said([admins, aCaller()], [column])).toBeNull();
    expect(said([admins], [column], 3)).toBeNull();
    expect(said([admins], [])).toBeNull();
    expect(conclusionOf(aRehearsal([admins]))).toBeNull();
  });
});

describe('concernsSomebody', () => {
  it('holds for a change and for not knowing', () => {
    const of = (verdict: RehearsedCaller['verdict']) =>
      concernsSomebody(aRehearsal([aCaller({ verdict })]));
    expect([of('changes'), of('not_known'), of('same'), of('unused')]).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });
});

describe('asToday', () => {
  it('names those with the same role and what they keep', () => {
    const { named, others } = asToday([
      {
        kind: 'key',
        id: '6',
        name: 'Portal',
        because: 'same_role',
        values: 'real',
      },
      {
        kind: 'admins',
        id: '',
        name: 'Administrators',
        because: 'same_columns',
        values: 'real',
      },
    ]);
    expect(named).toEqual([{ name: 'Portal', note: { key: 'keeps.real' } }]);
    expect(others).toBe('Administrators');
  });

  it('says nothing of columns where none changes', () => {
    const { named } = asToday(
      [
        {
          kind: 'key',
          id: '6',
          name: 'Portal',
          because: 'same_role',
          values: null,
        },
      ],
      false
    );
    expect(named[0].note.key).toBe('keeps.role');
  });
});

describe('what a program can no longer do', () => {
  const said = (over: Partial<RehearsedCaller>) =>
    breaksOf(aCaller(over)).map(({ key, params }) => textOf(key, params));
  const code = (over = {}) =>
    aColumn('denial_code', {
      now: { values: 'real', format: null, jsonType: 'text', json: null },
      ...over,
    });

  it('names lost dates, look-ups and groups, then its calls', () => {
    const stops = [
      { code: 'filter' },
    ] as RehearsedCaller['columns'][0]['stops'];
    expect(
      said({
        columns: [aColumn('service_date'), code({ stops })],
        calls: 113,
        callsBy: { same: 76, changes: 37, notKnown: 0 },
      })
    ).toEqual([
      'service_date is no longer a date',
      'look-ups by denial_code find nothing',
      'denial_code cannot be grouped',
      '37 of 113 known calls change.',
    ]);
  });

  it('names what is left out or refused as well', () => {
    const stops = (codes: string[]) =>
      codes.map(code => ({ code })) as RehearsedCaller['columns'][0]['stops'];
    const json = { jsonType: 'text' as const, json: null };
    expect(
      said({
        columns: [
          code({
            class: null,
            stops: stops(['sort', 'aggregate', 'join', 'write_refused']),
            then: { values: 'masked', format: 'token', ...json },
          }),
        ],
        callsBy: null,
      })
    ).toEqual([
      'sorting by denial_code is left out',
      'sums of denial_code are left out',
      'related records by denial_code stay out',
      'changes to records found by denial_code are refused',
    ]);
  });

  it('counts only calls that are known', () => {
    const callsBy = { same: 0, changes: 1, notKnown: 39 };
    expect(said({ callsBy }).at(-1)).toBe('Its only known call changes.');
  });

  it('says nothing where a form keeps the date', () => {
    const then = {
      values: 'masked' as const,
      format: 'year_month' as const,
      jsonType: 'date' as const,
      json: '2025-01-01',
    };
    expect(said({ columns: [aColumn('service_date', { then })] })).toEqual([]);
  });
});
