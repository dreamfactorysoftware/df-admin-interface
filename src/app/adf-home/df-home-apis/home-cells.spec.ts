import type { StateLine } from 'src/app/shared/access/values-state';
import { ApiRow } from 'src/app/shared/setup/setup.types';
import { HomeColumn, homeCell } from './home-cells';

const link = (path: string) => ({ state: 'open', link: { path } });
const row = (over: Partial<ApiRow> = {}) =>
  ({
    id: 11,
    name: 'claims',
    link: '/apis/11',
    ports: {
      key: link('/keys'),
      limit: link('/limits/create'),
      mask: { state: 'open', link: { path: '/mask', query: { service: 'c' } } },
      mcp: link('/mcp/create'),
    },
    keys: [],
    limits: [],
    agents: [],
    ...over,
  }) as unknown as ApiRow;
const cell = (column: HomeColumn, over: Partial<ApiRow> = {}) =>
  homeCell(row(over), column);

describe('homeCell', () => {
  it('names a single caller and counts several', () => {
    const [a, b] = [
      { id: 1, name: 'web' },
      { id: 2, name: 'app' },
    ];
    expect(cell('who', { keys: [a] }).text).toBe('web');
    expect(cell('who', { keys: [a, b] }).params).toEqual({ n: 2 });
    expect(cell('who')).toMatchObject({
      key: 'home.nobody',
      none: true,
      link: { path: '/apis/11', query: { access: 1 } },
    });
  });

  it('opens the counted agents, or names them where no list has them all', () => {
    const server = (id: number) => ({ name: `s${id}`, path: `/ai/mcp/${id}` });
    const key = { name: 'Bot', path: '/api-connections/api-keys/9' };
    expect(cell('agents', { agents: [server(4)] }).text).toBe('s4');
    expect(cell('agents', { agents: [server(4), server(7)] })).toEqual({
      key: 'home.agentCount',
      params: { n: 2 },
      link: { path: '/ai/mcp', query: { only: '4,7' } },
      also: 'home.adminToo',
    });
    expect(cell('agents', { agents: [server(4), key] })).toEqual({
      names: [server(4), key],
      also: 'home.adminToo',
    });
    // An agent with a key alone has no sign-in.
    expect(cell('agents', { agents: [key] })).not.toHaveProperty('also');
  });

  it('writes a limit out and links to it', () => {
    const limits = [{ id: 4, rate: 60, period: 0 }];
    expect(cell('limit', { limits })).toEqual({
      key: 'home.per.minute',
      params: { n: 60 },
      link: { path: '/api-security/rate-limiting/4' },
    });
    expect(
      cell('limit', { limits: [...limits, { id: 5, rate: 9, period: 'day' }] })
    ).toEqual({
      key: 'home.limits',
      params: { n: 2 },
      link: { path: '/api-security/rate-limiting', query: { only: '4,5' } },
    });
    expect(cell('limit').link?.path).toBe('/limits/create');
  });

  it('says how many keys a limit holds for when it is not all', () => {
    const limits = [{ id: 4, rate: 60, period: 0 }];
    const keys = [
      { id: 1, name: 'web' },
      { id: 2, name: 'app' },
    ];
    expect(cell('limit', { limits, keys, limitedKeys: 1 })).toMatchObject({
      key: 'home.limitedKeys',
      params: { n: 1, of: 2 },
    });
    expect(cell('limit', { limits, keys, limitedKeys: 2 }).key).toBe(
      'home.per.minute'
    );
  });

  const line = (over: Partial<StateLine> = {}): StateLine => ({
    state: 'none',
    names: [],
    check: 0,
    masks: false,
    soFar: false,
    ...over,
  });
  const personal = (over: object) =>
    cell('personal', {
      personal: {
        scanned: true,
        columns: 3,
        review: 0,
        readable: 0,
        readers: 0,
        line: line(),
        ...over,
      },
    } as Partial<ApiRow>);

  it('asks for someone only when a caller gets real values', () => {
    expect(personal({}).key).toBe('home.unread');
    expect(personal({}).needs).toBeFalsy();
    const real = line({ state: 'real', names: ['Web'] });
    expect(personal({ readable: 1, line: real })).toMatchObject({
      key: 'valuesState.for',
      params: { names: 'Web' },
      needs: true,
      link: { query: { filter: 'real' } },
    });
    expect(personal({ scanned: false }).key).toBe('home.notScanned');
    expect(personal({ columns: 0 }).key).toBe('home.noneFound');
    expect(personal({ columns: 0, review: 2 })).toMatchObject({
      key: 'home.toCheck',
      link: { query: { service: 'c', filter: 'review' } },
    });
    expect(cell('personal')).toEqual({});
  });

  it('says the state of all keys, and leads to exactly those columns', () => {
    const check = line({ state: 'check', check: 2, masks: true });
    expect(personal({ readable: 0, line: check })).toMatchObject({
      key: 'valuesState.everyCheck',
      params: { n: 2 },
      needs: false,
      link: { query: { filter: 'check' } },
    });
    expect(personal({ line: line({ state: 'masked' }) }).key).toBe(
      'valuesState.every'
    );
  });
});
