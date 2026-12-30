import { aCaller } from '../shared/calls/calls-testing';
import {
  asExpected,
  bodyLines,
  fetchFor,
  forbiddenFor,
  mayRead,
  outcomeOf,
  pathOf,
} from './call-proof';

const none = new Set<string>();

describe('A call that is really made', () => {
  it('asks for a few rows of one table, safe inside single quotes', () =>
    expect(pathOf({ api: 'claims', table: "o'neil notes" })).toBe(
      'claims/_table/o%27neil%20notes?limit=2'
    ));

  it('tells an answer from a refusal', () => {
    const rows = { resource: [{ id: 1 }, { id: 2 }] };
    expect(outcomeOf(200, rows, 4)).toEqual({ outcome: 'rows', rows: 2 });
    expect(outcomeOf(200, { resource: [] }, 4).outcome).toBe('empty');
    expect(outcomeOf(401, {}, 4).outcome).toBe('refused');
    expect(outcomeOf(403, {}, 4).outcome).toBe('refused');
    expect(outcomeOf(429, {}, 4).outcome).toBe('limited');
    expect(outcomeOf(500, {}, 4).outcome).toBe('failed');
    expect(outcomeOf(0, null, 4).outcome).toBe('failed');
    // Without a key 400 says that one is missing; with one it is a mistake.
    expect(outcomeOf(400, {}, 'none').outcome).toBe('refused');
    expect(outcomeOf(400, {}, 4).outcome).toBe('failed');
  });

  it('says whether the answer is the one that the role says', () => {
    expect(asExpected('rows', 4, true)).toBe(true);
    expect(asExpected('refused', 4, false)).toBe(true);
    expect(asExpected('refused', 4, true)).toBe(false);
    expect(asExpected('rows', 4, false)).toBe(false);
    expect(asExpected('refused', 'none', true)).toBe(true);
    expect(asExpected('rows', 'none', true)).toBe(false);
    expect(asExpected('failed', 'you', true)).toBe(false);
    expect(asExpected('limited', 4, true)).toBeNull();
  });

  it('looks for a refusal in the same API first', () => {
    const caller = aCaller();
    const members = { api: 'claims', table: 'members' };
    const vault = { api: 'claims', table: 'vault' };
    const staff = { api: 'people', table: 'staff' };
    expect(mayRead(caller, members)).toBe(true);
    expect(forbiddenFor(caller, members, [members, staff, vault])).toEqual([
      vault,
      staff,
    ]);
    expect(forbiddenFor(caller, members, [members, staff])).toEqual([staff]);
    expect(forbiddenFor(caller, members, [members])).toEqual([]);
    // What is sensitive matters more than where it is.
    expect(
      forbiddenFor(caller, members, [vault, staff], one => one === staff)
    ).toEqual([staff, vault]);
    expect(mayRead(aCaller({ active: false }), members)).toBe(false);
  });

  it('gives a page the whole call', () =>
    expect(fetchFor('https://x/api/v2/a', 'k')).toContain(
      '{ headers: { "X-DreamFactory-API-Key": "k" } }'
    ));
});

describe('The lines of an answer', () => {
  const body = {
    resource: [
      { id: 1, name: '\u2022\u2022\u2022\u2022', phone: '\u2022\u2022 42' },
      { id: 2, name: '\u2022\u2022\u2022\u2022', phone: '\u2022\u2022 77' },
    ],
  };
  const text = (lines: ReturnType<typeof bodyLines>) =>
    lines.map(({ before, after }) => before + after).join('\n');

  it('draws a bar for what is covered and says each column once', () => {
    const lines = bodyLines(body, new Set(['name', 'phone']), none);
    const names = lines.filter(({ before }) => before.includes('"name"'));
    expect(names.map(({ bar }) => bar)).toEqual(['covered', 'covered']);
    expect(names.map(({ note }) => note)).toEqual([
      'arrives.covered',
      undefined,
    ]);
    const phone = lines.find(({ before }) => before.includes('"phone"'));
    expect([phone?.bar, phone?.note]).toEqual([undefined, 'stop.proof.part']);
    expect(phone?.before).toContain('42');
  });

  it('keeps a value out of the page that arrived as it is stored', () => {
    const real = { resource: [{ id: 1, name: 'Ada "B", Low', note: null }] };
    const lines = bodyLines(real, none, new Set(['name', 'note']));
    expect(text(lines)).not.toContain('Ada');
    expect(lines.filter(({ bar }) => bar === 'hidden')).toHaveLength(1);
    expect(text(bodyLines(real, none, none))).toContain('Ada');
  });

  it('hides a value also where its name has other capitals', () =>
    expect(
      text(bodyLines({ Name: 'Ada' }, none, new Set(['name'])))
    ).not.toContain('Ada'));

  it('ends a long answer', () => {
    const long = { resource: Array.from({ length: 80 }, (_, id) => ({ id })) };
    expect(bodyLines(long, none, none)).toHaveLength(61);
    expect(bodyLines(null, none, none)).toEqual([]);
    expect(bodyLines('<p>no</p>', none, none)[0].before).toBe('<p>no</p>');
  });
});
