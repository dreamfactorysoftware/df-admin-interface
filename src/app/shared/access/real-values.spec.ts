import { reads, realValues, valuesCaller } from './real-values.fixture';
import {
  NOTHING_MASKS,
  Who,
  callerOf,
  columnsFor,
  inRow,
  maskedFor,
  movesWith,
  ruleFor,
} from './real-values';
import { readersAt, sightOf } from './values-state';

const NAME = { name: 'name', tier: 'identity', class: 'person_name' };
const SSN = { name: 'ssn', tier: 'restricted', class: 'national_id' };

const members = (ssn: 'real' | 'masked', name = ssn) =>
  reads('claims', 'members', { ssn, name });
const web = valuesCaller('key', 1, {
  name: 'Web',
  roleId: 5,
  reads: [members('real')],
});
const batch = valuesCaller('key', 2, {
  name: 'Batch',
  roleId: 6,
  values: 'masked',
  reads: [members('masked')],
});
const agent = valuesCaller('agent', 'mcp:9:key:1', {
  name: 'Agent, key Web',
  roleId: 5,
  values: 'masked',
  reads: [members('masked')],
});
const admins = valuesCaller('admins', 'admins', { reads: [members('real')] });
const values = realValues([web, batch, agent, admins], { setRoles: [5, 6] });

describe('who gets real values', () => {
  it('finds the caller somebody asks about', () => {
    const name = (who: Who) => callerOf(values, who)?.name;
    expect(name({ key: 2 })).toBe('Batch');
    expect(name({ agent: 'mcp:9:key:1' })).toBe('Agent, key Web');
    expect(name({ role: 5 })).toBe('Web');
    expect(name({ role: 5, ai: true })).toBe('Agent, key Web');
    expect(name({ admin: null })).toBe('admins admins');
    expect(name({ key: 9 })).toBeUndefined();
  });

  it('says per column what the server said', () => {
    const some = realValues([
      { ...web, reads: [members('masked', 'real')], exceptRestricted: true },
    ]);
    const got = columnsFor(some, { key: 1 }, 'claims', 'members', [NAME, SSN]);
    expect(Object.fromEntries(got)).toEqual({ name: 'real', ssn: 'masked' });
    const sight = (from: typeof values | null, who: Who) =>
      sightOf(from, who, 'claims', 'members', [NAME, SSN]);
    expect(sight(some, { key: 1 })).toBe('partly');
    expect(sight(values, { key: 1 })).toBe('clear');
    expect(sight(values, { key: 2 })).toBe('masked');
    expect(sight(null, { key: 1 })).toBe('unknown');
    expect(sightOf(values, { key: 1 }, 'claims', 'x', [])).toBe('none');
  });

  it('goes by the caller for a table it cannot read yet', () => {
    const got = (who: Who) =>
      sightOf(values, who, 'claims', 'new', [NAME, SSN]);
    expect(got({ key: 1 })).toBe('clear');
    expect(got({ key: 2 })).toBe('masked');
  });

  it('promises no mask for a column that no scan has seen', () => {
    const column = [{ name: 'email', byName: true }];
    const got = (key: number) =>
      sightOf(values, { key }, 'claims', 'new', column);
    expect(got(1)).toBe('clear');
    expect(got(2)).toBe('unknown');
  });

  it('gives a role without settings what new keys get', () => {
    expect(ruleFor(values, { role: 7 })?.values).toBe('real');
    expect(
      ruleFor(realValues([], { newKeys: 'masked' }), { role: 7 })?.values
    ).toBe('masked');
    // Something is set, and no caller stands for it.
    expect(ruleFor(realValues([], { setRoles: [7] }), { role: 7 })).toBeNull();
    expect(ruleFor(realValues([], { setRoles: null }), { role: 7 })).toBeNull();
  });

  it('knows an administrator who gets real values alone', () => {
    const one = realValues([
      {
        ...admins,
        values: 'masked',
        peopleReal: [{ name: 'Dora', until: null }],
      },
    ]);
    expect(maskedFor(one, { admin: 'Dora' })).toBe(false);
    expect(maskedFor(one, { admin: 'Eve' })).toBe(true);
    expect(maskedFor(null, { admin: 'Eve' })).toBeNull();
    expect(maskedFor(NOTHING_MASKS, { key: 3 })).toBe(false);
  });

  it('counts readers of an API, and columns that go out as they are', () => {
    const at = readersAt(values, 'claims');
    expect(at.all.map(({ name }) => name)).toEqual([
      'Web',
      'Batch',
      'Agent, key Web',
    ]);
    expect(at.real.map(({ name }) => name)).toEqual(['Web']);
    expect(at.columns).toBe(2);
    expect(readersAt(values, 'other').all).toEqual([]);
  });

  it('names those who move along, not all with the role', () => {
    const key = { ...web, sharedWith: ['Agent, key Web', 'Portal'] };
    const portal = { ...web, id: '3', name: 'Portal' };
    // The agent is covered already, so nothing changes for it.
    const now = realValues([key, agent, portal]);
    expect(movesWith(now, key)).toEqual(['Portal']);
    const masked = { ...key, values: 'masked' as const };
    const all = realValues([
      masked,
      agent,
      { ...portal, values: 'masked' as const },
    ]);
    expect(movesWith(all, masked)).toHaveLength(2);
    expect(movesWith(all, masked, 'real')).toEqual(['Portal']);
    // One column of the keys goes out as it is, none of the agent's.
    const exceptions = [
      {
        service: 'claims',
        table: 'members',
        column: 'name',
        class: 'person_name',
        values: 'real' as const,
        forLink: false,
      },
    ];
    const but = { ...masked, exceptions };
    expect(
      movesWith(
        realValues([
          but,
          agent,
          { ...portal, values: 'masked' as const, exceptions },
        ]),
        but
      )
    ).toEqual(['Portal']);
  });

  it('keeps names with a comma apart', () => {
    expect(inRow(['Web', 'Batch'])).toBe('Web, Batch');
    expect(inRow(['Web', 'Agent, key Web'])).toBe('Web; Agent, key Web');
  });
});
