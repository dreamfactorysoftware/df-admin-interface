import { TableReadersService } from 'src/app/adf-data-explorer/services/table-readers.service';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import {
  BehaviorSubject,
  EMPTY,
  NEVER,
  Observable,
  Subject,
  of,
  throwError,
} from 'rxjs';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import * as file from 'src/app/shared/utilities/file';
import { DfSemanticCatalogComponent } from './df-semantic-catalog.component';
import { DfSemanticDraftDialogComponent } from './df-semantic-draft-dialog.component';
import { DfSemanticEntryDialogComponent } from './df-semantic-entry-dialog.component';
import { DfSemanticImportDialogComponent } from './df-semantic-import-dialog.component';
import { DfSemanticPreviewDialogComponent } from './df-semantic-preview-dialog.component';
import {
  SemanticEntry,
  SemanticMcpServer,
  SemanticOverviewRow,
} from './semantic-catalog';
import { SemanticCatalogApiService } from './semantic-catalog-api.service';
import { translocoEn } from './semantic-i18n.testing';

function entry(id: number, over: Partial<SemanticEntry> = {}): SemanticEntry {
  return {
    id,
    service: 'db',
    kind: 'term',
    name: `term_${String(id).padStart(4, '0')}`,
    description: null,
    definition: { meaning: `meaning ${id}` },
    status: 'draft',
    source: 'manual',
    stale_reason: null,
    approved_date: null,
    approved_by_id: null,
    created_date: '',
    last_modified_date: '',
    ...over,
  };
}

const approved = (id: number, over: Partial<SemanticEntry> = {}) =>
  entry(id, { status: 'approved', ...over });

function server(over: Partial<SemanticMcpServer> = {}): SemanticMcpServer {
  return {
    id: 7,
    name: 'agent',
    label: 'Data agent',
    isActive: true,
    semanticCatalog: true,
    exposes: ['db'],
    ...over,
  };
}

const overviewRow = (
  service: string,
  label: string,
  approvedTerms = 0
): SemanticOverviewRow => ({
  service,
  label,
  type: 'pgsql',
  counts: approvedTerms ? { term: { approved: approvedTerms } } : {},
});

const httpError = (status: number, message = `error ${status}`) =>
  throwError(() => ({ status, raw: { error: { message } } }));

/** Who may connect is worked out in semantic-reach. */
const sources$ = NEVER;

