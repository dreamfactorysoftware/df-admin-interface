import {
  ChosenRelation,
  columnsToChoose,
  relatedParams,
  relatedValue,
  relationsOf,
} from './related-columns';
import type { FieldInfo, RelatedInfo } from './services/data-explorer.service';

const related = (name: string, refTable: string) =>
  ({ name, refTable, type: 'has_many' }) as RelatedInfo;
const field = (name: string) => ({ name }) as FieldInfo;

describe('columns of related tables', () => {
  it('names a table, and the relationship where one table has two', () => {
    const labels = relationsOf([
      related('a', 'visits'),
      related('b', 'people'),
      related('c', 'people'),
    ]).map(({ label }) => label);
    expect(labels).toEqual(['visits', 'people (b)', 'people (c)']);
  });

  it('chooses all but the personal ones', () => {
    const scan = new Map([['visits', [{ name: 'diagnosis', tier: null }]]]);
    const chosen = columnsToChoose(
      ['visit_id', 'diagnosis', 'room'].map(field),
      scan,
      'visits'
    )
      .filter(column => column.chosen)
      .map(({ name }) => name);
    expect(chosen).toEqual(['visit_id', 'room']);
  });

  it('asks for the chosen columns, and for no table without one', () => {
    const [relation, other] = relationsOf([
      related('visits_by_id', 'visits'),
      related('notes_by_id', 'notes'),
    ]);
    const column = (name: string, chosen: boolean) => ({
      name,
      chosen,
      personal: false,
      waits: false,
    });
    const chosen: ChosenRelation[] = [
      {
        relation,
        failed: false,
        columns: [column('day', true), column('room', false)],
      },
      { relation: other, failed: false, columns: [column('text', false)] },
    ];
    expect(relatedParams(chosen)).toEqual({
      related: 'visits_by_id',
      'visits_by_id.fields': 'day',
    });
    expect(relatedParams([])).toEqual({});
  });

  it('tells no record from a record without a value', () => {
    expect(relatedValue(null, 'day')).toBe('');
    expect(relatedValue({ day: null }, 'day')).toBeNull();
    expect(relatedValue([{ day: 1 }, { day: null }], 'day')).toBe('1, NULL');
    expect(relatedValue([], 'day')).toBe('');
  });
});
