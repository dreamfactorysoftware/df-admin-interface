import { realValues, valuesCaller } from '../access/real-values.fixture';
import type {
  Reader,
  TableReaders,
} from 'src/app/adf-data-explorer/table-readers';
import { Picture } from './compare.logic';
import { readerGroups, stillOpen } from './who-reads';

const reader = (is: Partial<Reader>) => ({ ways: [], ...is }) as Reader;

describe('readerGroups', () => {
  it('names an assistant once for each way in', () => {
    const groups = readerGroups({
      keys: [reader({ kind: 'key', name: 'App', sight: 'clear' })],
      agents: [
        reader({
          kind: 'agent',
          name: 'Data agent',
          sight: 'clear',
          ways: [
            { by: 'key', name: 'App', sight: 'masked' },
            { by: 'key', name: 'Portal', sight: 'masked' },
            { by: 'admin', name: '', sight: 'clear' },
          ] as Reader['ways'],
        }),
      ],
      people: null,
      admins: [],
    } as unknown as TableReaders);
    expect(
      groups.map(({ sight, names }) => [sight, names.map(n => n.key)])
    ).toEqual([
      ['clear', ['key', 'agentAdmin']],
      ['masked', ['agentKey', 'agentKey']],
      ['unknown', ['unreadPeople']],
    ]);
    expect(groups[1].names[0].params).toEqual({
      name: 'Data agent',
      key: 'App',
    });
  });

  it('has one line for a key and the assistant that comes in with it', () => {
    const [group, ...more] = readerGroups({
      keys: [reader({ kind: 'key', name: 'Claude', sight: 'masked' })],
      agents: [
        reader({
          kind: 'agent',
          name: 'Data agent',
          sight: 'masked',
          ways: [
            { by: 'key', name: 'Claude', sight: 'masked' },
          ] as Reader['ways'],
        }),
      ],
      people: [],
      admins: [],
    } as unknown as TableReaders);
    expect(more).toEqual([]);
    expect(group.names).toEqual([{ key: 'keyAi', params: { name: 'Claude' } }]);
  });

  it('does not say that nothing was found where nobody looked', () => {
    const readers = {
      keys: [
        reader({ kind: 'key', name: 'App', sight: 'none', someRows: true }),
      ],
      agents: [],
      people: [],
      admins: [],
    } as unknown as TableReaders;
    expect(readerGroups(readers, false)).toEqual([
      {
        sight: 'unscanned',
        names: [
          {
            key: 'someRows',
            params: { name: { key: 'key', params: { name: 'App' } } },
          },
        ],
      },
    ]);
  });
});

describe('the people behind a key', () => {
  it('are named, or else who made it', () => {
    const keys = [1, 2, 3].map(id =>
      reader({ kind: 'key', id, name: `K${id}`, sight: 'masked' })
    );
    const [group] = readerGroups(
      { keys, agents: [], people: [], admins: [] } as unknown as TableReaders,
      true,
      realValues([
        valuesCaller('key', 1, { people: ['Paula', 'Tom'], createdBy: 'Dora' }),
        valuesCaller('key', 2, { createdBy: 'Dora' }),
      ])
    );
    expect(group.names).toEqual([
      {
        key: 'usedBy',
        params: {
          name: { key: 'key', params: { name: 'K1' } },
          people: 'Paula, Tom',
        },
      },
      {
        key: 'createdBy',
        params: {
          name: { key: 'key', params: { name: 'K2' } },
          person: 'Dora',
        },
      },
      { key: 'key', params: { name: 'K3' } },
    ]);
  });
});

describe('stillOpen', () => {
  const picture = (outcome: string) =>
    ({ lines: [{ kind: 'none', outcome }] }) as Picture;

  const subject = {
    service: 'crm',
    table: 'claims',
    personal: ['ssn'],
    unchecked: [],
    values: realValues([], { newKeys: 'masked' }),
  };
  const column = (name: string, verdict: 'masked' | 'review') => ({
    table: 'claims',
    column: name,
    verdict,
  });

  it('is empty when everything is dealt with', () => {
    const scan = [column('ssn', 'masked')];
    expect(stillOpen({ ...subject, scan }, picture('nothing'))).toEqual([]);
  });

  it('names what is undecided, unread and open to everybody', () => {
    const keys = (more: object) =>
      stillOpen({ ...subject, scan: null, ...more }, picture('everything')).map(
        o => o.key
      );
    expect(
      keys({ scan: [column('treatment', 'review')], unchecked: ['notes'] })
    ).toEqual(['noKey', 'review']);
    const decide = { ...column('id', 'masked'), stands: 'decide' };
    expect(
      stillOpen({ ...subject, scan: [decide] }, picture('nothing'))
    ).toEqual([{ key: 'review', params: { names: 'id' } }]);
    expect(keys({ values: realValues() })).toEqual([
      'noKey',
      'notScanned',
      'newKeysReal',
    ]);
  });

  it('is silent about new keys where they get this column masked', () => {
    const ssn = { service: 'crm', table: 'claims', column: 'ssn' };
    const values = realValues([], {
      newKeysColumns: [{ ...ssn, values: 'masked' }],
    });
    const scan = [column('ssn', 'masked')];
    expect(stillOpen({ ...subject, scan, values }, picture('nothing'))).toEqual(
      []
    );
  });
});
