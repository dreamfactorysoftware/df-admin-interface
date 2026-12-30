import { signal } from '@angular/core';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { DfRulesService } from 'src/app/shared/rules/df-rules.service';
import { McpBackendService } from './mcp-effective';
import { McpPaidService, apisOf, labelsOf } from './mcp-paid.service';

const db = (name: string, type = 'mysql'): McpBackendService => ({
  name,
  label: name.toUpperCase(),
  kind: 'db',
  type,
  active: true,
});

describe('databases that send a bill for each use', () => {
  const apis: Record<string, object> = {
    told: { name: 'told', type: 'pgsql', charged: true },
  };
  const rules = {
    state: signal('ready'),
    book: () => ({ api: (name: string) => apis[name] ?? null }),
    tables: jest.fn(() => ({ state: 'ready', names: ['one'] })),
    readTables: jest.fn(),
  };
  let paid: McpPaidService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [{ provide: DfRulesService, useValue: rules }],
    });
    paid = TestBed.inject(McpPaidService);
  });

  it('goes by what the server says, else by the type', () => {
    expect(paid.costs(db('told'))).toBe(true);
    expect(paid.costs(db('house', 'snowflake'))).toBe(true);
    expect(paid.costs(db('shop'))).toBe(false);
    // Not known: then it could.
    expect(paid.costs({ name: 'other' })).toBe(true);
  });

  it('asks once, and still knows that it costs', () => {
    const house = db('house', 'snowflake');
    expect(paid.asksFirst(house)).toBe(true);
    paid.agree([house]);
    expect(paid.asksFirst(house)).toBe(false);
    expect(paid.costs(house)).toBe(true);
    expect(paid.asksFirst(db('told'))).toBe(true);
  });

  it.each([
    ['shop', 'mysql', false],
    ['house', 'snowflake', true],
    ['gone', null, true],
  ])('reads the type of %s from its record', (name, type, asks) => {
    jest.spyOn(paid, 'whenKnown').mockReturnValue(of(true));
    const got: boolean[] = [];
    paid.asksFirstBy(name).subscribe(one => got.push(one));
    TestBed.inject(HttpTestingController)
      .expectOne(({ url }) => url.endsWith('/system/service'))
      .flush({ resource: type ? [{ name, type }] : [] });
    expect(got).toEqual([asks]);
  });

  it('takes the tables from the list the server keeps, or none', () => {
    const got: unknown[] = [];
    paid.keptTables('told').subscribe(names => got.push(names));
    paid.keptTables('house').subscribe(names => got.push(names));
    expect(got).toContain(null);
    expect(rules.readTables).not.toHaveBeenCalled();
  });

  it('knows which databases a call can reach', () => {
    const all = [db('crm'), db('crm_old'), { ...db('files'), kind: 'file' }];
    const names = (tool: string, args = {}) =>
      apisOf(tool, args, all as McpBackendService[]).map(({ name }) => name);
    expect(names('get_table_data', { service: 'crm' })).toEqual(['crm']);
    expect(names('crm_old_get_tables')).toEqual(['crm_old']);
    expect(names('all_get_tables')).toEqual(['crm', 'crm_old']);
    expect(names('get_table_data')).toEqual(['crm', 'crm_old']);
    expect(names('list_apis')).toEqual([]);
    expect(labelsOf([db('a'), db('b')])).toBe('A and B');
  });
});
