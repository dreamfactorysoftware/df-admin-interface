import {
  McpRecord,
  ReaderSources,
} from 'src/app/adf-data-explorer/table-readers';
import { SemanticEntry } from './semantic-catalog';
import { catalogReach } from './semantic-reach';

const row = (component: string, service = 'crm') => ({
  service,
  component,
  verbMask: 1,
  requestorMask: 3,
  filtered: false,
});
const role = (id: number, ...rows: object[]) => ({
  id,
  name: `role ${id}`,
  active: true,
  rows,
});
const key = (id: number, name: string, roleId: number) => ({
  id,
  name,
  roleId,
  active: true,
});
const entry = (kind: string, definition: object) =>
  ({ kind, definition }) as SemanticEntry;

const ENTRIES = [
  entry('metric', { table: 'orders' }),
  entry('term', { maps_to: { table: 'people' } }),
  entry('query', { table: 'orders', related: 'people_by_id' }),
  entry('note', { text: 'x' }),
  entry('note', { text: 'y', service_wide: true }),
];
const server = {
  id: 1,
  name: 'mcp',
  label: 'Agent',
  exposes: null,
  asksRole: false,
  takesKeys: true,
} as McpRecord;

const reach = (roles: object[], keys: object[], people: object[] = []) =>
  catalogReach(
    { roles, keys, people } as unknown as ReaderSources,
    server,
    'crm',
    ENTRIES
  );

describe('catalogReach', () => {
  it('counts what the tables of a role leave', () => {
    const some = role(7, row('_spec'), row('_table/orders'));
    // metric, query (its relation is not known here) and the service-wide note
    expect(reach([some], [key(1, 'Portal', 7)])).toEqual([
      {
        keys: ['Portal'],
        people: [],
        roleIds: [7],
        count: 3,
        unsure: 1,
        noSpec: false,
        blind: false,
      },
    ]);
  });

  it('is everything for a role that reads every table', () => {
    const all = role(7, row('*'));
    expect(reach([all], [key(1, 'Portal', 7)])![0]).toMatchObject({
      count: 5,
      unsure: 0,
    });
  });

  it('is nothing without the right to _spec', () => {
    const none = role(7, row('_table/*'));
    expect(reach([none], [key(1, 'Portal', 7)])![0]).toMatchObject({
      count: 0,
      noSpec: true,
      blind: false,
    });
  });

  it('puts together who gets the same', () => {
    const ada = { id: 1, name: 'Ada', active: true, roleIds: [7] };
    const keys = [key(1, 'Portal', 7), key(2, 'Export', 7)];
    expect(reach([role(7, row('*'))], keys, [ada])).toEqual([
      expect.objectContaining({ keys: ['Export', 'Portal'], people: ['Ada'] }),
    ]);
  });

  it('is not known without the roles', () => {
    expect(
      catalogReach({ roles: null } as ReaderSources, server, 'crm', ENTRIES)
    ).toBeNull();
  });
});
