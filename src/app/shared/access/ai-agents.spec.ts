import { AgentKey, agentOf, aiAgents, offeredBy, opensFor } from './ai-agents';
import { FOR_AGENT, isForAgent } from './agent-mark';

const key = (id: number, over: Partial<AgentKey> = {}): AgentKey => ({
  id,
  name: `Key ${id}`,
  roleId: id,
  active: true,
  servers: [],
  ...over,
});
const server = {
  id: 5,
  name: 'data_agent',
  label: 'Data agent',
  active: true,
  exposed: null,
};

const MADE = new Date('2026-03-01');

describe('AI agents', () => {
  const agents = aiAgents(
    [server],
    [
      key(1),
      key(2, { description: FOR_AGENT }),
      key(3, { servers: [5] }),
      key(4, { servers: [5], description: FOR_AGENT, createdAt: MADE }),
    ],
    [{ id: 7, name: 'reporter', roleId: 1, active: false }]
  );

  it('are servers, keys made for one, and the list', () => {
    expect(agents.map(({ id }) => id)).toEqual([
      'server:5',
      'key:2',
      'record:7',
    ]);
    expect(agents[0]).toMatchObject({
      name: 'Data agent',
      keyIds: [3, 4],
      ownKeys: [{ id: 4, since: MADE }],
      exposed: null,
      path: '/ai/mcp/5',
    });
  });

  it('are found by a call', () => {
    const none = {
      tool: null,
      agent: null,
      appId: null,
      at: new Date('2026-04-01'),
    };
    const by = (over: object) => agentOf(agents, { ...none, ...over })?.id;
    expect(by({ tool: { server: 'data_agent' }, appId: 1 })).toBe('server:5');
    expect(by({ agent: 'reporter' })).toBe('record:7');
    expect(by({ appId: 2 })).toBe('key:2');
    expect(by({ appId: 4 })).toBe('server:5');
    // Another key had the number then.
    expect(by({ appId: 4, at: new Date('2026-02-01') })).toBeUndefined();
    // A key that an app uses as well is no agent.
    expect(by({ appId: 3 })).toBeUndefined();
    expect(by({})).toBeUndefined();
  });

  it('know a key by what is written on it', () => {
    expect(isForAgent('Used by the AI assistant of sales')).toBe(true);
    expect(isForAgent('Mail agent')).toBe(false);
    expect(isForAgent(null)).toBe(false);
  });

  it('offer nothing without a list, unless every API was meant', () => {
    const none = { exposedServices: [] };
    expect(offeredBy({ ...none, scopeTools: null })).toEqual([]);
    expect(offeredBy({ ...none, scopeTools: true })).toEqual([]);
    expect(offeredBy({ ...none, scopeTools: false })).toBeNull();
    // Without the setting.
    expect(offeredBy(none)).toBeNull();
    const list = { exposedServices: ['crm'], scopeTools: false };
    expect(offeredBy(list)).toEqual(['crm']);
  });

  it('come in with keys of the APIs only where the server allows it', () => {
    const exposedServices = ['crm'];
    expect(opensFor({ exposedServices })).toEqual(['crm']);
    expect(opensFor({ exposedServices, requireRoleAccess: true })).toEqual([]);
  });
});
