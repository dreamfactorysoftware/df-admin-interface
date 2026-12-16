import { TestBed } from '@angular/core/testing';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { SemanticCatalogApiService } from './semantic-catalog-api.service';

describe('SemanticCatalogApiService', () => {
  let api: SemanticCatalogApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    api = TestBed.inject(SemanticCatalogApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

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

  it('servedOverMcp(): only an active service that exposes the database with the switch on', () => {
    const got: unknown[] = [];
    const ask = (...resource: unknown[]) => {
      api.servedOverMcp('db').subscribe(r => got.push(r));
      http
        .expectOne(r => r.url.endsWith('/system/service'))
        .flush({ resource });
    };
    const on = { semanticCatalog: true, exposedServices: ['db'] };
    ask();
    ask({ isActive: true, config: { ...on, semanticCatalog: false } });
    ask({ isActive: true, config: { ...on, exposedServices: ['other'] } });
    ask({ isActive: false, config: on });
    ask({ isActive: true, config: null }, { isActive: true, config: on });
    ask({ isActive: true, config: { ...on, exposedServices: ['DB'] } });
    ask({ isActive: true, config: { ...on, exposedServices: [] } });
    ask({
      isActive: true,
      config: { ...on, exposedServices: [], scopeTools: false },
    });
    api.servedOverMcp('db').subscribe(r => got.push(r));
    http
      .expectOne(r => r.url.endsWith('/system/service'))
      .flush({}, { status: 403, statusText: 'Forbidden' });
    expect(got).toEqual([
      false,
      false,
      false,
      false,
      true,
      true,
      false,
      true,
      null,
    ]);
  });

  it('aiConnections(): a 403 is "forbidden", not an empty list', () => {
    const got: unknown[] = [];
    api.aiConnections().subscribe(r => got.push(r));
    http
      .expectOne(r => r.url.endsWith('/system/service'))
      .flush({}, { status: 403, statusText: 'Forbidden' });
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
