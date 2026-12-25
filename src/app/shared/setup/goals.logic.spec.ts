import {
  LaterChoices,
  deriveGoals,
  finishedBetween,
  needsByPath,
  newByPath,
  nextFor,
} from './goals.logic';
import { MaskingFact, SetupFacts, deriveSetup } from './setup.logic';
import { GoalId, StepId } from './setup.types';

const NOW = Date.parse('2026-12-25T12:00:00Z');
const KEYS = '/api-connections/api-keys';
const MASKING = '/api-security/data-masking';

const facts = (over: Partial<SetupFacts> = {}): SetupFacts => ({
  services: [
    { id: 11, name: 'claims', label: 'Claims', type: 'pgsql', createdById: 1 },
    { id: 12, name: 'score', label: 'Score', type: 'nodejs', createdById: 1 },
  ],
  groups: { pgsql: 'Database', nodejs: 'Script', ldap: 'LDAP' },
  roles: [],
  apps: [],
  usage: [],
  limits: [],
  masking: { mode: 'off', services: { claims: { scanned: false, masked: 0 } } },
  baselines: [{ adopted: false }],
  mcp: [],
  admins: 1,
  catalog: 0,
  channels: [],
  scripts: 0,
  tasks: 0,
  aauth: { enabled: false },
  agentCalls: 0,
  locked: [],
  ...over,
});
/** "web" may read the members of claims, and nothing else. */
const WEB: Partial<SetupFacts> = {
  roles: [
    {
      id: 5,
      roleServiceAccessByRoleId: [
        { serviceId: 11, verbMask: 1, component: '_table/members/*' },
      ],
    },
  ],
  apps: [{ id: 9, name: 'web', roleId: 5 }],
};
const masking = (mode: string, table = 'members'): MaskingFact => ({
  mode,
  services: {
    claims: { scanned: true, masked: 2, tables: [{ name: table, masked: 2 }] },
  },
});

const none = new Set<string>();
const derive = (
  over: Partial<SetupFacts> = {},
  later: LaterChoices = {},
  dismissed: ReadonlySet<string> = none
) => {
  const all = facts(over);
  const state = deriveSetup(all, dismissed);
  return {
    facts: all,
    state,
    goals: deriveGoals(state, all, dismissed, later, NOW),
  };
};
const goal = (id: GoalId, ...args: Parameters<typeof derive>) =>
  derive(...args).goals.goals.find(g => g.id === id);
const step = (id: StepId, ...args: Parameters<typeof derive>) =>
  derive(...args)
    .goals.goals.flatMap(g => g.steps)
    .find(s => s.id === id);

describe('deriveGoals', () => {
  it('has four goals of three or four steps', () => {
    const { goals, current, next } = derive({
      ...WEB,
      masking: masking('off'),
    }).goals;
    expect(goals.map(g => [g.id, g.steps.length])).toEqual([
      ['live', 3],
      ['protected', 4],
      ['agents', 3],
      ['team', 3],
    ]);
    // Personal data that a key reads now goes before a first call.
    expect(current?.id).toBe('protected');
    expect(next).toMatchObject({ id: 'mask', count: 2, urgent: true });
  });

  it('goes on with the first goal that is not finished', () => {
    const { current, next } = derive().goals;
    expect(current?.id).toBe('live');
    expect(next).toMatchObject({
      id: 'access',
      api: 'Claims',
      link: {
        path: '/api-connections/api-types/database/11',
        query: { access: 1 },
      },
    });
  });

  it('finishes Live with one API that somebody calls', () => {
    const usage = [
      { name: 'web', topServices: [{ service: 'claims', requests: 3 }] },
    ];
    expect(goal('live', { ...WEB, usage })).toMatchObject({
      done: 3,
      finished: true,
    });
  });

  it('asks for a limit where a key can call, and only there', () => {
    expect(step('limit', WEB)).toMatchObject({ done: false, api: 'Claims' });
    const limits = [{ type: 'instance.service', serviceId: 11 }];
    expect(step('limit', { ...WEB, limits })?.done).toBe(true);
    const other = [{ type: 'instance.service', serviceId: 12 }];
    expect(step('limit', { ...WEB, limits: other })?.done).toBe(false);
  });

  it('looks for personal data first and masks what it finds', () => {
    expect(step('scan')).toMatchObject({ done: false, api: 'Claims' });
    expect(step('mask')).toBeUndefined();
    expect(step('scan', { masking: masking('off') })?.done).toBe(true);
    expect(step('mask', { masking: masking('preview') })).toMatchObject({
      done: false,
      count: 2,
    });
    expect(step('mask', { masking: masking('on') })?.done).toBe(true);
    const unsure: MaskingFact = {
      mode: 'on',
      services: { claims: { scanned: true, masked: 0, review: 3 } },
    };
    expect(step('scan', { masking: unsure })).toMatchObject({
      done: false,
      count: 3,
      link: { path: MASKING, query: { service: 'claims', filter: 'review' } },
    });
  });

  it('is only urgent when a key reaches the table', () => {
    const at = (table: string) =>
      step('mask', { ...WEB, masking: masking('off', table) })?.urgent;
    expect(at('members')).toBe(true);
    expect(at('vault')).toBe(false);
  });

  it('leaves out what this license and this person cannot do', () => {
    expect(
      goal('protected', { locked: ['limit', 'mask', 'baseline'] })
    ).toBeUndefined();
    expect(
      goal('team', { admins: null, channels: null })?.steps.map(s => s.id)
    ).toEqual(['sso']);
    expect(step('agentCall', { agentCalls: null })).toBeUndefined();
  });

  it('puts a step away until its time, and does not count it', () => {
    const week = { admin: NOW + 1000 };
    expect(goal('team', {}, week)?.steps.map(s => s.id)).toEqual([
      'alert',
      'sso',
    ]);
    expect(derive({}, week).goals.away).toMatchObject([
      { id: 'admin', until: NOW + 1000 },
    ]);
    expect(goal('team', {}, { admin: NOW - 1 })?.steps).toHaveLength(3);
  });

  it('calls a goal finished without what will never be done, not without what comes back', () => {
    const done: Partial<SetupFacts> = { admins: 2 };
    const never: LaterChoices = { alert: 'never', sso: 'never' };
    expect(goal('team', done, never)?.finished).toBe(true);
    expect(goal('team', done, { ...never, sso: NOW + 1 })).toBeUndefined();
    expect(goal('team', {}, { ...never, admin: 'never' })).toBeUndefined();
  });

  it('keeps honoring "not needed" for everyone and for one API', () => {
    const marks = new Set(['sso', 'limit']);
    const { goals } = derive(WEB, {}, marks);
    expect(goals.away.map(s => [s.id, s.until])).toEqual([
      ['limit', 'everyone'],
      ['sso', 'everyone'],
    ]);
    expect(step('limit', WEB, {}, new Set(['limit:claims']))?.api).not.toBe(
      'Claims'
    );
  });
});

