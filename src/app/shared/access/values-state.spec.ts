import { reads, realValues, valuesCaller } from './real-values.fixture';
import type { Gets, RealValues } from './real-values';
import {
  adminsGet,
  newKeyGets,
  newKeysBut,
  otherwise,
  reachedBy,
  sightOf,
  stateLink,
  stateOf,
  stateOfAll,
  stateSaid,
  toCheckIn,
  toCheckOf,
  valuesSaid,
} from './values-state';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const en = require('src/assets/i18n/en.json');

const words = (key: string, params: Record<string, unknown> = {}): string =>
  (
    key.split('.').reduce((at, part) => at[part], en) as unknown as string
  ).replace(/{{(\w+)}}/g, (_, name) => `${params[name]}`);

const key = (id: number, name: string, columns: Record<string, Gets>) =>
  valuesCaller('key', id, { name, reads: [reads('crm', 'users', columns)] });
const admins = (columns: Record<string, Gets>, over = {}) =>
  valuesCaller('admins', 'admins', {
    reads: [reads('crm', 'users', columns)],
    ...over,
  });
const ai = (columns: Record<string, Gets>) =>
  valuesCaller('agent_as_admin', 'admins', {
    reads: [reads('crm', 'users', columns)],
  });
const said = (values: RealValues, service?: string) =>
  valuesSaid(values, words, service);

describe('valuesSaid', () => {
  it('begins with the keys, administrators come after them', () => {
    const callers = [
      admins({ ssn: 'real' }),
      key(1, 'Web', { ssn: 'masked', name: 'masked' }),
    ];
    expect(said(realValues(callers, { newKeys: 'masked' }))).toBe(
      'Covered for every key. Administrators see real values.'
    );
    // The next one would get real values.
    expect(said(realValues(callers))).toMatch(/^Covered for every key so far/);
  });

  it('names everybody who gets real values', () => {
    const callers = [
      key(1, 'Batch', { ssn: 'real', name: 'real' }),
      key(2, 'Web', { ssn: 'masked' }),
      key(3, 'Desk', { ssn: 'real' }),
    ];
    expect(said(realValues(callers))).toBe('Real values for Batch, Desk.');
    expect(stateOfAll(realValues(callers), 'other').state).toBe('none');
    const many = [1, 2, 3, 4].map(id => key(id, `K${id}`, { ssn: 'real' }));
    expect(said(realValues(many))).toBe('Real values for K1, K2 and 2 more.');
  });

  it('never says real values of undecided columns alone', () => {
    const wait = { service: 'crm', table: 'notes', column: 'text' };
    const web = { ...key(1, 'Web', { ssn: 'masked' }), waiting: [wait] };
    expect(said(realValues([web], { newKeys: 'masked' }))).toBe(
      'Covered for every key, 1 to check.'
    );
    expect(stateOfAll(realValues([web]), 'shop').check).toEqual([]);
    // The same column in both lists is one, and undecided.
    const both = {
      ...web,
      waiting: [{ ...wait, table: 'users' }],
      reads: [reads('crm', 'users', { text: 'real' })],
    };
    expect(stateOf(both)).toMatchObject({ state: 'check', real: [] });
    expect(stateOf(both).check).toHaveLength(1);
  });

  it('does not say every key while new ones get a column as stored', () => {
    const column = { service: 'crm', table: 'users', column: 'ssn' };
    const values = realValues([key(1, 'Web', { ssn: 'masked' })], {
      newKeys: 'masked',
      newKeysColumns: [{ ...column, values: 'real' }],
    });
    expect(said(values)).toMatch(/so far/);
    expect(said(values, 'shop')).not.toMatch(/so far/);
  });

  it('says what administrators do not see', () => {
    const but = { ssn: 'masked', name: 'real' } as const;
    const masked = { newKeys: 'masked' } as const;
    expect(said(realValues([admins(but)], masked))).toBe(
      'No key reads personal data. New ones get it covered. Administrators see real values, except ssn.'
    );
    expect(said(realValues([admins(but), ai(but)], masked))).toContain(
      'Administrators and AI signed in as one see real values, except ssn.'
    );
    expect(
      said(realValues([admins(but), ai({ ssn: 'masked' })], masked))
    ).toContain('Administrators see real values, except ssn.');
    expect(said(realValues([admins({ ssn: 'masked' })], masked))).toContain(
      'Administrators get covered values.'
    );
    const one = admins(
      { ssn: 'masked' },
      { peopleReal: [{ name: 'Dora', until: null }] }
    );
    expect(said(realValues([one]))).toContain(
      'Of the administrators, real values only for Dora.'
    );
  });

  it('speaks of one API where it is asked for one', () => {
    const values = realValues([
      key(1, 'Batch', { ssn: 'real' }),
      valuesCaller('key', 2, {
        name: 'Shop',
        reads: [reads('shop', 'orders', { mail: 'masked' })],
      }),
    ]);
    expect(said(values, 'shop')).toBe('Covered for every key so far.');
  });
});

describe('one column for new keys', () => {
  const email = { service: 'crm', table: 'users', column: 'email' };
  const values = realValues([], {
    newKeys: 'real',
    newKeysColumns: [{ ...email, values: 'masked' }],
  });

  it('comes otherwise than the rest', () => {
    expect(newKeyGets(values, email)).toBe('masked');
    expect(newKeyGets(values, { ...email, column: 'ssn' })).toBe('real');
    expect(newKeysBut(values)).toBe('email');
  });

  it('is not named when it is like the rest', () => {
    expect(newKeysBut({ ...values, newKeys: 'masked' })).toBe('');
  });
});

