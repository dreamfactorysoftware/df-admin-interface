import { Caller } from 'src/app/shared/access/access.types';
import { personalText } from './df-mcp-personal.component';
import { McpRole } from './mcp-access-api.service';
import { identitiesOf, identityLabel } from './mcp-context.service';

const role = (id: number, extra: Partial<McpRole> = {}): McpRole => ({
  id,
  name: `role ${id}`,
  isActive: true,
  rows: [{ id: 1, serviceId: 9, component: '*', verbMask: 1 }],
  ...extra,
});
const key = (roleId: number, extra: object = {}) =>
  ({
    keyId: 5,
    name: 'Portal',
    roleId,
    active: true,
    apiKey: 'k3y',
    ...extra,
  }) as unknown as Caller;

describe('identitiesOf', () => {
  const list = (roles: McpRole[], callers: Caller[], required = true) =>
    identitiesOf(9, required, roles, callers, new Map([[9, 'agent']]));

  it('offers a role with its key, and a role without one by name', () => {
    const found = list([role(1), role(2)], [key(1)]);
    expect(found.map(identityLabel).sort()).toEqual([
      'Portal, as role 1',
      'role 2',
    ]);
  });

  it('leaves out who cannot connect: inactive, or without the server', () => {
    const closed = role(3, { rows: [] });
    expect(list([role(1, { isActive: false }), closed], [])).toEqual([]);
    expect(list([closed], [], false)).toHaveLength(1);
  });

  it('does not use a key that is off', () => {
    const [off] = list([role(1)], [key(1, { active: false })]);
    expect(off).toMatchObject({ apiKey: '', stopped: true, keyId: 5 });
    expect(identityLabel(off)).toBe('Portal, as role 1 (stopped)');
    // Another key of the same role runs: nothing has to be started.
    const both = [key(1, { active: false }), key(1, { keyId: 6 })];
    expect(list([role(1)], both).map(i => i.keyId)).toEqual([6]);
  });

  it('has the name of a key that ends by itself, and when it ends', () => {
    const ends = new Date();
    const ending = new Map([['agent:1', { name: 'Helper', ends }]]);
    const [found] = identitiesOf(
      9,
      true,
      [role(1)],
      [key(1, { name: 'Helper', agentId: 1 })],
      new Map([[9, 'agent']]),
      ending
    );
    expect(found).toMatchObject({ keyName: 'Helper', ends });
    expect(list([role(1)], [key(1)])[0]).not.toHaveProperty('ends');
  });

  it('says a name once when key and role share it', () => {
    const [same] = list([role(1)], [key(1, { name: 'role 1' })]);
    expect(identityLabel(same)).toBe('role 1');
  });
});

describe('personalText', () => {
  const table = (name: string) => ({
    api: 'claims',
    table: name,
    columns: ['email'],
  });

  it('names the columns of a single table', () => {
    expect(personalText([table('members')], false, false)).toBe(
      'members holds personal data (email). The client gets the real values.'
    );
  });

  it('says that it is covered, or only that it is there', () => {
    const two = [table('a'), table('b')];
    expect(personalText(two, true, true)).toBe(
      'The client gets the personal data in claims.a and claims.b covered.'
    );
    expect(personalText(two, null, false)).toBe('a and b hold personal data.');
    expect(personalText([], false, false)).toBe('');
  });
});
