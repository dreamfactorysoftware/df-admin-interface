import { isPublicAddress } from './mcp-effective';

/** The clients a server is set up for, and the one picked for each server. */
export type McpClientId =
  /** Its connectors, which Anthropic's servers open for every Claude app. */
  | 'claude'
  /** A program on a computer, which a helper connects. */
  | 'claude-desktop'
  | 'claude-code'
  | 'cursor'
  | 'vscode'
  | 'chatgpt'
  /** Runs with a model on one's own computers. */
  | 'goose'
  | 'json';

/** Where the program runs that asks; the last two open a list of programs. */
export type McpPlace = 'claude' | 'chatgpt' | 'network' | 'program';
export const MCP_PLACES: readonly McpPlace[] = [
  'claude',
  'chatgpt',
  'network',
  'program',
];

/** Only ChatGPT asks for them. */
export const CHATGPT_TOOLS = ['search', 'fetch'];

const CLIENT_CHOICE_KEY_PREFIX = 'df-mcp-connect-client.';

export const MCP_CLIENTS: ReadonlyArray<{
  id: McpClientId;
  label: string;
  place: McpPlace;
}> = [
  { id: 'claude', label: 'claude.ai', place: 'claude' },
  { id: 'chatgpt', label: 'ChatGPT', place: 'chatgpt' },
  // Only programs that were connected to such a server and got an answer.
  { id: 'goose', label: 'goose', place: 'network' },
  { id: 'claude-desktop', label: 'Claude Desktop', place: 'program' },
  { id: 'claude-code', label: 'Claude Code', place: 'program' },
  { id: 'cursor', label: 'Cursor', place: 'program' },
  { id: 'vscode', label: 'VS Code', place: 'program' },
  { id: 'json', label: 'Your own', place: 'program' },
];

export const placeOf = (id: McpClientId): McpPlace =>
  MCP_CLIENTS.find(c => c.id === id)?.place ?? 'program';

/** What a place begins with. */
export const FIRST_AT: Record<McpPlace, McpClientId> = {
  claude: 'claude',
  chatgpt: 'chatgpt',
  network: 'goose',
  program: 'claude-code',
};

/** Comes from the internet, not from a program on somebody's computer. */
export const fromInternet = (id: McpClientId): boolean =>
  id === 'claude' || id === 'chatgpt';

/** The model behind it is whichever one its owner set up, so only a person can
 *  say that it runs in the network. */
export const ownModel = (id: McpClientId): boolean =>
  id === 'goose' || id === 'json';

/** Who gets what the agent reads. */
export function goesTo(
  id: McpClientId,
  modelHere: boolean
): { key: string; params: Record<string, string> } {
  const say = (key: string, params: Record<string, string> = {}) => ({
    key: `mcpClient.goes.${key}`,
    params,
  });
  if (id === 'chatgpt') return say('to', { who: 'OpenAI' });
  if (id.startsWith('claude')) return say('to', { who: 'Anthropic' });
  if (!ownModel(id)) return say('chosen', { program: clientName(id) });
  return modelHere ? say('stays') : say('unknown');
}

export function clientName(id: McpClientId): string {
  return id === 'json'
    ? 'Your agent'
    : (MCP_CLIENTS.find(c => c.id === id)?.label ?? '');
}

/** What to begin with: claude.ai comes from the internet, so on an address it
 *  cannot open it is a program that runs on this network. */
export const firstClient = (origin: string): McpClientId =>
  isPublicAddress(origin) ? 'claude' : 'claude-code';

/** The Connect tab of this server opens on this client. */
export function rememberClient(server: string, id: McpClientId): void {
  try {
    localStorage.setItem(CLIENT_CHOICE_KEY_PREFIX + server, id);
  } catch {
    /* storage blocked — the choice holds for this visit */
  }
}

/** The client that was picked for this server, if any. */
export function rememberedClient(server: string): McpClientId | null {
  try {
    const kept = localStorage.getItem(CLIENT_CHOICE_KEY_PREFIX + server);
    return MCP_CLIENTS.find(c => c.id === kept)?.id ?? null;
  } catch {
    // Storage is blocked: nothing was kept.
    return null;
  }
}

const MODEL_HERE_KEY_PREFIX = 'df-mcp-model-here.';

/** Somebody said that the model behind this server's client runs here. */
export function rememberModelHere(server: string, here: boolean): void {
  try {
    if (here) localStorage.setItem(MODEL_HERE_KEY_PREFIX + server, '1');
    else localStorage.removeItem(MODEL_HERE_KEY_PREFIX + server);
  } catch {
    /* storage blocked: it holds for this visit */
  }
}

export function modelIsHere(server: string): boolean {
  try {
    return localStorage.getItem(MODEL_HERE_KEY_PREFIX + server) === '1';
  } catch {
    return false;
  }
}
