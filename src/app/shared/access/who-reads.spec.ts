import type {
  TableReaders,
  Way,
} from 'src/app/adf-data-explorer/table-readers';
import { agentsWithKeys, readerIn } from './who-reads';

const way = (by: Way['by'], name: string, sight: Way['sight']): Way => ({
  by,
  name,
  sight,
  changes: false,
  someRows: false,
});
const readers = {
  keys: [{ id: 4, name: 'Dashboard', sight: 'partly' }],
  agents: [
    {
      id: 15,
      name: 'Helper',
      ways: [
        way('key', 'Dashboard', 'masked'),
        way('key', 'Portal', 'clear'),
        way('admin', '', 'clear'),
      ],
    },
    { id: 16, name: 'Admins only', ways: [way('admin', '', 'clear')] },
  ],
  people: null,
  admins: [],
} as unknown as TableReaders;

describe('who reads a table', () => {
  it('finds one of them, and tells "no" from "not known"', () => {
    expect(readerIn(readers, 'key', 4)?.sight).toBe('partly');
    expect(readerIn(readers, 'key', 5)).toBeNull();
    expect(readerIn(readers, 'admin', 1)).toBeNull();
    expect(readerIn(readers, 'person', 1)).toBeUndefined();
  });

  it('names agents with the keys they use, and the most they get', () => {
    expect(agentsWithKeys(readers)).toEqual([
      { name: 'Helper', keys: ['Dashboard', 'Portal'], sight: 'clear' },
    ]);
    expect(agentsWithKeys(readers, ['Dashboard'])).toEqual([
      { name: 'Helper', keys: ['Dashboard'], sight: 'masked' },
    ]);
    expect(agentsWithKeys({ agents: null })).toEqual([]);
  });
});
