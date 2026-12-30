import { firstValueFrom } from 'rxjs';
import { asSaid, isRefused, tryChange, tryTable } from './tries';

describe('a change that has to be refused', () => {
  const real = globalThis.fetch;
  afterEach(() => (globalThis.fetch = real));
  const answers = (status: number) => {
    const asked = jest.fn((_: string, __: RequestInit) =>
      Promise.resolve({ status } as Response)
    );
    globalThis.fetch = asked as unknown as typeof fetch;
    return asked;
  };

  it('is asked with the key alone and without any record', async () => {
    const asked = answers(401);
    const tried = await firstValueFrom(
      tryChange({ id: 7, value: 'secret' }, 'shop', 'price list')
    );
    expect(tried).toEqual({ api: 'shop', table: 'price list', status: 401 });
    const [[url, init]] = asked.mock.calls;
    expect(url).toContain('/api/v2/shop/_table/price%20list');
    expect(init.method).toBe('PATCH');
    expect(init.body).toBe('{"resource":[]}');
    expect(init.credentials).toBe('omit');
    expect(JSON.stringify(init.headers)).toContain('secret');
  });

  it('has no number where no answer came', async () => {
    globalThis.fetch = jest.fn(() => Promise.reject(new Error('down')));
    const { status } = await firstValueFrom(
      tryChange({ id: 7, value: 'secret' }, 'shop', 'prices')
    );
    expect(status).toBe(0);
  });

  it('is only refused with 401 or 403', () => {
    expect([400, 401, 403, 404, 0].map(isRefused)).toEqual([
      false,
      true,
      true,
      false,
      false,
    ]);
    const one = { api: 'a', table: 't', answer: null };
    expect(asSaid({ ...one, allowed: false, status: 200 })).toBe(false);
  });
});

describe('a table whose rows are those of whoever calls', () => {
  const real = globalThis.fetch;
  afterEach(() => (globalThis.fetch = real));
  const tried = (message: string, allowed: boolean) => {
    globalThis.fetch = jest.fn(() =>
      Promise.resolve({
        ok: false,
        status: 403,
        statusText: '',
        text: () => Promise.resolve(JSON.stringify({ error: { message } })),
        headers: { get: () => null },
      })
    ) as unknown as typeof fetch;
    return firstValueFrom(
      tryTable({ id: 7, value: 'secret' }, 'shop', 'orders', allowed)
    );
  };
  const PERSON = 'Access to orders depends on who is signed in. Send a token.';

  it('is as it should be when it refuses the key alone', async () => {
    const one = await tried(PERSON, true);
    expect(one).toMatchObject({ status: 403, needsPerson: true });
    expect(asSaid(one)).toBe(true);
  });

  it('is not when the key is refused for another reason', async () => {
    const one = await tried('Access Forbidden.', true);
    expect(one.needsPerson).toBeUndefined();
    expect(asSaid(one)).toBe(false);
  });
});
