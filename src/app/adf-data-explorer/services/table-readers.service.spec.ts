import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { of } from 'rxjs';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { ReaderSources } from '../table-readers';
import { TableReadersService } from './table-readers.service';

describe('TableReadersService', () => {
  let http: HttpTestingController;
  let service: TableReadersService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: DfCallersService, useValue: { all: () => of([]) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    service = TestBed.inject(TableReadersService);
  });

  const answer = (url: RegExp, body: object, status = 200) =>
    http
      .match(r => url.test(r.urlWithParams))
      .forEach(r => r.flush(body, { status, statusText: 'x' }));

  it('leaves out columns that no scan has read yet', () => {
    let scan;
    service.personal('db').subscribe(found => (scan = found));
    answer(/data_masking\/column/, {
      resource: [
        { table: 'a', column: 'email', verdict: 'masked', tier: 'identity' },
        {
          table: 'a',
          column: 'amount',
          verdict: 'review',
          tier: 'free_text',
          evidence: { lines: [{ text: 'Not scanned yet: more' }] },
        },
        { table: 'b', column: 'id', verdict: 'clear', tier: null },
      ],
    });
    expect(scan).toEqual(
      new Map([
        ['a', [{ name: 'email', tier: 'identity' }]],
        ['b', []],
      ])
    );
  });

  it('tells what is not installed from what could not be read', () => {
    let sources: ReaderSources | undefined;
    service.sources().subscribe(read => (sources = read));
    answer(/agents\/agents/, {}, 404);
    answer(/data_masking/, {}, 404);
    answer(/system\/user/, {}, 500);
    answer(/system\/(admin|role|service)/, { resource: [] });
    expect(sources?.agents).toEqual([]);
    expect(sources?.masking).toEqual({ on: false, access: null });
    expect(sources?.people).toBeNull();
    expect(sources?.servers).toEqual([]);
  });

  it('reads an MCP server by itself for what it exposes', () => {
    let sources: ReaderSources | undefined;
    service.sources().subscribe(read => (sources = read));
    answer(/type=%22mcp|type="mcp/, {
      resource: [{ id: 15, name: 'agent', label: 'Agent' }],
    });
    answer(/system\/service\/15/, {
      config: { exposedServices: ['claims'], requireRoleAccess: true },
    });
    answer(/agents|admin|user|role|service|data_masking/, { resource: [] });
    expect(sources?.servers).toEqual([
      expect.objectContaining({
        exposes: ['claims'],
        asksRole: true,
        takesKeys: true,
      }),
    ]);
  });
});
