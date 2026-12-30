import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { Subject, of, throwError } from 'rxjs';
import { DfSemanticIndexComponent } from './df-semantic-index.component';
import { SemanticCatalogApiService } from './semantic-catalog-api.service';
import { SemanticMcpServer, SemanticOverviewRow } from './semantic-catalog';
import { translocoEn } from './semantic-i18n.testing';

const db = (
  service: string,
  label: string | null,
  counts: SemanticOverviewRow['counts'] = {}
): SemanticOverviewRow => ({ service, label, type: 'pgsql', counts });

const server = (over: Partial<SemanticMcpServer>): SemanticMcpServer => ({
  id: 1,
  name: 'agent',
  label: 'Data agent',
  isActive: true,
  semanticCatalog: true,
  exposes: ['claims_prod'],
  ...over,
});

const CLAIMS = db('claims_prod', 'Claims', {
  term: { draft: 2, approved: 11, stale: 1 },
  metric: { approved: 3, stale: 1 },
});
const LENDING = db('lending', 'Lending');

describe('DfSemanticIndexComponent', () => {
  let fixture: ComponentFixture<DfSemanticIndexComponent>;
  let navigate: jest.SpyInstance;
  const api = { overview: jest.fn(), mcpServers: jest.fn() };

  beforeEach(async () => {
    api.overview.mockReset().mockReturnValue(of([CLAIMS, LENDING]));
    api.mcpServers.mockReset().mockReturnValue(of([server({})]));
    await TestBed.configureTestingModule({
      imports: [
        DfSemanticIndexComponent,
        RouterTestingModule,
        TranslocoTestingModule.forRoot(translocoEn),
      ],
      providers: [
        provideNoopAnimations(),
        { provide: SemanticCatalogApiService, useValue: api },
      ],
    }).compileComponents();
    navigate = jest
      .spyOn(TestBed.inject(Router), 'navigate')
      .mockResolvedValue(true);
  });

  function create(): void {
    fixture = TestBed.createComponent(DfSemanticIndexComponent);
    fixture.detectChanges();
  }

  const el = () => fixture.nativeElement as HTMLElement;
  const byTestId = (id: string) =>
    el().querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const text = (node: Element | null) =>
    (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const tableRows = () =>
    Array.from(el().querySelectorAll('[data-testid="semantic-index-row"]'));
  const cells = (row: Element) => Array.from(row.children).map(text);
  const headers = () =>
    Array.from(el().querySelectorAll('thead th[scope="col"]')).map(text);

  function search(value: string): void {
    const input = byTestId('semantic-index-search') as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  it('shows what waits, what is approved and who sends it, per database', () => {
    create();
    expect(headers()).toEqual(['Database', 'Drafts', 'Approved', 'Agents']);
    expect(tableRows().map(cells)).toEqual([
      ['Claims claims_prod', '4 2 out of date', '14', 'Data agent'],
      ['Lending', '0', '0', 'Off'],
    ]);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('makes each row one link to the database', () => {
    create();
    const links = tableRows().map(r => r.querySelectorAll('a'));
    expect(links.map(a => a.length)).toEqual([1, 1]);
    expect(links[0][0].getAttribute('href')).toBe(
      '/ai/semantic-catalog/claims_prod'
    );
  });

  it('puts databases with something to review first, then sorts by name', () => {
    api.overview.mockReturnValue(
      of([
        db('c', 'Zinc', { term: { draft: 1 } }),
        db('b', 'db 10'),
        db('a', 'DB 2'),
        db('d', 'Argon', { term: { stale: 1 } }),
      ])
    );
    create();
    expect(tableRows().map(r => r.getAttribute('data-service'))).toEqual([
      'd',
      'c',
      'a',
      'b',
    ]);
  });

  it('names only servers that are active, expose the database and send it', () => {
    api.mcpServers.mockReturnValue(
      of([
        server({ id: 1, label: 'Everything', exposes: null }),
        server({ id: 2, label: 'Paused', isActive: false }),
        server({ id: 3, label: 'Not sending', semanticCatalog: false }),
        server({ id: 4, label: 'Claims bot' }),
      ])
    );
    create();
    expect(tableRows().map(r => cells(r)[3])).toEqual([
      'Everything, Claims bot',
      'Everything · nothing approved yet',
    ]);
  });

  it('has no Agents column for a user who cannot list services', () => {
    api.mcpServers.mockReturnValue(of(null));
    create();
    expect(headers()).toEqual(['Database', 'Drafts', 'Approved']);
    expect(cells(tableRows()[0])).toHaveLength(3);
  });

  it('does not say Off before the servers are known', () => {
    const servers = new Subject<SemanticMcpServer[]>();
    api.mcpServers.mockReturnValue(servers);
    create();
    expect(cells(tableRows()[1])[3]).toBe('');
    servers.next([]);
    fixture.detectChanges();
    expect(cells(tableRows()[1])[3]).toBe('Off');
  });

  it('opens the only database directly, without a step to come Back to', () => {
    api.overview.mockReturnValue(of([CLAIMS]));
    create();
    expect(navigate).toHaveBeenCalledWith(
      ['/ai/semantic-catalog', 'claims_prod'],
      {
        replaceUrl: true,
      }
    );
    // No flash of a one-row table on the way.
    expect(byTestId('semantic-index')).toBeNull();
    expect(byTestId('semantic-index-loading')).toBeTruthy();
  });

  it('does not pull a user back who left before the answer came', () => {
    const rows = new Subject<SemanticOverviewRow[]>();
    api.overview.mockReturnValue(rows);
    create();
    expect(byTestId('semantic-index-loading')).toBeTruthy();
    fixture.destroy();
    rows.next([CLAIMS]);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('offers to create a database when there is none', () => {
    api.overview.mockReturnValue(of([]));
    create();
    expect(byTestId('semantic-index-empty')).toBeTruthy();
    expect(byTestId('semantic-index-create')?.getAttribute('href')).toBe(
      '/api-connections/api-types/database/create'
    );
  });

  it.each([
    [404, 'semantic-index-missing', 'The semantic catalog is not installed'],
    [
      403,
      'semantic-index-forbidden',
      'Your role can’t open the semantic catalog',
    ],
  ])('says why it cannot open (HTTP %d)', (status, testId, message) => {
    api.overview.mockReturnValue(throwError(() => ({ status })));
    create();
    expect(text(byTestId(testId))).toBe(message);
    expect(byTestId('semantic-index')).toBeNull();
  });

  it('retries after a failure', () => {
    api.overview.mockReturnValue(throwError(() => ({ status: 500 })));
    create();
    const retry = byTestId('semantic-index-failed')!.querySelector('button')!;
    expect(text(retry)).toBe('Try again');
    api.overview.mockReturnValue(of([CLAIMS, LENDING]));
    retry.click();
    fixture.detectChanges();
    expect(byTestId('semantic-index-failed')).toBeNull();
    expect(tableRows()).toHaveLength(2);
  });

  describe('with many databases', () => {
    const many = (n: number) =>
      Array.from({ length: n }, (_, i) => db(`db_${i}`, `Region ${i}`));

    it('has a search only from nine databases up', () => {
      api.overview.mockReturnValue(of(many(8)));
      create();
      expect(byTestId('semantic-index-search')).toBeNull();
      api.overview.mockReturnValue(of(many(9)));
      create();
      expect(byTestId('semantic-index-search')).toBeTruthy();
    });

    it('finds by label or by API name, and says when nothing matches', () => {
      api.overview.mockReturnValue(of(many(300)));
      create();
      expect(tableRows()).toHaveLength(300);
      search(' REGION 299 ');
      expect(tableRows()).toHaveLength(1);
      search('db_12');
      expect(tableRows()).toHaveLength(11);
      expect(text(byTestId('semantic-index-none'))).toBe('');
      search('nowhere');
      expect(byTestId('semantic-index')).toBeNull();
      expect(text(byTestId('semantic-index-none'))).toBe(
        'No databases match “nowhere”.'
      );
      // The box stays, so the search can be changed.
      expect(byTestId('semantic-index-search')).toBeTruthy();
    });
  });
});
