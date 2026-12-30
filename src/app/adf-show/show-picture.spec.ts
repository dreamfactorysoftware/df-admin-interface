import type { Cell, Line, Picture } from '../shared/compare/compare.logic';
import { gotOf, isAi, nobodyGot, shownOf } from './show-picture';

const cell = (kind: Cell['kind'], text = '', personal = true): Cell => ({
  kind,
  text,
  personal,
});
const line = (over: Partial<Line>): Line =>
  ({
    id: 'key-1',
    kind: 'key',
    name: 'App',
    outcome: 'masked',
    status: 200,
    cells: [
      cell('real', 'Ada'),
      cell('masked', '••••'),
      cell('real', 'Gold', false),
    ],
    ...over,
  }) as Line;
const you = line({
  id: 'you',
  kind: 'you',
  name: 'Ada',
  outcome: 'everything',
  cells: [
    cell('real', 'Ada'),
    cell('real', '123'),
    cell('real', 'Gold', false),
  ],
});
const none = line({ id: 'none', kind: 'none', outcome: 'nothing', cells: [] });
const kinds = new Map([
  ['name', 'person_name'],
  ['ssn', 'national_id'],
]);
const picture = (...lines: Line[]): Picture => ({
  fields: ['name', 'ssn', 'plan'],
  more: [],
  total: 3,
  personal: true,
  lines: [you, ...lines, none],
});

describe('One record as everybody gets it', () => {
  it('shows values of real people only when asked to', () => {
    const covered = shownOf(picture(line({})), kinds, false);
    expect(covered.rows[0].cells.map(({ look }) => look)).toEqual([
      'hidden',
      'hidden',
      'said',
    ]);
    expect(covered.rows[2].cells[0]).toMatchObject({
      look: 'text',
      text: 'Gold',
    });
    expect(shownOf(picture(line({})), kinds, true).rows[0].cells[0].text).toBe(
      'Ada'
    );
  });

  it('draws a band only where nobody gets a strict number', () => {
    const band = (one: Line) =>
      shownOf(picture(one), kinds, false).rows.map(row => row.band);
    expect(band(line({}))).toEqual([false, true, false]);
    expect(band(line({ cells: you.cells }))).toEqual([false, false, false]);
  });

  it('is headed by an AI agent under its name, or by the one asked for', () => {
    const host = line({
      id: 'key-2',
      name: 'Dashboard',
      agents: [{ name: 'Data agent', via: 'Dashboard' }],
    });
    const both = picture(line({}), host);
    const { hero } = shownOf(both, kinds, false);
    expect(hero).toBe(host);
    expect(isAi(host)).toBe(true);
    expect(shownOf(both, kinds, false, ['key-1']).hero?.id).toBe('key-1');
  });

  it('says of a kind that nobody got it only where nobody did', () => {
    const some = picture(line({}));
    expect(gotOf(line({}), some, kinds)).toEqual({
      real: ['person_name'],
      covered: ['national_id'],
    });
    const { covered, real } = nobodyGot(some, kinds);
    expect(covered).toEqual(['national_id']);
    expect(real.map(one => one.kinds)).toEqual([['person_name']]);
  });

  it('claims nothing from an empty field', () => {
    const empty = line({ cells: [cell('empty'), cell('unknown')] });
    expect(gotOf(empty, picture(empty), kinds)).toEqual({
      real: [],
      covered: [],
    });
  });
});
