import { TestBed } from '@angular/core/testing';
import {
  HttpClientTestingModule,
  HttpTestingController,
  TestRequest,
} from '@angular/common/http/testing';
import {
  ERROR_HANDLING,
  VERBATIM_KEYS,
} from 'src/app/shared/utilities/http-contexts';
import { SemanticDefinition, SemanticKind } from './semantic-catalog';
import { SemanticCatalogApiService } from './semantic-catalog-api.service';

const CATALOG = '/api/v2/system/semantic';

describe('SemanticCatalogApiService', () => {
  let api: SemanticCatalogApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    api = TestBed.inject(SemanticCatalogApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const forbidden = { status: 403, statusText: 'Forbidden' };
  const handling = (req: TestRequest) =>
    req.request.context.get(ERROR_HANDLING);

  it('overview(): every database, also the ones without entries', () => {
    const got: unknown[] = [];
    const rows = [
      { service: 'claims', label: 'Claims', counts: { term: { draft: 1 } } },
      { service: 'lending', counts: {} },
    ];
    api.overview().subscribe(r => got.push(r));
    const req = http.expectOne(r => r.url === CATALOG);
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('all')).toBe('true');
    expect(handling(req)).toBe('toast-off');
    req.flush({ resource: rows });
    expect(got).toEqual([rows]);
  });

  describe('mcpServers()', () => {
    const ask = (resource: unknown[]) => {
      let got: any;
      api.mcpServers().subscribe(r => (got = r));
      const req = http.expectOne(r => r.url.endsWith('/system/service'));
      expect(req.request.params.get('filter')).toBe('type=mcp');
      // Naming fields would leave `config` out of the answer.
      expect(req.request.params.has('fields')).toBe(false);
      req.flush({ resource });
      return got;
    };

    it('what each one exposes, and its switch', () => {
      expect(
        ask([
          {
            id: 1,
            name: 'agent',
            label: 'Data agent',
            isActive: true,
            config: {
              semanticCatalog: true,
              exposedServices: ['Claims', 'lending'],
            },
          },
          { id: 2, name: 'plain', label: null, config: null },
        ])
      ).toEqual([
        {
          id: 1,
          name: 'agent',
          label: 'Data agent',
          isActive: true,
          semanticCatalog: true,
          exposes: ['claims', 'lending'],
        },
        {
          id: 2,
          name: 'plain',
          label: 'plain',
          isActive: true,
          semanticCatalog: false,
          exposes: [],
        },
      ]);
    });

    it('an inactive server is listed as one; an unscoped one exposes everything', () => {
      const config = { semanticCatalog: true, exposedServices: [] };
      const [off, scoped, unscoped, listed] = ask([
        { id: 1, name: 'off', isActive: false, config },
        { id: 2, name: 'scoped', config: { ...config, scopeTools: true } },
        { id: 3, name: 'all', config: { ...config, scopeTools: false } },
        {
          id: 4,
          name: 'listed',
          config: { exposedServices: ['claims'], scopeTools: false },
        },
      ]);
      expect(off.isActive).toBe(false);
      expect(scoped.exposes).toEqual([]);
      expect(unscoped.exposes).toBeNull();
      expect(listed.exposes).toEqual(['claims']);
    });

    it('null, not "none", for a user who cannot list services', () => {
      const got: unknown[] = [];
      api.mcpServers().subscribe(r => got.push(r));
      const req = http.expectOne(r => r.url.endsWith('/system/service'));
      expect(handling(req)).toBe('silent');
      req.flush({}, forbidden);
      expect(got).toEqual([null]);
    });
  });

  it('setSemanticCatalog(): changes the one flag and sends nothing else', () => {
    api.setSemanticCatalog(13, true).subscribe();
    const req = http.expectOne('/api/v2/system/service/13');
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ config: { semantic_catalog: true } });
    expect(handling(req)).toBe('toast-off');
    req.flush({ id: 13 });

    api.setSemanticCatalog(13, false).subscribe();
    const off = http.expectOne('/api/v2/system/service/13');
    expect(off.request.body).toEqual({ config: { semantic_catalog: false } });
    off.flush({ id: 13 });
  });

  it('request(): an entry by id, or a definition, with its params', () => {
    const got: unknown[] = [];
    const built = {
      method: 'GET',
      path: 'claims/_table/members',
      query: { limit: 10 },
    };
    api.request('my claims', { id: 14 }).subscribe(r => got.push(r));
    const byId = http.expectOne(`${CATALOG}/my%20claims/_request`);
    expect(byId.request.method).toBe('POST');
    expect(byId.request.body).toEqual({ id: 14, params: {} });
    expect(handling(byId)).toBe('toast-off');
    byId.flush(built);
    expect(got).toEqual([built]);

    const target = {
      kind: 'metric' as SemanticKind,
      definition: { table: 't', aggregates: [] } as SemanticDefinition,
    };
    api.request('claims', target, { since: '2025-01-01' }, 50).subscribe();
    const unsaved = http.expectOne(`${CATALOG}/claims/_request`);
    expect(unsaved.request.body).toEqual({
      ...target,
      params: { since: '2025-01-01' },
      limit: 50,
    });
    unsaved.flush(built);
  });

  it('run(): an ordinary read, whose row keys stay column names', () => {
    const got: unknown[] = [];
    api
      .run({
        method: 'GET',
        path: 'claims/_table/Appeal%20Letters',
        query: {
          filter: "outcome = 'a+b & c'",
          limit: 10,
          include_count: true,
        },
      })
      .subscribe(r => got.push(r));
    const req = http.expectOne(
      r => r.url === '/api/v2/claims/_table/Appeal%20Letters'
    );
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('include_count')).toBe('true');
    expect(req.request.urlWithParams).toContain('a%2Bb%20%26%20c');
    expect(req.request.context.get(VERBATIM_KEYS)).toBe(true);
    expect(handling(req)).toBe('toast-off');
    req.flush({ resource: [{ plan_code: 'G' }], meta: { count: 1500 } });

    api
      .run({ method: 'GET', path: 'claims/_table/x', query: {} })
      .subscribe(r => got.push(r));
    http
      .expectOne('/api/v2/claims/_table/x')
      .flush(
        { resource: [] },
        { headers: { 'X-DreamFactory-Masking-Rewrites': 'filter:full%20name' } }
      );
    expect(got).toEqual([
      { rows: [{ plan_code: 'G' }], count: 1500, masking: null },
      {
        rows: [],
        count: null,
        masking: { filter: ['full name'], sort: null, more: 0 },
      },
    ]);
  });

  it('tables(): sorted names, or null (not []) when the list fails', () => {
    const got: unknown[] = [];
    api.tables('db').subscribe(t => got.push(t));
    http
      .expectOne(r => r.url.endsWith('/db/_schema'))
      .flush({ resource: [{ name: 'b' }, { name: 'a' }] });
    api.tables('db').subscribe(t => got.push(t));
    http
      .expectOne(r => r.url.endsWith('/db/_schema'))
      .flush({}, { status: 500, statusText: 'err' });
    expect(got).toEqual([['a', 'b'], null]);
  });

  it('tables() and table(): API names, read by database name', () => {
    const got: unknown[] = [];
    api.tables('db').subscribe(t => got.push(t));
    http
      .expectOne(r => r.url.endsWith('/db/_schema'))
      .flush({
        resource: [
          { name: 'members', alias: 'people' },
          { name: 'Order Details', alias: null },
        ],
      });
    api.table('db', 'people').subscribe(t => got.push(t));
    http
      .expectOne(r => r.url.endsWith('/db/_schema/members'))
      .flush({
        field: [{ name: 'id' }, { name: 'name', alias: 'fullName' }],
        related: [
          { name: 'claims_by_member_id', alias: 'memberClaims' },
          { name: 'notes_by_member_id', alias: null },
        ],
      });
    api.table('db', 'Order Details').subscribe(t => got.push(t));
    http
      .expectOne(r => r.url.endsWith('/db/_schema/Order%20Details'))
      .flush({});
    expect(got).toEqual([
      ['Order Details', 'people'],
      {
        fields: ['id', 'fullName'],
        related: ['memberClaims', 'notes_by_member_id'],
      },
      { fields: [], related: [] },
    ]);
  });

  it('table(): the description of a column, or else its comment', () => {
    let got: unknown;
    api.table('db', 'loan').subscribe(t => (got = t?.descriptions));
    http
      .expectOne(r => r.url.endsWith('/db/_schema/loan'))
      .flush({
        field: [
          { name: 'id', description: null, comment: ' ' },
          { name: 'state', description: null, comment: 'C current' },
          { name: 'bps', alias: 'rate', description: 'Rate', comment: 'x' },
        ],
      });
    expect(got).toEqual({ state: 'C current', rate: 'Rate' });
  });

  it('aiConnections(): a 403 is "forbidden", not an empty list', () => {
    const got: unknown[] = [];
    api.aiConnections().subscribe(r => got.push(r));
    http.expectOne(r => r.url.endsWith('/system/service')).flush({}, forbidden);
    api.aiConnections().subscribe(r => got.push(r));
    http
      .expectOne(r => r.url.endsWith('/system/service'))
      .flush({}, { status: 500, statusText: 'err' });
    api.aiConnections().subscribe(r => got.push(r));
    http
      .expectOne(r => r.url.endsWith('/system/service'))
      .flush({ resource: [{ id: 1, name: 'ai' }] });
    expect(got).toEqual([
      { rows: [], error: 'forbidden' },
      { rows: [], error: 'failed' },
      { rows: [{ id: 1, name: 'ai' }], error: null },
    ]);
  });
});
