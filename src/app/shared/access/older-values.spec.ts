import { column } from 'src/app/adf-data-masking/dm-testing';
import {
  AccessSettings,
  MaskingMode,
  MaskingOverview,
} from 'src/app/adf-data-masking/data-masking.types';
import { OlderFacts, olderPatch, olderValues } from './older-values';

const role = (over: object = {}) => ({
  roleId: 7,
  name: 'Read',
  enabled: false,
  scope: 'except_restricted' as const,
  ...over,
});
const facts = (
  mode: MaskingMode,
  roles: object[] = [],
  features = ['role_enforce']
): OlderFacts => ({
  overview: {
    mode,
    features,
    scan: { status: 'idle', columns: 2 },
    counts: { masked: 2, review: 0, clear: 0 },
    you: { canGrant: true, seesRealValues: false },
  } as MaskingOverview,
  access: {
    ai: 'masked',
    admins: { mode: 'none', grants: [], available: [] },
    roles,
  } as unknown as AccessSettings,
  sources: {
    keys: [
      {
        id: 1,
        name: 'Portal',
        apiKey: 'x',
        active: true,
        roleId: 7,
        lastUsedAt: null,
        calls: null,
        usageKnown: false,
      },
    ],
    roles: [
      {
        id: 7,
        name: 'Read',
        active: true,
        rows: [
          {
            service: 'crm',
            component: '_table/users',
            verbMask: 1,
            requestorMask: 1,
            filtered: false,
          },
        ],
      },
    ],
    people: [],
    admins: [{ id: 1, name: 'Ada', active: true, roleIds: [] }],
    agents: [],
    servers: [],
  },
  columns: [
    column(),
    column({
      id: 'crm.users.email',
      column: 'email',
      class: 'email',
      tier: 'identity',
    }),
    column({ id: 'crm.other.ssn', table: 'other' }),
  ],
});
const keyOf = (f: OlderFacts) => {
  const key = olderValues(f).callers.find(c => c.kind === 'key')!;
  return [
    key.values,
    key.reads.map(({ table, columns }) => [
      table,
      columns.map(({ name, gets }) => `${name} ${gets}`),
    ]),
  ];
};

describe('a server that does not list its callers', () => {
  it('has one answer for all while nothing is covered', () => {
    for (const mode of ['off', 'preview'] as const) {
      expect(keyOf(facts(mode))).toEqual([
        'real',
        [['users', ['ssn real', 'email real']]],
      ]);
    }
    expect(olderValues(facts('off')).newKeys).toBe('real');
  });

  it('follows the role once masking is on', () => {
    expect(keyOf(facts('on'))[0]).toBe('masked');
    expect(keyOf(facts('on', [role({ enabled: true })]))).toEqual([
      'real',
      [['users', ['ssn masked', 'email real']]],
    ]);
    expect(
      keyOf(facts('on', [role({ enabled: true, scope: 'all' })]))[1]
    ).toEqual([['users', ['ssn real', 'email real']]]);
  });

  it('knows a role that is covered by itself', () => {
    expect(keyOf(facts('off', [role({ enforce: true })]))[0]).toBe('masked');
  });

  it('can only be set where the server keeps it by role', () => {
    expect(olderValues(facts('off')).canSet).toBe(true);
    expect(olderValues(facts('off', [], [])).canSet).toBe(false);
  });

  it('sends the change for the role, and remembers what was', () => {
    const f = facts('off');
    const { patch, previous } = olderPatch(
      [{ kind: 'key', id: '1', values: 'masked' }],
      f,
      olderValues(f).callers
    );
    expect(patch.roles).toEqual([
      expect.objectContaining({ roleId: 7, enabled: false, enforce: true }),
    ]);
    expect(previous).toEqual({
      access: {
        roles: [
          expect.objectContaining({
            roleId: 7,
            enabled: false,
            enforce: false,
          }),
        ],
      },
    });
  });
});
