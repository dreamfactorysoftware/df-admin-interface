import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of } from 'rxjs';
import { TableReadersService } from 'src/app/adf-data-explorer/services/table-readers.service';
import { McpAgentApiService } from 'src/app/adf-mcp/mcp-agent-api.service';
import {
  provideRealValues,
  reads as readsOf,
  realValues,
  valuesCaller,
} from '../access/real-values.fixture';
import { DfCallersService } from '../access/df-callers.service';
import { CompareSubject, DfCompareService } from './df-compare.service';

const row = { id: 7, name: 'Ada', plan: 'Gold' };
const key = {
  id: 4,
  name: 'App',
  apiKey: 'key-4',
  neverUsed: false,
  stopped: false,
  rows: [{ service: null, component: '*', verbMask: 1, requestorMask: 3 }],
};
const subject = {
  service: 'shop',
  table: 'members',
  keys: [key],
  agents: [key, null].map(way => ({
    server: 'agent',
    name: 'Agent',
    tool: 'get_table_data',
    key: way,
    others: way ? ['lending'] : [],
  })),
  own: { status: 200, row, masked: [] },
  records: [row],
  primary: ['id'],
  personal: ['name'],
} as unknown as CompareSubject;

describe('DfCompareService', () => {
  const call = jest.fn();
  const fetchMock = jest.fn();
  const realFetch = global.fetch;
  let service: DfCompareService;
  let callers: object[] = [];
  const values = realValues();
  const reads = (component: string) => ({
    service: 'shop',
    component,
    verbMask: 1,
    requestorMask: 3,
  });

  beforeEach(() => {
    call.mockReset();
    fetchMock.mockReset();
    global.fetch = fetchMock;
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        { provide: DfCallersService, useValue: { all: () => of(callers) } },
        { provide: TableReadersService, useValue: {} },
        { provide: McpAgentApiService, useValue: { call } },
        provideRealValues(values),
      ],
    });
    service = TestBed.inject(DfCompareService);
  });
  afterEach(() => (global.fetch = realFetch));

  it('asks everybody for the same record, each as themselves', async () => {
    fetchMock.mockImplementation((_: string, { headers }) => {
      const known = !!headers['X-DreamFactory-API-Key'];
      return Promise.resolve({
        ok: known,
        status: known ? 200 : 400,
        statusText: '',
        headers: { get: () => null },
        text: () => Promise.resolve(JSON.stringify({ resource: [row] })),
      });
    });
    call.mockImplementation((_server, _tool, args, as) =>
      of(
        // The key reaches one database only, so the tool does not take its name.
        args.service
          ? { state: 'failed', status: 200, text: 'unknown argument service' }
          : {
              state: 'ok',
              status: 200,
              masked: as ? undefined : [],
              text: JSON.stringify({
                resource: [as ? { ...row, name: 'NAME_bf4e6260' } : row],
              }),
            }
      )
    );
    const { picture } = await firstValueFrom(service.compare(subject, [4], 0));
    expect(picture.lines.map(l => [l.id, l.outcome])).toEqual([
      ['you', 'everything'],
      ['key-4', 'everything'],
      ['agent-admin', 'everything'],
      ['agent-4', 'masked'],
      ['none', 'nothing'],
    ]);
    for (const [url, init] of fetchMock.mock.calls) {
      expect(url).toBe('/api/v2/shop/_table/members?ids=7');
      expect(init.credentials).toBe('omit');
      expect(init.headers['X-DreamFactory-Console']).toBe('1');
    }
    const asked = { table_name: 'members', ids: ['7'] };
    expect(call.mock.calls.map(c => [c[2], c[3]?.keyId ?? null])).toEqual([
      [{ service: 'shop', ...asked }, 4],
      [asked, null],
      [asked, 4],
    ]);
  });

  it('finds the record by its place for who gets its key masked', async () => {
    fetchMock.mockImplementation((url: string, { headers }) => {
      const byId = url.includes('ids=');
      const known = !!headers['X-DreamFactory-API-Key'];
      return Promise.resolve({
        ok: known && !byId,
        status: known && !byId ? 200 : 400,
        statusText: '',
        headers: {
          get: (name: string) =>
            /masked-fields/i.test(name) ? 'id, name' : null,
        },
        text: () =>
          Promise.resolve(
            JSON.stringify({
              resource: [{ id: -19, name: 'NAME_bf4e6260', plan: 'Gold' }],
            })
          ),
      });
    });
    const { picture } = await firstValueFrom(
      service.compare({ ...subject, agents: [] }, [4], 0)
    );
    expect(picture.lines.map(l => [l.id, l.outcome])).toEqual([
      ['you', 'everything'],
      ['key-4', 'masked'],
      ['none', 'nothing'],
    ]);
  });

  it('asks every working key that reads it for the page of a meeting', () => {
    const keys = [1, 2, 3, 4, 5].map(id => ({
      ...key,
      id,
      stopped: id === 5,
    }));
    const compare = jest.spyOn(service, 'compare');
    fetchMock.mockReturnValue(new Promise(() => undefined));
    service.forMeeting({
      ...subject,
      keys,
      agents: [],
      first: [2],
      readers: { keys: [1, 3, 4, 5].map(id => ({ id })) },
    } as unknown as CompareSubject);
    expect(compare.mock.calls[0][1]).toEqual([2, 1, 3, 4]);
  });

  it('asks a key of another API where none of this one is refused', () => {
    const compare = jest.spyOn(service, 'compare');
    fetchMock.mockReturnValue(new Promise(() => undefined));
    const outside = { ...key, id: 9, name: 'Other app' };
    const asked = (reading: number[]) => {
      service.forMeeting({
        ...subject,
        keys: [key, { ...key, id: 5 }],
        outside,
        agents: [],
        first: [4, 5],
        readers: { keys: reading.map(id => ({ id })) },
      } as unknown as CompareSubject);
      const [{ keys }, ids] = compare.mock.calls[compare.mock.calls.length - 1];
      return [keys.map(({ id }) => id), ids];
    };
    expect(asked([4, 5])).toEqual([
      [4, 5, 9],
      [4, 5, 9],
    ]);
    expect(asked([4])).toEqual([
      [4, 5],
      [4, 5],
    ]);
    // Nobody reads it: another refusal says nothing new.
    expect(asked([])).toEqual([
      [4, 5],
      [4, 5],
    ]);
  });

  it('opens on a table that is there and tells callers apart, without masking', () => {
    callers = [
      {
        keyId: 1,
        active: true,
        roleActive: true,
        rows: [reads('_table/gone'), reads('_table/visits')],
      },
      {
        keyId: 2,
        active: true,
        roleActive: true,
        rows: [{ ...reads('*'), service: 'other' }],
      },
    ];
    let found: unknown;
    service.suggest().subscribe(table => (found = table));
    const http = TestBed.inject(HttpTestingController);
    http
      .expectOne(r => r.url.endsWith('/data_masking/column'))
      .flush(null, { status: 404, statusText: '' });
    http
      .expectOne(r => r.url.endsWith('/system/service'))
      .flush({ resource: [{ id: 3, name: 'shop' }] });
    http
      .expectOne(r => r.url.endsWith('/shop/_schema/gone'))
      .flush(null, { status: 404, statusText: '' });
    http.expectOne(r => r.url.endsWith('/shop/_schema/visits')).flush({});
    expect(found).toEqual({ id: 3, service: 'shop', table: 'visits' });
    callers = [];
  });

  const suggested = () => {
    let found: unknown;
    service.suggest().subscribe(table => (found = table));
    const http = TestBed.inject(HttpTestingController);
    const column = (table: string, verdict = 'masked') => ({
      service: 'shop',
      table,
      column: 'x',
      verdict,
    });
    http
      .expectOne(r => r.url.endsWith('/data_masking/column'))
      .flush({
        resource: [
          column('members'),
          column('members'),
          column('claims'),
          column('plans', 'clear'),
        ],
      });
    http
      .expectOne(r => r.url.endsWith('/system/service'))
      .flush({ resource: [{ id: 3, name: 'shop' }] });
    return found;
  };

  it('suggests the table with personal data that a key reads', () => {
    callers = [
      { active: true, roleActive: true, rows: [reads('_table/claims')] },
    ];
    expect(suggested()).toEqual({ id: 3, service: 'shop', table: 'claims' });
  });

  it('suggests first the table that shows a difference', () => {
    callers = [
      { active: true, roleActive: true, rows: [reads('_table/claims')] },
    ];
    values.callers = (['masked', 'real'] as const).map((gets, id) =>
      valuesCaller('key', id, {
        reads: [readsOf('shop', 'members', { x: gets })],
      })
    );
    expect(suggested()).toEqual({ id: 3, service: 'shop', table: 'members' });
    values.callers = [];
  });
});
