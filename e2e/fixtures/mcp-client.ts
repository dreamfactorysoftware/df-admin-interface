import { createHash, randomBytes } from 'crypto';
import { APIRequestContext, expect } from '@playwright/test';
import { ADMIN_EMAIL, ADMIN_PASSWORD } from './admin-login';

/**
 * Connects to an MCP server the way an AI client does, registration and sign-in
 * included, and gives the instructions it is answered with.
 */
export async function instructionsFor(
  ctx: APIRequestContext,
  server: string
): Promise<string> {
  const at = `/mcp/${server}`;
  const redirect_uri = 'http://localhost:1/callback';
  const registered = await ctx.post(`${at}/register`, {
    data: { client_name: 'e2e client', redirect_uris: [redirect_uri] },
  });
  expect(registered.ok(), `register -> HTTP ${registered.status()}`).toBe(true);
  const { client_id, client_secret } = await registered.json();

  const code_verifier = randomBytes(40).toString('base64url');
  const signedIn = await ctx.post(`${at}/login`, {
    form: {
      email: ADMIN_EMAIL,
      password: ADMIN_PASSWORD,
      client_id,
      redirect_uri,
      code_challenge: createHash('sha256')
        .update(code_verifier)
        .digest('base64url'),
      code_challenge_method: 'S256',
      state: 'e2e',
    },
    maxRedirects: 0,
  });
  const answer = `${signedIn.headers()['location'] ?? ''} ${await signedIn.text()}`;
  const code = /[?&;]code=([\w.%-]+)/.exec(answer)?.[1];
  expect(code, `sign-in -> HTTP ${signedIn.status()}`).toBeTruthy();

  const token = await ctx.post(`${at}/token`, {
    form: {
      grant_type: 'authorization_code',
      code: decodeURIComponent(code!),
      redirect_uri,
      client_id,
      code_verifier,
      ...(client_secret ? { client_secret } : {}),
    },
  });
  expect(token.ok(), `token -> HTTP ${token.status()}`).toBe(true);

  const connected = await ctx.post(at, {
    headers: {
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${(await token.json()).access_token}`,
    },
    data: {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'e2e client', version: '1' },
      },
    },
  });
  const body = await connected.text();
  const event = body.split('\n').filter(line => line.startsWith('data:'));
  return JSON.parse(event.pop()?.slice('data:'.length) ?? body).result
    .instructions;
}