describe('what a caller gets otherwise than its side says', () => {
  it('names what is held back, too', () => {
    expect(otherwise(key(1, 'Web', { ssn: 'real', note: 'held' }))).toEqual({
      columns: ['note'],
      only: false,
    });
    expect(otherwise(key(1, 'Web', { ssn: 'masked', note: 'held' }))).toEqual({
      columns: [],
      only: false,
    });
  });
});

describe('the state of one caller', () => {
  const wait = { service: 'crm', table: 'users', column: 'user_id' };
  const web = (columns: Record<string, Gets>, waiting = [wait]) => ({
    ...key(1, 'Web', columns),
    waiting,
  });
  const say = (caller: ReturnType<typeof web>) =>
    stateSaid(stateOf(caller), words);

  it('is one of three, in the same words everywhere', () => {
    expect(say(web({ ssn: 'real' }))).toBe('Real values');
    expect(say(web({ ssn: 'masked' }))).toBe('Covered, 1 to check');
    expect(say(web({ ssn: 'masked' }, []))).toBe('Covered');
    expect(say(web({}))).toBe('1 to check');
    expect(say({ ...web({ ssn: 'real' }), active: false })).toBe(
      'No personal data'
    );
  });

  it('says the same of one table', () => {
    const columns = [
      { name: 'ssn', class: 'national_id', tier: null },
      { name: 'user_id', class: null, tier: null, waits: true },
    ];
    const at = (caller: ReturnType<typeof web>) => {
      const values = realValues([caller]);
      const args = [values, { key: 1 }, 'crm', 'users', columns] as const;
      return [
        sightOf(...(args as unknown as Parameters<typeof sightOf>)),
        toCheckOf(...(args as unknown as Parameters<typeof toCheckOf>)),
      ];
    };
    expect(at(web({ ssn: 'masked' }))).toEqual(['check', ['user_id']]);
    expect(at(web({ ssn: 'real' }))).toEqual(['clear', ['user_id']]);
    expect(at(web({ ssn: 'masked' }, []))).toEqual(['masked', []]);
  });

  it('leads to exactly its columns', () => {
    expect(stateLink('check', 'crm', web({}))).toEqual({
      path: '/api-security/data-masking',
      query: { filter: 'check', service: 'crm', caller: 'key:1' },
    });
  });
});

describe('what is to check', () => {
  const ref = (table: string, column: string) => ({
    service: 'claims',
    table,
    column,
  });
  const key = valuesCaller('key', 4, {
    name: 'Dashboard',
    waiting: [ref('claims', 'note'), ref('claims', 'born')],
  });
  const agent = valuesCaller('agent', 'mcp:1', {
    name: 'Helper',
    waiting: [ref('claims', 'note')],
  });
  const admins = valuesCaller('admins', 'admins', {
    waiting: [ref('vault', 'member_id')],
  });
  const all = [
    ref('claims', 'note'),
    ref('claims', 'born'),
    ref('vault', 'member_id'),
  ];

  it('counts first what reaches somebody, once each, and the rest apart', () => {
    const { now, later } = toCheckIn(realValues([key, agent, admins]), all);
    expect(now.map(({ column }) => column)).toEqual(['note', 'born']);
    // Administrators alone do not make it urgent.
    expect(later).toEqual([ref('vault', 'member_id')]);
  });

  it('is the number beside the keys', () => {
    const values = realValues([key, agent, admins]);
    expect(toCheckIn(values).now).toEqual(stateOfAll(values).check);
  });

  it('answers for one table', () => {
    const values = realValues([key, agent, admins]);
    expect(toCheckIn(values, all, 'claims', 'vault')).toEqual({
      now: [],
      later: [ref('vault', 'member_id')],
    });
    expect(toCheckIn(values, all, 'other')).toEqual({ now: [], later: [] });
  });

  it('names whom a column reaches', () => {
    const values = realValues([key, agent, admins]);
    expect(reachedBy(values, ref('claims', 'note'))).toEqual([
      'Dashboard',
      'Helper',
    ]);
    expect(reachedBy(values, ref('vault', 'member_id'))).toEqual([]);
  });

  it('does not ask again what was given to a caller as it is stored', () => {
    const chosen = valuesCaller('key', 4, {
      waiting: key.waiting,
      exceptions: [{ ...ref('claims', 'note'), values: 'real' }] as never,
    });
    const { check, real } = stateOf(chosen);
    expect(check).toEqual([ref('claims', 'born')]);
    expect(real).toEqual([ref('claims', 'note')]);
  });
});

describe('what administrators get', () => {
  const holds = (gets: 'real' | 'masked') => [
    reads('claims', 'members', { ssn: gets }),
  ];
  const both = (own: 'real' | 'masked', ai: 'real' | 'masked') =>
    realValues([
      valuesCaller('admins', 'admins', { reads: holds(own) }),
      valuesCaller('agent_as_admin', 'agent_as_admin', { reads: holds(ai) }),
    ]);

  it('follows the setting, for them and for AI in their name', () => {
    expect(adminsGet(both('real', 'real'))?.who).toBe('both');
    expect(adminsGet(both('real', 'masked'))?.who).toBe('only');
    expect(adminsGet(both('masked', 'real'))?.who).toBe('ai');
    expect(adminsGet(both('masked', 'masked'))?.who).toBe('none');
  });

  it('has nothing to say of a table without personal data', () => {
    expect(adminsGet(both('real', 'masked'), 'claims', 'branch')).toBeNull();
    expect(adminsGet(both('real', 'masked'), 'claims', 'members')?.who).toBe(
      'only'
    );
  });

  it('covers nothing where nothing masks', () => {
    expect(adminsGet(realValues([], { present: false }))?.who).toBe('both');
  });
});
