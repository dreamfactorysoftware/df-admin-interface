import { CorsConfigData } from '../../shared/types/config';
import { canTestHere, corsTest, preflightCommand } from './cors-test';

const entry = (change: Partial<CorsConfigData> = {}) =>
  ({
    path: 'api/*',
    origin: 'https://a.test,https://b.test',
    method: ['GET', 'POST'],
    enabled: true,
    ...change,
  }) as CorsConfigData;

describe('corsTest', () => {
  it('asks for the first address at a path every server has', () => {
    const test = corsTest(entry());
    expect(test).toEqual({
      origin: 'https://a.test',
      origins: 'https://a.test, https://b.test',
      allowed: 'https://a.test',
      method: 'GET',
      path: '/api/v2',
      covers: 'api/*',
      takesKeys: false,
      missing: 'X-DreamFactory-Session-Token, Content-Type',
    });
    const command = test && preflightCommand(test, 'https://df.test');
    expect(command).toContain('-X OPTIONS "https://df.test/api/v2"');
    expect(command).toContain('-H "Origin: https://a.test"');
  });

  it('keeps the path of the entry, and a method it allows', () => {
    const own = entry({ path: 'api/v2/claims/*', method: ['PATCH'] });
    expect(corsTest(own)).toMatchObject({
      path: '/api/v2/claims/test',
      method: 'PATCH',
    });
  });

  it('asks at a path that the entry covers', () => {
    const at = (path: string) => corsTest(entry({ path }))?.path;
    expect(at('*')).toBe('/api/v2');
    expect(at('api/v2')).toBe('/api/v2');
    expect(at('/api/v2/*')).toBe('/api/v2/test');
    expect(at('api/v2/a.b/_table/x')).toBe('/api/v2/a.b/_table/x');
  });

  it('expects "*" back where any address is allowed', () => {
    const any = corsTest(entry({ origin: '*', method: ['POST'] }));
    expect(any?.allowed).toBe('*');
    const signedIn = corsTest(
      entry({ origin: '*', supportsCredentials: true })
    );
    expect(signedIn?.allowed).toBe('https://app.example.com');
  });

  it('knows whether a page may send a key', () => {
    const takes = (header: string) => corsTest(entry({ header }))?.takesKeys;
    expect(takes('*')).toBe(true);
    expect(takes('Content-Type, x-dreamfactory-api-key')).toBe(true);
    expect(takes('Content-Type')).toBe(false);
  });

  it('names the headers a page with a sign-in still needs', () => {
    const missing = (header: string) => corsTest(entry({ header }))?.missing;
    expect(missing('*')).toBe('');
    expect(missing('X-DreamFactory-API-Key, content-type')).toBe(
      'X-DreamFactory-Session-Token'
    );
  });

  it('has nothing to test while the entry is off', () => {
    expect(corsTest(entry({ enabled: false }))).toBeNull();
  });

  it('can only speak for a site that is not named', () => {
    expect(canTestHere(entry())).toBe(false);
    expect(canTestHere(entry({ origin: '*' }))).toBe(true);
    expect(canTestHere(entry({ origin: '*', method: ['POST'] }))).toBe(false);
  });
});