describe('after a finished step', () => {
  const limited = {
    ...WEB,
    limits: [{ type: 'instance.service', serviceId: 11 }],
  };

  it('names the step and the API, and what helps next there', () => {
    const after = derive(limited);
    expect(finishedBetween(derive(WEB), after)).toEqual({
      id: 'limit',
      apiId: 11,
      api: 'Claims',
    });
    const [row] = after.state.rows;
    expect(nextFor(row, () => false)).toMatchObject({ id: 'scan' });
    expect(nextFor(row, id => id === 'scan')).toMatchObject({ id: 'mcp' });
  });

  it('sees steps of the whole instance too', () => {
    expect(finishedBetween(derive(), derive({ admins: 2 }))).toEqual({
      id: 'admin',
    });
    expect(finishedBetween(derive(), derive())).toBeUndefined();
  });

  it('does not take a new API for a finished step', () => {
    const before = derive({ services: [] });
    expect(finishedBetween(before, derive(limited))).toBeUndefined();
  });
});

describe('marks in the navigation', () => {
  const needs = (over: Partial<SetupFacts>, dismissed = none) => {
    const { state, facts: all } = derive(over, {}, dismissed);
    return Object.fromEntries(needsByPath(state, all, dismissed, NOW));
  };
  const refusedAt = (lastDeniedAt: string) => [
    { subjectId: 9, name: 'web', lastDeniedAt },
  ];

  it('needs nobody on a new or quiet instance', () => {
    expect(needs({ services: [] })).toEqual({});
    expect(needs({})).toEqual({});
    expect(needs({ masking: masking('off') })).toEqual({});
  });

  it('counts personal data that a key can read as it is', () => {
    expect(needs({ ...WEB, masking: masking('preview') })).toEqual({
      [MASKING]: 2,
    });
    expect(needs({ ...WEB, masking: masking('on') })).toEqual({});
    expect(
      needs({ ...WEB, masking: masking('off') }, new Set(['mask']))
    ).toEqual({});
  });

  it('counts a refused key until it or its role is edited, or a week', () => {
    const usage = refusedAt('2026-12-25 09:00:00');
    expect(needs({ ...WEB, usage })).toEqual({ [KEYS]: 1 });
    const edited = '2026-12-25T10:00:00.000000Z';
    const apps = [{ ...WEB.apps![0], lastModifiedDate: edited }];
    expect(needs({ ...WEB, apps, usage })).toEqual({});
    const roles = [{ ...WEB.roles![0], lastModifiedDate: edited }];
    expect(needs({ ...WEB, roles, usage })).toEqual({});
    expect(needs({ ...WEB, usage: refusedAt('2026-12-10 09:00:00') })).toEqual(
      {}
    );
  });

  it('shows what is available and unused, and nothing before the first API', () => {
    const paths = (over: Partial<SetupFacts>, away: StepId[] = []) => [
      ...newByPath(derive(over).state, id => away.includes(id)).keys(),
    ];
    expect(paths({ services: [] })).toEqual([]);
    expect(paths(WEB)).toEqual(
      expect.arrayContaining([
        '/api-security/rate-limiting',
        MASKING,
        '/alerts',
      ])
    );
    expect(paths(WEB)).not.toContain(KEYS);
    expect(paths(WEB, ['alert'])).not.toContain('/alerts');
    // One of two APIs has a limit, so limits are in use.
    const limits = [{ type: 'instance.service', serviceId: 12 }];
    expect(paths({ ...WEB, limits })).not.toContain(
      '/api-security/rate-limiting'
    );
  });
});
