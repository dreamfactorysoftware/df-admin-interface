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
    steps: { mask: 'open' },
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

  it('writes a limit out and links to it', () => {
    const limits = [{ id: 4, rate: 60, period: 0 }];
    expect(cell('limit', { limits })).toEqual({
      key: 'home.per.minute',
      params: { n: 60 },
      link: { path: '/api-security/rate-limiting/4' },
    });
    expect(
      cell('limit', { limits: [...limits, { id: 5, rate: 9, period: 'day' }] })
    ).toMatchObject({ key: 'home.limits', params: { n: 2 } });
    expect(cell('limit').link?.path).toBe('/limits/create');
  });

  it('asks for someone only when a key reads personal data as it is', () => {
    const personal = (over: object) =>
      cell('personal', {
        personal: {
          scanned: true,
          columns: 3,
          review: 0,
          readable: 0,
          masked: false,
          ...over,
        },
      });
    expect(personal({})).toMatchObject({ key: 'home.unmasked', needs: false });
    expect(personal({ readable: 1 }).needs).toBe(true);
    expect(personal({ columns: 1, masked: true }).key).toBe('home.maskedOne');
    expect(personal({ scanned: false }).key).toBe('home.notScanned');
    expect(personal({ columns: 0 }).key).toBe('home.noneFound');
    expect(personal({ columns: 0, review: 2 })).toMatchObject({
      key: 'home.toCheck',
      link: { query: { service: 'c', filter: 'review' } },
    });
    expect(cell('personal')).toEqual({});
  });
});
