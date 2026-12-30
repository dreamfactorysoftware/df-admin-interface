import { isForAgent } from './agent-mark';

/** What the settings of an MCP server say about who comes in. */
export interface ServerConfig {
  exposedServices?: string[] | null;
  requireRoleAccess?: boolean;
  allowApiKeyAuth?: boolean;
  /** Missing where a server has no such setting. */
  scopeTools?: boolean | null;
}

/** The APIs a server offers, null for every one. Without a list its setting
 *  says which of the two. */
export const offeredBy = (config?: ServerConfig): string[] | null =>
  config?.exposedServices?.length
    ? config.exposedServices
    : config && 'scopeTools' in config && config.scopeTools !== false
      ? []
      : null;

/** The APIs whose keys a server lets in as well; empty where only roles that
 *  name the server itself come in. */
export const opensFor = (config?: ServerConfig): string[] =>
  config?.requireRoleAccess || config?.allowApiKeyAuth === false
    ? []
    : (config?.exposedServices ?? []);

/** An MCP server, as far as it says who comes in through it. */
export interface AgentServer {
  id: number;
  name: string;
  label?: string | null;
  active: boolean;
  /** APIs it offers; null for every one. */
  exposed: string[] | null;
}

export interface AgentKey {
  id: number;
  name: string;
  description?: string | null;
  roleId: number | null;
  active: boolean;
  createdAt?: Date | null;
  /** The servers that let it in. */
  servers: number[];
}

export interface AgentRecord {
  id: number;
  name: string;
  roleId: number | null;
  active: boolean;
}

/** `since`: a number may have belonged to another key before. */
export interface OwnKey {
  id: number;
  since: Date | null;
}

/** One AI agent: a connected assistant, whatever it was set up as. */
export interface AiAgent {
  /** "server:5", "key:4" or "record:2". */
  id: string;
  kind: 'server' | 'key' | 'record';
  recordId: number;
  name: string;
  active: boolean;
  /** Its page. */
  path: string;
  /** The keys it can come in with. */
  keyIds: number[];
  /** Those made for it: whatever they call, the agent did it. */
  ownKeys: OwnKey[];
  /** Name of the server in the log. */
  server?: string;
  /** Set where a role says what it can use. */
  roleId: number | null;
  /** Set for a server: the APIs it offers, null for every one. */
  exposed?: string[] | null;
}

/**
 * What counts as an AI agent, for every page that names or counts one: an MCP
 * server, a key made for an agent that no server lets in, and an agent of the
 * list. A key that comes in through a server is a way into that agent and no
 * second one.
 */
export function aiAgents(
  servers: AgentServer[],
  keys: AgentKey[],
  records: AgentRecord[]
): AiAgent[] {
  return [
    ...servers.map(
      ({ id, name, label, active, exposed }): AiAgent => ({
        id: `server:${id}`,
        kind: 'server',
        recordId: id,
        name: label || name,
        active,
        path: `/ai/mcp/${id}`,
        keyIds: keys.filter(k => k.servers.includes(id)).map(k => k.id),
        ownKeys: keys
          .filter(k => k.servers.includes(id) && isForAgent(k.description))
          .map(ownKey),
        server: name,
        roleId: null,
        exposed,
      })
    ),
    ...keys
      .filter(key => !key.servers.length && isForAgent(key.description))
      .map(
        ({ id, name, active, roleId, createdAt }): AiAgent => ({
          id: `key:${id}`,
          kind: 'key',
          recordId: id,
          name,
          active,
          path: `/api-connections/api-keys/${id}`,
          keyIds: [id],
          ownKeys: [ownKey({ id, createdAt })],
          roleId,
        })
      ),
    ...records.map(
      ({ id, name, active, roleId }): AiAgent => ({
        id: `record:${id}`,
        kind: 'record',
        recordId: id,
        name,
        active,
        path: '/agents',
        keyIds: [],
        ownKeys: [],
        roleId,
      })
    ),
  ];
}

const ownKey = ({ id, createdAt }: Pick<AgentKey, 'id' | 'createdAt'>) => ({
  id,
  since: createdAt ?? null,
});

/** The agent behind a call; undefined where none is known. */
export const agentOf = (
  agents: AiAgent[],
  {
    tool,
    agent,
    appId,
    at,
  }: {
    tool: { server: string } | null;
    agent: string | null;
    appId: number | null;
    at: Date;
  }
): AiAgent | undefined =>
  tool
    ? agents.find(({ server }) => server === tool.server)
    : agent
      ? agents.find(({ kind, name }) => kind === 'record' && name === agent)
      : appId === null
        ? undefined
        : agents.find(({ ownKeys }) =>
            ownKeys.some(
              ({ id, since }) => id === appId && (!since || at >= since)
            )
          );