describe('DfSemanticCatalogComponent', () => {
  let fixture: ComponentFixture<DfSemanticCatalogComponent>;
  let component: DfSemanticCatalogComponent;
  let api: Record<string, jest.Mock>;
  let dialog: { open: jest.Mock; openDialogs: unknown[] };
  let snackbar: { openSnackBar: jest.Mock; setPageLabel: jest.Mock };
  let params: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  /** What the confirmation dialog answers. */
  let agree: boolean;
  /** What the address says beside the database. */
  let from: Record<string, string> = {};
  afterEach(() => (from = {}));

  interface Setup {
    entries?: SemanticEntry[];
    list?: () => Observable<SemanticEntry[]>;
    servers?: SemanticMcpServer[] | null;
    overview?: () => Observable<SemanticOverviewRow[]>;
    comments?: () => Observable<unknown>;
    /** Open the dialogs for real. */
    realDialog?: boolean;
  }

  function setup(o: Setup = {}) {
    api = {
      list: jest.fn(o.list ?? (() => of(o.entries ?? []))),
      mcpServers: jest.fn(() =>
        of(o.servers === undefined ? [server()] : o.servers)
      ),
      overview: jest.fn(
        o.overview ?? (() => of([overviewRow('db', 'Claims database')]))
      ),
      seedDryRun: jest.fn(o.comments ?? (() => of({ entries: [] }))),
      seed: jest.fn(),
      approve: jest.fn((_: string, id: number) =>
        of({
          ...component.entries().find(e => e.id === id)!,
          status: 'approved',
          stale_reason: null,
        })
      ),
      unapprove: jest.fn((_: string, id: number) =>
        of({ ...component.entries().find(e => e.id === id)!, status: 'draft' })
      ),
      remove: jest.fn((_: string, id: number) => of({ id })),
      validate: jest.fn(),
      export: jest.fn(),
      tables: jest.fn(() => of(['orders'])),
      table: jest.fn(() => of({ fields: ['id'], related: [] })),
      preview: jest.fn(() => of(null)),
      aiConnections: jest.fn(() => of({ rows: [], error: null })),
      setSemanticCatalog: jest.fn(() => of({})),
    };
    agree = true;
    dialog = {
      open: jest.fn(() => ({ afterClosed: () => of(agree) })),
      openDialogs: [],
    };
    snackbar = { openSnackBar: jest.fn(), setPageLabel: jest.fn() };
    params = new BehaviorSubject(convertToParamMap({ service: 'db' }));
    TestBed.configureTestingModule({
      imports: [
        HttpClientTestingModule,
        DfSemanticCatalogComponent,
        NoopAnimationsModule,
        RouterTestingModule,
        TranslocoTestingModule.forRoot(translocoEn),
      ],
      providers: [
        { provide: SemanticCatalogApiService, useValue: api },
        { provide: DfSnackbarService, useValue: snackbar },
        { provide: TableReadersService, useValue: { sources: () => sources$ } },
        {
          provide: ActivatedRoute,
          useValue: {
            paramMap: params,
            snapshot: { queryParamMap: convertToParamMap(from) },
          },
        },
      ],
    });
    if (!o.realDialog) {
      TestBed.overrideProvider(MatDialog, { useValue: dialog });
    }
    fixture = TestBed.createComponent(DfSemanticCatalogComponent);
    component = fixture.componentInstance;
    // Focus only works on elements that are in the document.
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
  }

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
    fixture.nativeElement.remove();
  });

  const root = () => fixture.nativeElement as HTMLElement;
  const q = (id: string, from: ParentNode = root()) =>
    from.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const qa = (id: string, from: ParentNode = root()) =>
    Array.from(from.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`));
  const left = () => q('semantic-drafts')!;
  const right = () => q('semantic-agents')!;
  const text = (el: Element | null) =>
    (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const heading = (side: HTMLElement) => text(side.querySelector('h2'));
  const names = (side: HTMLElement) =>
    qa('semantic-row', side).map(r => r.getAttribute('data-name'));
  const row = (id: number) =>
    root().querySelector<HTMLElement>(`[data-entry="${id}"]`)!;
  const toasts = () =>
    snackbar.openSnackBar.mock.calls.map(([message, type]) => [type, message]);
  const search = (value: string) => {
    const input = q('semantic-search') as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  const click = (el: HTMLElement | null) => {
    el!.focus();
    el!.click();
    fixture.detectChanges();
  };
  /** Opens a row's menu (or the page's, or Add) and picks an item. */
  const pick = (trigger: HTMLElement | null, item: string) => {
    click(trigger);
    click(q(item, document));
  };

  describe('opening a database', () => {
    it('titles the page with the label of the database', () => {
      setup({ entries: [approved(1)] });
      expect(api['list']).toHaveBeenCalledWith('db');
      expect(snackbar.setPageLabel).toHaveBeenCalledWith(
        TestBed.inject(Router).url,
        'Claims database'
      );
    });

    it('falls back to the name', () => {
      setup({ entries: [approved(1)], overview: () => of([]) });
      expect(snackbar.setPageLabel.mock.calls[0][1]).toBe('db');
    });

    it('works without the list of databases', () => {
      setup({ entries: [approved(1)], overview: () => httpError(500) });
      expect(names(right())).toEqual(['term_0001']);
    });

    it('starts over when the route changes to another database', () => {
      setup({ entries: [approved(1), entry(2)] });
      search('term');
      api['list'].mockReturnValue(of([approved(9, { service: 'other' })]));
      params.next(convertToParamMap({ service: 'other' }));
      fixture.detectChanges();
      expect(api['list']).toHaveBeenLastCalledWith('other');
      expect(component.query()).toBe('');
      expect(names(right())).toEqual(['term_0009']);
    });

    it('drops an answer that arrives after the route moved on', () => {
      const slow = new Subject<SemanticEntry[]>();
      setup({ list: () => slow });
      expect(q('semantic-drafts')).toBeNull();
      expect(root().querySelector('df-skeleton')).not.toBeNull();
      api['list'].mockReturnValue(of([]));
      params.next(convertToParamMap({ service: 'other' }));
      slow.next([approved(1)]);
      slow.complete();
      fixture.detectChanges();
      expect(component.entries()).toEqual([]);
    });
  });

  describe('when it cannot be opened', () => {
    it('shows the server message and retries', () => {
      setup({ list: () => httpError(500, 'boom') });
      expect(text(q('semantic-error'))).toContain('boom');
      expect(q('semantic-error')!.getAttribute('role')).toBe('alert');
      api['list'].mockReturnValue(of([approved(1)]));
      click(q('semantic-error')!.querySelector('button'));
      expect(q('semantic-error')).toBeNull();
      expect(names(right())).toEqual(['term_0001']);
    });

    it('403: the role has no access', () => {
      setup({ list: () => httpError(403) });
      expect(text(q('semantic-forbidden'))).toContain(
        'Your role can’t open this catalog'
      );
    });

    it('reads nothing of a database that costs money before a yes', () => {
      setup({
        overview: () =>
          of([{ ...overviewRow('db', 'Sales'), type: 'snowflake' }]),
      });
      expect(api['seedDryRun']).not.toHaveBeenCalled();
      expect(api['tables']).not.toHaveBeenCalled();
      const yes = fixture.nativeElement.querySelector(
        '[data-testid="semantic-gaps-agree"]'
      );
      expect(yes).not.toBeNull();
      yes.click();
      expect(api['tables']).toHaveBeenCalledWith('db');
    });

    it('waits for the kind of database before it lists its tables', () => {
      const overview = new Subject<SemanticOverviewRow[]>();
      setup({ entries: [approved(1)], overview: () => overview });
      dialog.open.mockReturnValue({ afterClosed: () => EMPTY });
      component.add('metric');
      expect(api['tables']).not.toHaveBeenCalled();
      expect(dialog.open).not.toHaveBeenCalled();
      overview.next([overviewRow('db', 'Claims')]);
      expect(api['tables']).toHaveBeenCalledWith('db');
      expect(dialog.open).toHaveBeenCalled();
    });

    it('404 for the catalog and the overview: not installed', () => {
      setup({ list: () => httpError(404), overview: () => httpError(404) });
      expect(text(q('semantic-missing'))).toContain('is not installed');
      expect(q('semantic-not-found')).toBeNull();
    });

    it.each([
      [404, 'unknown name'],
      [400, 'a service that is not a database'],
    ])('%i with an overview: %s', status => {
      setup({
        list: () => httpError(status),
        overview: () => of([overviewRow('claims', 'Claims')]),
      });
      expect(text(q('semantic-not-found'))).toContain(
        'There is no database named “db”'
      );
      const go = jest
        .spyOn(TestBed.inject(Router), 'navigate')
        .mockResolvedValue(true);
      click(q('semantic-not-found')!.querySelector('button'));
      expect(go).toHaveBeenCalledWith(['/ai/semantic-catalog']);
    });

    it('a 404 for a database that is listed is an error, not "no such database"', () => {
      setup({ list: () => httpError(404, 'gone for a moment') });
      expect(text(q('semantic-error'))).toContain('gone for a moment');
    });
  });

  describe('the two sides', () => {
    it('puts what waits for review left and what agents get right', () => {
      setup({
        entries: [
          approved(1),
          entry(2),
          entry(3, { status: 'stale', stale_reason: 'orders.foo is gone' }),
        ],
      });
      expect(heading(left())).toBe('Drafts 2');
      expect(names(left())).toEqual(['term_0003', 'term_0002']);
      expect(heading(right())).toBe('For agents 1');
      expect(names(right())).toEqual(['term_0001']);
      expect(q('semantic-approve', right())).toBeNull();
    });

    it('orders the groups, what is out of date first and terms last', () => {
      setup({
        entries: [
          entry(1),
          entry(2, { kind: 'note', definition: { text: 'x' } }),
          entry(3, {
            kind: 'query',
            definition: { question: 'q', table: 't' },
          }),
          entry(4, {
            kind: 'metric',
            definition: { table: 't', aggregates: [] },
          }),
          entry(5, { status: 'stale' }),
        ],
      });
      expect(
        Array.from(left().querySelectorAll('h3')).map(h => text(h))
      ).toEqual(['Out of date', 'Metrics', 'Queries', 'Notes', 'Terms']);
    });

    it.each<[string, Setup, string]>([
      ['a server sends it', {}, 'For agents 1'],
      [
        'the switch is off',
        { servers: [server({ semanticCatalog: false })] },
        'Agents don’t see these 1',
      ],
      [
        'the server that sends it is not running',
        { servers: [server({ isActive: false })] },
        'Agents don’t see these 1',
      ],
      [
        'the server that sends it serves another database',
        { servers: [server({ exposes: ['other'] })] },
        'Agents don’t see these 1',
      ],
      ['there is no server', { servers: [] }, 'Agents don’t see these 1'],
      ['servers cannot be listed', { servers: null }, 'Approved 1'],
    ])('tells the truth when %s', (_, o, title) => {
      setup({ entries: [approved(1)], ...o });
      expect(heading(right())).toBe(title);
    });

    it('agents see nothing until something is approved, switch or not', () => {
      setup({ entries: [entry(1)] });
      expect(heading(right())).toBe('Agents see nothing yet');
      expect(q('semantic-switch')).not.toBeNull();
    });

    it('shows 25 of a group, then all of it', () => {
      setup({
        entries: Array.from({ length: 1000 }, (_, i) => approved(i + 1)),
      });
      expect(names(right())).toHaveLength(25);
      const all = q('semantic-show-all')!;
      expect(text(all)).toBe('Show all 1000');
      click(all);
      expect(names(right())).toHaveLength(1000);
      expect(q('semantic-show-all')).toBeNull();
      // The button is gone: focus is on the first row it added.
      expect(document.activeElement).toBe(q('semantic-edit', row(26)));
    });
  });

  describe('adding', () => {
    const ways = (from: ParentNode) =>
      Array.from(
        from.querySelectorAll<HTMLElement>('[data-testid^="semantic-add-"]')
      ).map(text);
    /** The ways behind the Add button. */
    const menuWays = () => {
      click(q('semantic-add'));
      return ways(document);
    };

    it('an empty catalog offers every way, with what the comments would give', () => {
      setup({
        comments: () => of({ entries: [{}, {}, {}], failed: [{}] }),
      });
      expect(heading(left())).toBe('Meanings');
      expect(ways(left())).toEqual(['Use 3 comments from the database']);
      expect(ways(left().ownerDocument)).toHaveLength(1);
      click(q('semantic-add'));
      expect(ways(document).slice(1)).toEqual([
        'Draft with AI',
        'Create metric',
        'Create query',
        'Create note',
        'Create term',
        'Import JSON',
      ]);
      expect(q('semantic-search')).toBeNull();
      expect(q('semantic-page-menu')).toBeNull();
    });

    it.each<[string, () => Observable<unknown>]>([
      ['there are none', () => of({ entries: [] })],
      ['it cannot be told', () => httpError(403)],
      ['it is not known yet', () => NEVER],
    ])(
      'keeps the column comments, without a number, when %s',
      (_, comments) => {
        setup({ comments });
        expect(ways(left())).toEqual([]);
        expect(menuWays()).toHaveLength(7);
      }
    );

    it.each([
      [5, 'All 5 column comments are already in the catalog'],
      [0, 'This database has no column comments'],
    ])('says why nothing was added, of %i comments', (candidates, message) => {
      setup();
      api['seed'].mockReturnValue(
        of({ candidates, created: 0, skipped: candidates, entries: [] })
      );
      pick(q('semantic-add'), 'semantic-add-comments');
      expect(toasts()).toEqual([['warning', message]]);
    });

    it('deletes all drafts at once, and starts over with every way', () => {
      setup({
        entries: [entry(1), entry(2), approved(3)],
        comments: () => of({ entries: [{}, {}] }),
      });
      agree = false;
      pick(q('semantic-page-menu'), 'semantic-delete-all');
      expect(dialog.open.mock.calls[0][1].data.title).toBe('Delete 2 drafts?');
      expect(api['remove']).not.toHaveBeenCalled();
      agree = true;
      pick(q('semantic-page-menu'), 'semantic-delete-all');
      expect(api['remove'].mock.calls.map(c => c[1])).toEqual([1, 2]);
      expect(toasts()).toEqual([['success', '2 deleted']]);
      expect(names(right())).toEqual(['term_0003']);
      expect(ways(left())).toEqual(['Use 2 comments from the database']);
    });

    it('delete all leaves out-of-date entries, and shows what was refused', () => {
      setup({ entries: [entry(1), entry(2), entry(3, { status: 'stale' })] });
      api['remove'].mockReturnValueOnce(httpError(403, 'not allowed'));
      pick(q('semantic-page-menu'), 'semantic-delete-all');
      expect(api['remove'].mock.calls.map(c => c[1])).toEqual([1, 2]);
      expect(names(left()).sort()).toEqual(['term_0001', 'term_0003']);
      expect(text(row(1))).toContain('not allowed');
      expect(toasts()).toEqual([
        ['warning', '1 deleted, 1 could not be deleted'],
      ]);
      expect(q('semantic-delete-all')).toBeNull();
    });

    it('counts again after a delete, with the rows in place', () => {
      const answer = new Subject<unknown>();
      setup({ entries: [approved(1), approved(2)], comments: () => answer });
      pick(q('semantic-more', row(1)), 'semantic-delete');
      expect(ways(left())).toEqual([]);
      answer.next({ entries: [{}] });
      fixture.detectChanges();
      expect(ways(left())).toEqual(['Use 1 comment from the database']);
    });

    it('a second click while the comments are being added sends nothing', () => {
      const answer = new Subject<unknown>();
      setup({ comments: () => of({ entries: [{}] }) });
      api['seed'].mockReturnValue(answer);
      api['list'].mockReturnValue(of([entry(1)]));
      click(q('semantic-add-comments'));
      click(q('semantic-add-comments'));
      expect(api['seed']).toHaveBeenCalledTimes(1);
      expect(q('semantic-add-comments')!.getAttribute('aria-disabled')).toBe(
        'true'
      );
      answer.next({ created: 1, skipped: 0, entries: [] });
      fixture.detectChanges();
      expect(document.activeElement).toBe(left().querySelector('h2'));
      click(q('semantic-add'));
      expect(
        (q('semantic-add-comments', document) as HTMLButtonElement).disabled
      ).toBe(false);
    });

    it('can be used again after it failed', () => {
      setup({ entries: [approved(1)] });
      api['seed'].mockReturnValue(httpError(500));
      pick(q('semantic-add'), 'semantic-add-comments');
      pick(q('semantic-add'), 'semantic-add-comments');
      expect(api['seed']).toHaveBeenCalledTimes(2);
    });

    it('a list read before an approval does not undo it', () => {
      setup({ entries: [entry(1)] });
      const early = new Subject<SemanticEntry[]>();
      api['seed'].mockReturnValue(of({ created: 1, skipped: 0, entries: [] }));
      api['list'].mockReturnValueOnce(early);
      api['list'].mockReturnValue(of([approved(1), entry(2)]));
      pick(q('semantic-add'), 'semantic-add-comments');
      click(q('semantic-approve', row(1)));
      early.next([entry(1), entry(2)]);
      fixture.detectChanges();
      expect(api['list']).toHaveBeenCalledTimes(3);
      expect(names(right())).toEqual(['term_0001']);
      expect(names(left())).toEqual(['term_0002']);
    });

    it.each([
      [true, 2],
      [false, 1],
    ])('an AI draft given up on (%p) reads the list again', (abandoned, n) => {
      setup({ entries: [entry(1)] });
      dialog.open.mockReturnValue({
        beforeClosed: () => of(undefined),
        componentInstance: { report: null, abandoned },
      });
      pick(q('semantic-add'), 'semantic-add-ai');
      expect(api['list']).toHaveBeenCalledTimes(n);
      expect(toasts()).toEqual([]);
    });

    it('does not count for a catalog that has entries, but still offers it', () => {
      setup({ entries: [approved(1)] });
      expect(api['seedDryRun']).not.toHaveBeenCalled();
      expect(heading(left())).toBe('Nothing to confirm');
      expect(ways(left())).toEqual([]);
      expect(menuWays()).toContain('Use column comments');
    });

    it('with drafts the same ways are in the Add menu', () => {
      setup({ entries: [entry(1)] });
      expect(ways(left())).toEqual([]);
      click(q('semantic-add'));
      expect(ways(document)).toHaveLength(7);
    });

    it('opens the editor, the AI draft and the import', () => {
      setup({});
      dialog.open.mockImplementation(() => ({
        afterClosed: () => of(undefined),
        beforeClosed: () => of(undefined),
      }));
      pick(q('semantic-add'), 'semantic-add-metric');
      pick(q('semantic-add'), 'semantic-add-ai');
      pick(q('semantic-add'), 'semantic-add-import');
      expect(dialog.open.mock.calls.map(c => [c[0], c[1].data])).toEqual([
        [
          DfSemanticEntryDialogComponent,
          {
            service: 'db',
            kind: 'metric',
            entry: undefined,
            tables: ['orders'],
          },
        ],
        [DfSemanticDraftDialogComponent, { service: 'db', tables: ['orders'] }],
        [DfSemanticImportDialogComponent, { service: 'db' }],
      ]);
      // Read once by the columns on the page and once by the dialogs.
      expect(api['tables']).toHaveBeenCalledTimes(2);
    });

    it('puts a saved entry on its side', () => {
      setup({});
      dialog.open.mockReturnValue({ afterClosed: () => of(entry(5)) });
      pick(q('semantic-add'), 'semantic-add-term');
      expect(heading(left())).toBe('Drafts 1');
      dialog.open.mockReturnValue({ afterClosed: () => of(approved(6)) });
      pick(q('semantic-add'), 'semantic-add-term');
      expect(names(right())).toEqual(['term_0006']);
      expect(toasts()).toEqual([['success', 'term_0006 approved']]);
    });

    it('the first drafts take the place of the ways: focus goes to their side', () => {
      setup({ comments: () => of({ entries: [{}] }) });
      api['seed'].mockReturnValue(of({ created: 1, skipped: 0, entries: [] }));
      api['list'].mockReturnValue(of([entry(1)]));
      click(q('semantic-add-comments'));
      expect(names(left())).toHaveLength(1);
      expect(document.activeElement).toBe(left().querySelector('h2'));
    });

    it('column comments: names what could not be added and marks what is new', () => {
      setup({ entries: [entry(1)] });
      api['seed'].mockReturnValue(
        of({
          created: 2,
          skipped: 0,
          entries: [],
          failed: [{ kind: 'term', name: 'Sent On', reason: 'refused' }],
        })
      );
      api['list'].mockReturnValue(of([entry(1), entry(2), entry(3)]));
      pick(q('semantic-add'), 'semantic-add-comments');
      expect(toasts()).toEqual([
        ['warning', '2 added to drafts, 1 skipped: Sent On: refused'],
      ]);
      expect(names(left())).toHaveLength(3);
      expect(
        [1, 2, 3].map(i => row(i).classList.contains('entry--fresh'))
      ).toEqual([false, true, true]);
    });

    it('a failure is said, not swallowed', () => {
      setup({ entries: [entry(1)] });
      api['seed'].mockReturnValue(httpError(403, 'needs PATCH'));
      pick(q('semantic-add'), 'semantic-add-comments');
      expect(toasts()).toEqual([['error', 'needs PATCH']]);
      expect(component.working()).toBe(0);
    });

    it('an AI draft that was closed with Escape still counts', () => {
      setup({ entries: [entry(1)] });
      dialog.open.mockReturnValue({
        beforeClosed: () => of(undefined),
        componentInstance: {
          report: { created: 2, rejected: [{}], failed: [{}] },
        },
      });
      api['list'].mockReturnValue(of([entry(1), entry(2)]));
      pick(q('semantic-add'), 'semantic-add-ai');
      expect(toasts()).toEqual([['warning', '2 added to drafts, 2 rejected']]);
      expect(names(left())).toHaveLength(2);
    });

    it('an import is summed up without the zeros', () => {
      setup({ entries: [entry(1)] });
      dialog.open.mockReturnValue({
        beforeClosed: () =>
          of({
            created: 0,
            updated: 2,
            unchanged: 3,
            approved: 0,
            failed: [{}],
          }),
      });
      pick(q('semantic-add'), 'semantic-add-import');
      expect(toasts()).toEqual([
        ['warning', '2 updated, 3 unchanged, 1 failed'],
      ]);
      expect(api['list']).toHaveBeenCalledTimes(2);
    });
  });

  describe('reviewing one by one', () => {
    it('approving moves the entry across and focus to the next draft', () => {
      setup({ entries: [entry(1), entry(2), entry(3)] });
      click(q('semantic-approve', row(2)));
      expect(names(right())).toEqual(['term_0002']);
      expect(row(2).classList).toContain('entry--fresh');
      expect(toasts()).toEqual([
        [
          'success',
          'term_0002 approved. It goes through Data agent, to agents whose role allows it.',
        ],
      ]);
      expect(document.activeElement).toBe(q('semantic-approve', row(3)));
      click(q('semantic-approve', row(3)));
      expect(document.activeElement).toBe(q('semantic-approve', row(1)));
      click(q('semantic-approve', row(1)));
      expect(document.activeElement).toBe(left().querySelector('h2'));
      expect(heading(left())).toBe('Nothing to confirm');
    });

    it('asks once whether agents that do not get it yet shall', () => {
      setup({
        entries: [entry(1), entry(2)],
        servers: [server({ semanticCatalog: false, exposes: ['db', 'hr'] })],
        overview: () =>
          of([overviewRow('db', 'Claims'), overviewRow('hr', 'HR', 2)]),
      });
      click(q('semantic-approve', row(1)));
      const { data } = dialog.open.mock.calls[0][1];
      expect(data.title).toBe('Approve “term_0001”?');
      expect(data.also).toEqual({
        label: 'Send what is approved to Data agent',
        note: 'Data agent also starts getting the catalogs of HR.',
        on: true,
      });
      expect(api['setSemanticCatalog'].mock.calls).toEqual([[7, true]]);
      expect(heading(right())).toContain('For agents');
      click(q('semantic-approve', row(2)));
      expect(dialog.open).toHaveBeenCalledTimes(1);
      expect(toasts().at(-1)?.[1]).toBe(
        'term_0002 approved. It goes through Data agent, to agents whose role allows it.'
      );
    });

    it('leads with the agent somebody came from, and says what it gains', () => {
      from = { server: '9' };
      setup({
        entries: [entry(1)],
        servers: [
          server({ semanticCatalog: false, label: 'Another' }),
          server({
            id: 9,
            label: 'My agent',
            semanticCatalog: false,
            hasLookup: true,
          }),
        ],
      });
      click(q('semantic-approve', row(1)));
      const { data } = dialog.open.mock.calls[0][1];
      expect(data.also.label).toContain('to My agent');
      expect(toasts().map(([, said]) => said)).toContain(
        'Switched on. My agent has one more tool, get_semantics. Connected agents get it when they reconnect.'
      );
    });

    it('says that a tool was added where one entry becomes one', () => {
      setup({
        entries: [entry(1, { kind: 'metric' })],
        servers: [server({ semanticTools: true })],
      });
      api['plannedTools'] = jest.fn(() =>
        of({ server: 'Data agent', from: 6, to: 7 })
      );
      click(q('semantic-approve', row(1)));
      expect(dialog.open.mock.calls[0][1].data.message).toContain(
        'Data agent: 6 to 7 tools.'
      );
      expect(toasts().at(-1)?.[1]).toBe(
        'term_0001 approved. It is a new tool on Data agent. Connected agents get it when they reconnect.'
      );
    });

    it('asks the same after saving and approving a single one', () => {
      setup({ servers: [server({ semanticCatalog: false })] });
      dialog.open.mockReturnValueOnce({ afterClosed: () => of(approved(1)) });
      component.openEditor('term');
      const { data } = dialog.open.mock.calls[1][1];
      expect(data.title).toBe('“term_0001” is approved');
      expect(api['setSemanticCatalog'].mock.calls).toEqual([[7, true]]);
      expect(api['approve']).not.toHaveBeenCalled();
    });

    it('sends nothing to an agent that somebody unticked', () => {
      setup({
        entries: [entry(1), entry(2)],
        servers: [server({ semanticCatalog: false })],
      });
      dialog.open.mockImplementation((_, { data }) => {
        data.also.on = false;
        return { afterClosed: () => of(true) };
      });
      click(q('semantic-approve', row(1)));
      click(q('semantic-approve', row(2)));
      expect(dialog.open).toHaveBeenCalledTimes(1);
      expect(api['approve']).toHaveBeenCalledTimes(2);
      expect(api['setSemanticCatalog']).not.toHaveBeenCalled();
    });

    it('leaves focus alone when the user went on to something else', () => {
      setup({ entries: [entry(1), entry(2)] });
      const answer = new Subject<SemanticEntry>();
      api['approve'].mockReturnValue(answer);
      click(q('semantic-approve', row(1)));
      q('semantic-search')!.focus();
      answer.next(approved(1));
      expect(document.activeElement).toBe(q('semantic-search'));
    });

    it('a refusal is announced on its row, and cleared by the next try', () => {
      setup({
        entries: [
          entry(1, { status: 'stale', stale_reason: 'orders.foo is gone' }),
        ],
      });
      expect(text(q('semantic-problem'))).toBe('orders.foo is gone');
      api['approve'].mockReturnValueOnce(httpError(400, 'Still gone'));
      click(q('semantic-approve'));
      expect(qa('semantic-problem').map(text)).toEqual(['Still gone']);
      expect(q('semantic-problem')!.getAttribute('role')).toBe('alert');
      click(q('semantic-approve'));
      expect(q('semantic-problem')).toBeNull();
      expect(names(right())).toEqual(['term_0001']);
    });

    it('a second click while the first is on its way sends nothing', () => {
      setup({ entries: [entry(1), entry(2)] });
      api['approve'].mockReturnValue(new Subject());
      click(q('semantic-approve', row(1)));
      const view = component.drafts()[0];
      component.act('approve', view);
      expect(api['approve']).toHaveBeenCalledTimes(1);
      expect(
        (q('semantic-approve', row(2)) as HTMLButtonElement).disabled
      ).toBe(false);
    });

    it('does not open an entry whose own request is on its way', () => {
      setup({ entries: [entry(1)] });
      api['approve'].mockReturnValue(new Subject());
      click(q('semantic-approve'));
      expect((q('semantic-edit') as HTMLButtonElement).disabled).toBe(true);
      component.act('edit', component.drafts()[0]);
      expect(dialog.open).not.toHaveBeenCalled();
    });

    it('an editor that stored nothing changes nothing', () => {
      setup({ entries: [entry(1)] });
      const closed = new Subject<SemanticEntry>();
      dialog.open.mockReturnValue({ afterClosed: () => closed });
      click(q('semantic-edit'));
      const opened = dialog.open.mock.calls[0][1].data.entry;
      component.entries.set([approved(1)]);
      closed.next(opened);
      fixture.detectChanges();
      expect(names(right())).toEqual(['term_0001']);
    });

    it('both sides show the description, and Run before Approve', () => {
      const more = {
        kind: 'metric' as const,
        definition: {
          table: 't',
          aggregates: [{ function: 'COUNT', field: '*' }],
        },
        description: 'Loans that are curent',
      };
      setup({ entries: [entry(1, more), approved(2, more)] });
      expect(text(row(1))).toContain('Loans that are curent');
      expect(text(row(2))).toContain('Loans that are curent');
      expect(
        Array.from(row(1).querySelectorAll('button')).map(b =>
          b.getAttribute('data-testid')
        )
      ).toEqual([
        'semantic-edit',
        'semantic-run',
        'semantic-approve',
        'semantic-more',
      ]);
      expect(q('semantic-run', row(2))!.getAttribute('aria-label')).toBe(
        'Run term_0002'
      );
    });

    it('a warning is marked as one, an info note is not', () => {
      const note = (id: number, severity: string) =>
        approved(id, { kind: 'note', definition: { text: 'x', severity } });
      setup({ entries: [note(1, 'warning'), note(2, 'info')] });
      expect(text(q('semantic-warning', row(1)))).toBe('Warning');
      expect(q('semantic-warning', row(2))).toBeNull();
    });

    it('moves back to drafts from the menu', () => {
      setup({ entries: [approved(1), approved(2)] });
      pick(q('semantic-more', row(1)), 'semantic-unapprove');
      expect(names(left())).toEqual(['term_0001']);
      expect(toasts()).toEqual([['success', 'term_0001 moved to drafts']]);
      expect(document.activeElement).toBe(q('semantic-more', row(2)));
    });

    it('"Move to drafts" is not offered to a draft', () => {
      setup({ entries: [entry(1)] });
      click(q('semantic-more'));
      expect(q('semantic-menu-edit', document)).not.toBeNull();
      expect(q('semantic-unapprove', document)).toBeNull();
    });

    it('clicking the name edits; an edit that becomes a draft says so', () => {
      setup({ entries: [approved(1)] });
      dialog.open.mockReturnValue({ afterClosed: () => of(entry(1)) });
      click(q('semantic-edit', row(1)));
      expect(dialog.open.mock.calls[0][0]).toBe(DfSemanticEntryDialogComponent);
      expect(dialog.open.mock.calls[0][1].data.entry.id).toBe(1);
      expect(names(left())).toEqual(['term_0001']);
      expect(toasts()).toEqual([['success', 'term_0001 moved to drafts']]);
    });

    it('asks before it deletes', () => {
      setup({ entries: [approved(1), entry(2)] });
      agree = false;
      pick(q('semantic-more', row(1)), 'semantic-delete');
      expect(dialog.open.mock.calls[0][1].data).toEqual({
        title: 'Delete “term_0001”?',
        message: 'Agents stop using it.',
        confirm: 'Delete',
        danger: true,
      });
      expect(api['remove']).not.toHaveBeenCalled();
      agree = true;
      pick(q('semantic-more', row(2)), 'semantic-delete');
      expect(dialog.open.mock.calls[1][1].data.message).toBe(
        'This can’t be undone.'
      );
      expect(names(left())).toEqual([]);
      expect(toasts()).toEqual([['success', 'term_0002 deleted']]);
    });

    it('does not claim agents use an entry that nobody sends', () => {
      setup({ entries: [approved(1)], servers: [] });
      pick(q('semantic-more'), 'semantic-delete');
      expect(dialog.open.mock.calls[0][1].data.message).toBe(
        'This can’t be undone.'
      );
      // The catalog is empty again: the comments can be counted.
      expect(api['seedDryRun']).toHaveBeenCalledTimes(1);
    });

    it('a late answer for another database is dropped', () => {
      setup({ entries: [entry(1)] });
      const answer = new Subject<SemanticEntry>();
      api['approve'].mockReturnValue(answer);
      click(q('semantic-approve'));
      api['list'].mockReturnValue(of([entry(2, { service: 'other' })]));
      params.next(convertToParamMap({ service: 'other' }));
      fixture.detectChanges();
      answer.next(approved(1));
      expect(toasts()).toEqual([]);
      expect(component.entries().map(e => e.id)).toEqual([2]);
    });
  });

  describe('approve all', () => {
    let pending: Array<Subject<SemanticEntry>>;

    beforeEach(() => {
      setup({
        entries: [
          entry(1),
          entry(2),
          entry(3, { status: 'stale', stale_reason: 'x is gone' }),
          approved(9),
        ],
      });
      pending = [];
      api['approve'].mockImplementation(() => {
        const s = new Subject<SemanticEntry>();
        pending.push(s);
        return s;
      });
    });

    const land = (i: number, id: number) => {
      pending[i].next(approved(id));
      pending[i].complete();
      fixture.detectChanges();
    };

    it('asks first, with the count, and does nothing on Cancel', () => {
      agree = false;
      expect(text(q('semantic-approve-all'))).toBe('Approve all 3');
      click(q('semantic-approve-all'));
      const { data } = dialog.open.mock.calls[0][1];
      expect(data.title).toBe('Approve 3 drafts?');
      expect(data.message).toBe(
        'They go through Data agent, to agents whose role allows it.'
      );
      expect(data.also).toBeUndefined();
      expect(api['approve']).not.toHaveBeenCalled();
    });

    it('sends one at a time, shows progress and locks the rows', () => {
      click(q('semantic-approve-all'));
      expect(api['approve'].mock.calls).toEqual([['db', 3]]);
      expect(text(q('semantic-approve-all-progress'))).toBe('0 of 3');
      // The button that was pressed is gone; Stop is the next thing to want.
      expect(document.activeElement).toBe(q('semantic-approve-all-stop'));
      expect(
        [...qa('semantic-approve'), ...qa('semantic-more')].every(
          b => (b as HTMLButtonElement).disabled
        )
      ).toBe(true);

      pending[0].error({ raw: { error: { message: 'x does not exist' } } });
      fixture.detectChanges();
      // Shown on its row, not announced: the summary speaks for it.
      const problem = q('semantic-problem', row(3))!;
      expect(text(problem)).toBe('x does not exist');
      expect(problem.getAttribute('role')).toBeNull();

      land(1, 1);
      expect(text(q('semantic-approve-all-progress'))).toBe('2 of 3');
      expect(names(right())).toEqual(['term_0001', 'term_0009']);
      land(2, 2);
      expect(q('semantic-approve-all-progress')).toBeNull();
      expect(toasts()).toEqual([['warning', '2 approved, 1 left to fix']]);
      expect(heading(left())).toBe('Drafts 1');
    });

    it('Stop takes effect before the next request', () => {
      click(q('semantic-approve-all'));
      click(q('semantic-approve-all-stop'));
      land(0, 3);
      expect(api['approve']).toHaveBeenCalledTimes(1);
      expect(toasts()).toEqual([['warning', 'Stopped. 1 of 3 approved']]);
      expect(document.activeElement).toBe(left().querySelector('h2'));
    });

    it('a late result does not bring back a deleted entry', () => {
      click(q('semantic-approve-all'));
      component.entries.set(component.entries().filter(e => e.id !== 3));
      land(0, 3);
      expect(component.entries().some(e => e.id === 3)).toBe(false);
    });

    it('ends when the page closes', () => {
      click(q('semantic-approve-all'));
      fixture.destroy();
      expect(pending[0].observed).toBe(false);
    });

    it('is not offered for a single draft or during a search', () => {
      search('term_0001');
      expect(q('semantic-approve-all')).toBeNull();
      search('');
      expect(q('semantic-approve-all')).not.toBeNull();
      component.entries.set([entry(1)]);
      fixture.detectChanges();
      expect(q('semantic-approve-all')).toBeNull();
    });

    it('a search cannot hide Stop', () => {
      click(q('semantic-approve-all'));
      search('term_0009');
      expect(q('semantic-approve-all-stop')).not.toBeNull();
    });
  });

  describe('search', () => {
    beforeEach(() =>
      setup({
        entries: [
          entry(1, { description: 'Only for AUDITORS' }),
          approved(2, {
            definition: { meaning: 'Refused', synonyms: ['denial'] },
          }),
          approved(3, {
            kind: 'metric',
            name: 'active members',
            definition: {
              table: 'members',
              aggregates: [{ function: 'COUNT', field: '*' }],
              filter: 'is_test = false',
            },
          }),
        ],
      })
    );

    it.each([
      ['auditors', ['term_0001'], []],
      ['DENIAL', [], ['term_0002']],
      ['is_test', [], ['active members']],
      ['count of rows', [], ['active members']],
      ['members', [], ['active members']],
    ])('“%s” filters both sides', (needle, l, r) => {
      search(needle);
      expect(names(left())).toEqual(l);
      expect(names(right())).toEqual(r);
      // The headings keep telling what is there, not what matches.
      expect(heading(right())).toBe('For agents 2');
    });

    it('says so on a side without a match, and announces the number', () => {
      search(' denial ');
      expect(text(q('semantic-no-match', left()))).toBe(
        'Nothing matches “ denial ”.'.replace(/\s+/g, ' ')
      );
      expect(q('semantic-no-match', right())).toBeNull();
      expect(text(root().querySelector('.cdk-visually-hidden'))).toBe('1 of 3');
      search('');
      expect(text(root().querySelector('.cdk-visually-hidden'))).toBe('');
    });
  });

  describe('more actions', () => {
    const menu = (item: string) => pick(q('semantic-page-menu'), item);

    it('moves what no longer matches the database left, with the reason', () => {
      setup({ entries: [approved(1), approved(2), approved(3)] });
      api['validate'].mockReturnValue(
        of({
          checked: 2,
          stale: [{ id: 1, kind: 'term', name: 'a', reason: 'orders is gone' }],
          unchecked: [{ id: 3, kind: 'term', name: 'c', reason: 'no access' }],
        })
      );
      menu('semantic-check');
      expect(names(left())).toEqual(['term_0001']);
      expect(text(q('semantic-problem', row(1)))).toBe('orders is gone');
      expect(text(q('semantic-problem', row(3)))).toBe('no access');
      expect(toasts()).toEqual([
        ['warning', '1 out of date. 1 could not be checked with your role'],
      ]);
    });

    it('says when everything still matches', () => {
      setup({ entries: [approved(1)] });
      api['validate'].mockReturnValue(of({ checked: 1, stale: [] }));
      menu('semantic-check');
      expect(toasts()).toEqual([
        ['success', 'Everything still matches the database'],
      ]);
    });

    it('shows that it is working until the check is done', () => {
      setup({ entries: [approved(1)] });
      const answer = new Subject();
      api['validate'].mockReturnValue(answer);
      menu('semantic-check');
      expect(root().querySelector('mat-progress-bar')).not.toBeNull();
      answer.error({ raw: { error: { message: 'database is down' } } });
      fixture.detectChanges();
      expect(root().querySelector('mat-progress-bar')).toBeNull();
      expect(toasts()).toEqual([['error', 'database is down']]);
    });

    it('has nothing to check while nothing is approved', () => {
      setup({ entries: [entry(1)] });
      click(q('semantic-page-menu'));
      expect(q('semantic-json-open')).toBeNull();
      expect(
        (q('semantic-check', document) as HTMLButtonElement).disabled
      ).toBe(true);
    });

    it('opens the JSON', () => {
      setup({ entries: [approved(1)] });
      click(q('semantic-json-open'));
      expect(dialog.open.mock.calls[0][0]).toBe(
        DfSemanticPreviewDialogComponent
      );
      expect(dialog.open.mock.calls[0][1].data).toMatchObject({
        service: 'db',
      });
    });

    it('exports a file', () => {
      setup({ entries: [approved(1)] });
      const save = jest
        .spyOn(file, 'saveRawAsFile')
        .mockImplementation(() => undefined);
      api['export'].mockReturnValue(of({ entries: [] }));
      menu('semantic-export');
      expect(save).toHaveBeenCalledWith(
        JSON.stringify({ entries: [] }, null, 2),
        'semantic-db.json',
        'json'
      );
    });
  });

  describe('one dialog at a time', () => {
    it('a second click while a dialog is opening or open does nothing', () => {
      setup({ entries: [entry(1), entry(2)] });
      const tables = new Subject<string[]>();
      api['tables'].mockReturnValue(tables);
      const closed = new Subject<unknown>();
      dialog.open.mockImplementation(() => {
        dialog.openDialogs = [{}];
        return { afterClosed: () => closed };
      });
      component.openEditor('term');
      component.openEditor('term');
      tables.next(['orders']);
      expect(dialog.open).toHaveBeenCalledTimes(1);
      component.approveAll();
      expect(dialog.open).toHaveBeenCalledTimes(1);
      dialog.openDialogs = [];
      closed.next(undefined);
      component.approveAll();
      expect(dialog.open).toHaveBeenCalledTimes(2);
    });

    it('another database does not wait for the tables of the last one', () => {
      setup({});
      dialog.open.mockReturnValue({ afterClosed: () => of(undefined) });
      const slow = new Subject<string[]>();
      api['tables'].mockReturnValueOnce(slow);
      component.openEditor('metric');
      params.next(convertToParamMap({ service: 'other' }));
      expect(slow.observed).toBe(false);
      expect(component.working()).toBe(0);
      component.openEditor('metric');
      expect(dialog.open).toHaveBeenCalledTimes(1);
      expect(dialog.open.mock.calls[0][1].data.service).toBe('other');
    });

    it('a failed table list is not kept: the next open asks again', () => {
      setup({ entries: [entry(1)] });
      dialog.open.mockReturnValue({ afterClosed: () => of(undefined) });
      api['tables'].mockReturnValueOnce(of(null));
      component.openEditor('metric');
      expect(dialog.open.mock.calls[0][1].data.tables).toBeNull();
      component.openEditor('metric');
      expect(dialog.open.mock.calls[1][1].data.tables).toEqual(['orders']);
    });
  });

  describe('focus after a dialog', () => {
    // The second open matters: the table list delays the first one until the
    // menu has given the focus back.
    it.each<[string, () => HTMLElement | null, string]>([
      ['the editor', () => q('semantic-add'), 'semantic-add-term'],
      ['the AI draft', () => q('semantic-add'), 'semantic-add-ai'],
      ['the import', () => q('semantic-add'), 'semantic-add-import'],
      ['editing', () => q('semantic-more', row(1)), 'semantic-menu-edit'],
      ['a question', () => q('semantic-more', row(1)), 'semantic-delete'],
    ])('%s gives it back to the menu button', async (_, trigger, item) => {
      setup({ entries: [entry(1), approved(2)], realDialog: true });
      const dialogs = TestBed.inject(MatDialog);
      const settled = async () => {
        for (let i = 0; i < 3; i++) {
          fixture.detectChanges();
          await new Promise(done => setTimeout(done));
        }
      };
      for (let i = 0; i < 2; i++) {
        pick(trigger(), item);
        await settled();
        expect(dialogs.openDialogs).toHaveLength(1);
        // jsdom draws nothing, so the dialog finds nothing to focus by itself.
        document.querySelector<HTMLElement>('mat-dialog-container')!.focus();
        dialogs.openDialogs[0].close();
        await settled();
        expect(dialogs.openDialogs).toHaveLength(0);
        expect(document.activeElement).toBe(trigger());
      }
    });
  });

  it('a switch saved in the header changes what the page says', () => {
    setup({
      entries: [approved(1)],
      servers: [server({ semanticCatalog: false })],
    });
    q('semantic-switch')!.querySelector('button')!.click();
    fixture.detectChanges();
    expect(api['setSemanticCatalog']).toHaveBeenCalledWith(7, true);
    expect(heading(right())).toBe('For agents 1');
  });
});

it('counting the column comments adds nothing', () => {
  TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
  TestBed.inject(SemanticCatalogApiService).seedDryRun('my db').subscribe();
  const { request } = TestBed.inject(HttpTestingController).expectOne(r =>
    r.url.endsWith('/system/semantic/my%20db/_seed')
  );
  expect(request.method).toBe('POST');
  expect(request.params.get('dry_run')).toBe('true');
});
