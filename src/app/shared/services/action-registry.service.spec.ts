import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, of } from 'rxjs';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { SemanticAvailabilityService } from 'src/app/adf-semantic-catalog/semantic-availability.service';
import { ActionRegistryService, PaletteItem } from './action-registry.service';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const en = require('src/assets/i18n/en.json');
const translations = TranslocoTestingModule.forRoot({
  langs: { en },
  translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
  preloadLangs: true,
});

/** Servers without df-semantic are the default here. */
const semanticAvailable$ = new BehaviorSubject(false);
const semanticProvider = {
  provide: SemanticAvailabilityService,
  useValue: { available$: semanticAvailable$ },
};

/** Command palette: Data Masking and Compliance are found by what admins type. */
describe('ActionRegistryService palette search', () => {
  let registry: ActionRegistryService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [translations],
      providers: [{ provide: HttpClient, useValue: {} }, semanticProvider],
    });
    registry = TestBed.inject(ActionRegistryService);
  });

  const ids = (q: string): string[] =>
    registry
      .query(q)
      .flatMap(g => g.items)
      .map((i: PaletteItem) => i.id);

  it.each([
    'pii',
    'phi',
    'pci',
    'mask',
    'masking',
    'redact',
    'personal data',
    'hipaa',
    'gdpr',
  ])('"%s" finds Data Masking', q => {
    expect(ids(q)).toContain('jump.data-masking');
  });

  it.each(['hipaa', 'pci', 'phi', 'gdpr', 'soc 2', 'soc2', 'iso', 'baseline'])(
    '"%s" finds Compliance',
    q => {
      expect(ids(q)).toContain('jump.compliance');
    }
  );

  it('ranks Data Masking first among pages for "pii"', () => {
    const docs = registry.query('pii').find(g => g.kind === 'doc')!;
    expect(docs.items[0].id).toBe('jump.data-masking');
  });

  it('keeps existing jumps where they were (rate limiting by "throttle")', () => {
    const docs = registry.query('throttle').find(g => g.kind === 'doc')!;
    expect(docs.items[0].id).toBe('jump.rate-limiting');
  });

  describe('Semantic Catalog', () => {
    afterEach(() => semanticAvailable$.next(false));

    it.each([
      'semantic',
      'glossary',
      'metric',
      'definition',
      'terms',
      'meaning',
    ])('"%s" puts it first among pages', q => {
      semanticAvailable$.next(true);
      const docs = registry.query(q).find(g => g.kind === 'doc')!;
      expect(docs.items[0]).toMatchObject({
        id: 'jump.semantic-catalog',
        path: '/ai/semantic-catalog',
      });
    });

    it('is not offered where the catalog cannot be opened', () => {
      expect(ids('semantic')).not.toContain('jump.semantic-catalog');
    });
  });

  describe('ranking with real objects loaded (the GOLD stack)', () => {
    // The objects dmgold lists: services, roles and apps whose names and
    // keywords hold "p…i…i" / "p…c…i" as letters in order, but never the
    // word itself.
    const rows: Record<string, unknown[]> = {
      service: [
        { id: 10, name: 'crm', label: 'CRM', type: 'pgsql' },
        { id: 11, name: 'sports', label: 'Sports', type: 'pgsql' },
        { id: 13, name: 'crm_mysql', label: 'CRM MySQL', type: 'mysql' },
        { id: 15, name: 'hr_mssql', label: 'HR', type: 'sqlsrv' },
        { id: 16, name: 'crm_mcp', label: 'CRM MCP', type: 'mcp' },
        { id: 1, name: 'api_docs', label: 'Live API Docs', type: 'swagger' },
      ],
      role: [{ id: 1, name: 'support', description: 'Support desk' }],
      app: [
        { id: 4, name: 'mobile-app', description: 'Mobile application' },
        { id: 1, name: 'admin', description: 'Admin application' },
      ],
    };

    beforeEach(() => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [translations],
        providers: [
          semanticProvider,
          {
            provide: HttpClient,
            useValue: {
              get: (url: string) =>
                of({ resource: rows[url.split('/').pop() ?? ''] ?? [] }),
            },
          },
        ],
      });
      registry = TestBed.inject(ActionRegistryService);
      registry.refresh().subscribe();
    });

    it.each(['pii', 'pci', 'phi', 'mask'])(
      '"%s" puts Data Masking first, above fuzzy matches in other groups',
      q => {
        const groups = registry.query(q);
        expect(groups[0].kind).toBe('doc');
        expect(ids(q)[0]).toBe('jump.data-masking');
      }
    );

    it('"hipaa" and "gdpr" open with the pages that name them', () => {
      for (const q of ['hipaa', 'gdpr']) {
        expect(registry.query(q)[0].kind).toBe('doc');
        expect(ids(q).slice(0, 2).sort()).toEqual([
          'jump.compliance',
          'jump.data-masking',
        ]);
      }
    });

    it('fuzzy-only groups keep their order after the strong ones', () => {
      const kinds = registry.query('pii').map(g => g.kind);
      expect(kinds[0]).toBe('doc');
      // The rest stay in the usual order: actions, services, …, keys.
      const rest = kinds.slice(1);
      const order = ['action', 'service', 'role', 'key', 'mcp'];
      expect(rest).toEqual(order.filter(k => rest.includes(k as never)));
    });

    it('a label hit keeps the usual group order (actions first)', () => {
      expect(registry.query('new').map(g => g.kind)[0]).toBe('action');
      // "role": the Create role verb (label) leads.
      expect(ids('role')[0]).toBe('verb.new-role');
      expect(registry.query('role').map(g => g.kind)).toEqual([
        'action',
        'role',
        'doc',
      ]);
      // A service whose label matches leads; verbs that only hold the
      // letters in order follow.
      expect(registry.query('crm')[0].kind).toBe('service');
    });

    it('lists recent picks under their present name, without deleted ones', () => {
      const recent = (id: string, kind: PaletteItem['kind']) =>
        registry.pushRecent({ id, kind, label: 'Old name', path: '/x' });
      recent('role.99', 'role');
      recent('service.10', 'service');
      recent('jump.api-docs', 'doc');
      expect(registry.getRecents().map(i => i.label)).toEqual([
        'API docs',
        'CRM',
      ]);
      localStorage.clear();
    });
  });

  it('opens the log files with View logs', () => {
    const logs = registry.query('view logs')[0].items[0];
    expect([logs.label, logs.path]).toEqual([
      'View logs',
      '/admin-settings/logs',
    ]);
  });
});
