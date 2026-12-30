import { addressFor, addressRequest, withEntered } from './mcp-address';
import { McpHealth, isPublicAddress } from './mcp-effective';

const health = (app_url: string): McpHealth => ({
  status: 'ok',
  checks: [{ id: 'app_url', status: 'ok', message: '', details: { app_url } }],
});
const page = 'http://192.0.2.5';

describe('addressFor', () => {
  it('has nothing to say when both are the same', async () => {
    expect(
      await addressFor(health(`${page}/`), page, async () => false)
    ).toEqual({ origin: page, configured: page, differs: false });
  });

  it('uses the configured address when it answers', async () => {
    const ask = jest.fn(async () => true);
    expect(await addressFor(health('https://api.test'), page, ask)).toEqual({
      origin: 'https://api.test',
      configured: 'https://api.test',
      differs: false,
    });
  });

  it('uses the address of the page when the configured one does not', async () => {
    expect(
      await addressFor(health('https://api.test'), page, async () => false)
    ).toMatchObject({ origin: page, differs: true });
  });

  it('never takes localhost: it answers only on one computer', async () => {
    const ask = jest.fn(async () => true);
    expect(
      await addressFor(health('http://localhost'), page, ask)
    ).toMatchObject({ origin: page, differs: true });
    expect(ask).not.toHaveBeenCalled();
  });

  it('claims no difference when the server does not say', async () => {
    expect(await addressFor(null, page)).toMatchObject({
      origin: page,
      differs: false,
    });
  });
});

it('takes the address an admin entered before the one it found', () => {
  const found = { origin: page, configured: 'http://localhost', differs: true };
  const entered = 'https://api.test';
  expect(withEntered(found, entered)).toEqual({
    origin: entered,
    configured: 'http://localhost',
    differs: true,
    entered: true,
  });
  expect(withEntered({ ...found, configured: entered }, entered)).toMatchObject(
    { origin: entered, differs: false }
  );
  expect(withEntered({ ...found, configured: null }, entered)).toMatchObject({
    differs: false,
  });
  expect(withEntered(found, null)).toBe(found);
});

it('writes the request with both addresses', () => {
  const text = addressRequest({
    origin: page,
    configured: 'http://localhost',
    differs: true,
  });
  expect(text).toContain('APP_URL says http://localhost');
  expect(text).toContain(`APP_URL=${page}`);
});

it('isPublicAddress', () => {
  expect(isPublicAddress('https://api.example.com')).toBe(true);
  for (const origin of [
    'http://api.example.com',
    'https://localhost',
    'https://10.1.2.3',
    'https://192.168.1.4:8443',
    'https://gateway',
    'https://df.corp',
    '',
  ]) {
    expect(isPublicAddress(origin)).toBe(false);
  }
});
