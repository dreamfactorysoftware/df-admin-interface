/**
 * Which address goes into the snippets. The server knows one from its settings
 * (APP_URL), the browser shows another in its address bar; a client needs the
 * one that answers. Unit-tested in mcp-address.spec.ts.
 */
import { McpHealth, appUrlOrigin, isLoopback } from './mcp-effective';

export interface McpAddress {
  /** For every snippet on the page. */
  origin: string;
  /** What the server is set up with; '' = nothing. Null while not known. */
  configured: string | null;
  /** The server is set up with another address than the one that works. */
  differs: boolean;
  /** An admin entered it as the address others use. */
  entered?: boolean;
}

/** The address an admin entered for others comes before the ones found. */
export function withEntered(
  found: McpAddress | null,
  entered: string | null
): McpAddress | null {
  if (!found || !entered || entered === found.origin) return found;
  const { configured } = found;
  return {
    origin: entered,
    configured,
    differs: configured !== null && configured !== entered,
    entered: true,
  };
}

/** Any answer will do: its content is not readable from another address. */
async function answers(origin: string): Promise<boolean> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 4_000);
  try {
    await fetch(origin, {
      mode: 'no-cors',
      credentials: 'omit',
      signal: stop.signal,
    });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function addressFor(
  health: McpHealth | null,
  page: string,
  answersAt: (origin: string) => Promise<boolean> = answers
): Promise<McpAddress> {
  if (!health) return { origin: page, configured: null, differs: false };
  const configured = appUrlOrigin(health) ?? '';
  if (configured === page) {
    return { origin: page, configured, differs: false };
  }
  // "localhost" is another computer for everybody else.
  if (configured && !isLoopback(configured) && (await answersAt(configured))) {
    return { origin: configured, configured, differs: false };
  }
  return { origin: page, configured, differs: true };
}

/** For whoever runs the machine: what is wrong and the two lines that fix it. */
export function addressRequest(address: McpAddress): string {
  // Whoever gets this is at another computer, as the agents are.
  const local = isLoopback(address.origin);
  return [
    `${
      address.entered ? 'Others use DreamFactory' : 'DreamFactory answers'
    } at ${address.origin}, but ${
      address.configured
        ? `its setting APP_URL says ${address.configured}`
        : 'its setting APP_URL is empty'
    }.`,
    'Agents that sign in through a browser are sent to that setting, so their sign-in ends at an address that does not work.',
    '',
    'On the machine that runs DreamFactory, in the .env file of its installation:',
    `APP_URL=${local ? 'https://YOUR_ADDRESS' : address.origin}`,
    '',
    'Then run there:',
    'php artisan config:clear',
    '',
    local
      ? `YOUR_ADDRESS is where agents reach DreamFactory: ${address.origin} only works on the computer itself.`
      : 'If agents reach DreamFactory at yet another address, use that one instead.',
  ].join('\n');
}
