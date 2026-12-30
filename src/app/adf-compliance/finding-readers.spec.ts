import { ReadersChoice, findingReadersOf } from './finding-readers';

const reader = (kind: string, id: string, name: string, over = {}) => ({
  kind,
  id,
  name,
  people: [],
  shared_with: [],
  reads: 8,
  not_known: 87,
  tables: [
    {
      service: 'crm',
      table: 'people',
      columns: [{ name: 'ssn', class: 'national_id' }],
      filter: { app_id: 4 },
      not_known_filter: null,
    },
  ],
  ...over,
});
const answer = (over = {}) =>
  findingReadersOf(
    JSON.stringify({
      readers: [
        reader('key', '4', 'Portal', { shared_with: ['Bot', 'Old app'] }),
        reader('agent', 'mcp:1:key:4', 'Bot', { reads: null, not_known: null }),
      ],
      new_keys: 'real',
      still_open: null,
      calls_days: 30,
      calls_since: { fields: '2026-12-26T01:22:00Z' },
      version: 'v1',
      ...over,
    })
  );

describe('The readers of a finding', () => {
  it('reads them with their calls, and no number where none is known', () => {
    const { readers, since } = answer();
    expect(readers[0]).toMatchObject({ reads: 8, notKnown: 87 });
    expect(readers[0].tables[0].filter).toEqual({ app_id: 4 });
    expect(readers[1].reads).toBeNull();
    expect(since?.toISOString()).toBe('2026-12-26T01:22:00.000Z');
  });

  it('starts with today, and masks only what changes no app', () => {
    const choice = new ReadersChoice(
      answer({
        readers: [
          reader('key', '4', 'Portal'),
          reader('admins', 'admins', 'Administrators', {
            shared_with: ['AI as admin'],
          }),
          reader('agent_as_admin', 'admins', 'AI as admin'),
        ],
      })
    );
    expect(choice.affected).toEqual([]);
    expect(choice.left).toEqual(['Portal', 'Administrators']);
    expect(choice.request).toEqual({
      changes: [{ kind: 'agent_as_admin', id: 'admins', values: 'masked' }],
      newKeys: 'masked',
      version: 'v1',
    });
  });

  it('settles all of them with one request, and names whom it affects', () => {
    const choice = new ReadersChoice(answer());
    choice.found.readers.forEach(r => choice.set(r, 'masked'));
    expect(choice.affected).toEqual(['Portal', 'Old app', 'Bot']);
    expect(choice.request).toEqual({
      changes: [
        { kind: 'key', id: '4', values: 'masked' },
        { kind: 'agent', id: 'mcp:1:key:4', values: 'masked' },
      ],
      newKeys: 'masked',
      version: 'v1',
    });
  });

  it('leaves alone who stays real, and names them as still open', () => {
    const choice = new ReadersChoice(answer());
    choice.newKeys = 'real';
    expect(choice.left).toEqual(['Portal', 'Bot']);
    expect(choice.keysLeft).toBe(true);
    expect(choice.request).toBeNull();
  });

  it('an agent gets no more than its key', () => {
    const choice = new ReadersChoice(answer());
    const [portal, bot] = choice.found.readers;
    choice.set(portal, 'masked');
    expect(choice.follows(bot)).toBe(true);
    expect(choice.left).toEqual([]);
    choice.set(portal, 'real');
    expect(choice.left).toEqual(['Portal', 'Bot']);
    expect(choice.also(portal)).toEqual(['Old app']);
  });

  it('says what the check says afterwards', () => {
    expect(answer().stillOpen).toBeNull();
    expect(
      answer({ still_open: { code: 'x', detail: 'No super admin.' } }).stillOpen
    ).toBe('No super admin.');
  });

  it('new keys are asked about only where they get real values', () => {
    expect(new ReadersChoice(answer({ new_keys: 'masked' })).asksNewKeys).toBe(
      false
    );
    expect(new ReadersChoice(answer(), true).asksNewKeys).toBe(false);
  });
});
