import { LiveAnnouncer } from '@angular/cdk/a11y';
import {
  ComponentFixture,
  TestBed,
  discardPeriodicTasks,
  fakeAsync,
  tick,
} from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { Subject, of, throwError } from 'rxjs';
import { DfSemanticDraftDialogComponent } from './df-semantic-draft-dialog.component';
import { SemanticDraftReport } from './semantic-catalog';
import { SemanticCatalogApiService } from './semantic-catalog-api.service';
import { translocoEn } from './semantic-i18n.testing';

const many = Array.from(
  { length: 1200 },
  (_, i) => `t_${String(i + 1).padStart(4, '0')}`
);

const ai = { rows: [{ id: 1, name: 'ai', label: 'Acme AI' }], error: null };

const report = (over: Partial<SemanticDraftReport> = {}) =>
  ({
    ai_service: 'ai',
    model: 'm',
    input_tokens: 12000,
    output_tokens: 1,
    proposed: 0,
    created: 0,
    rejected: [],
    entries: [],
    ...over,
  }) as SemanticDraftReport;

describe('DfSemanticDraftDialogComponent', () => {
  let fixture: ComponentFixture<DfSemanticDraftDialogComponent>;
  let dialog: DfSemanticDraftDialogComponent;
  let api: { aiConnections: jest.Mock; draft: jest.Mock };
  let ref: {
    close: jest.Mock;
    disableClose?: boolean;
    backdropClick: () => Subject<unknown>;
    keydownEvents: () => Subject<{ key: string }>;
  };

  function setup(
    tables: string[] | null,
    connections: unknown = ai,
    answer: unknown = undefined
  ) {
    const backdrop = new Subject<unknown>();
    const keys = new Subject<{ key: string }>();
    api = {
      aiConnections: jest.fn(() => of(connections)),
      draft: jest.fn(() => answer),
    };
    ref = {
      close: jest.fn(),
      backdropClick: () => backdrop,
      keydownEvents: () => keys,
    };
    TestBed.configureTestingModule({
      imports: [
        DfSemanticDraftDialogComponent,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot(translocoEn),
      ],
      providers: [
        provideRouter([]),
        { provide: MAT_DIALOG_DATA, useValue: { service: 'db', tables } },
        { provide: MatDialogRef, useValue: ref },
        { provide: SemanticCatalogApiService, useValue: api },
        {
          provide: LiveAnnouncer,
          useValue: { announce: () => Promise.resolve() },
        },
      ],
    });
    fixture = TestBed.createComponent(DfSemanticDraftDialogComponent);
    dialog = fixture.componentInstance;
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
  }

  afterEach(() => fixture.nativeElement.remove());

  const q = <T extends HTMLElement = HTMLElement>(id: string): T | null =>
    fixture.nativeElement.querySelector(
      `[data-testid="semantic-draft${id ? '-' + id : ''}"]`
    );
  const text = (id: string) => q(id)?.textContent?.replace(/\s+/g, ' ').trim();
  const chips = () =>
    Array.from(
      fixture.nativeElement.querySelectorAll(
        '[data-testid="semantic-draft-tables-item"]'
      )
    ) as HTMLButtonElement[];
  const pressedChips = () =>
    chips()
      .filter(c => c.getAttribute('aria-pressed') === 'true')
      .map(c => c.textContent?.trim());
  const click = (el: HTMLElement | null) => {
    el!.click();
    fixture.detectChanges();
  };

  it('names the receiver: the connection is shown and picked, even when it is the only one', async () => {
    setup(['a', 'b']);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(text('ai-service')).toContain('Acme AI');
    expect(text('include-samples')).toBe('Send sample rows to Acme AI');
    expect(dialog.canRun).toBe(true);

    dialog.connections = [
      { id: 1, name: 'ai', label: 'Acme AI' },
      { id: 2, name: 'local' },
    ];
    dialog.aiService = 'local';
    fixture.detectChanges();
    expect(text('include-samples')).toBe('Send sample rows to local');
  });

  it('with no AI connection, offers to create one and closes', () => {
    setup(['a'], { rows: [], error: null });
    expect(text('no-ai')).toContain('No AI connection yet');
    expect(q('run')).toBeNull();
    expect(q('create-ai')!.getAttribute('href')).toBe('/ai/connections/create');
    click(q('create-ai'));
    expect(ref.close).toHaveBeenCalledWith(undefined);
  });

  it('a 403 on the AI connections says so instead of "none yet"', () => {
    setup(['a'], { rows: [], error: 'forbidden' });
    expect(q('no-ai')).toBeNull();
    expect(text('ai-error')).toBe('Your role can’t use AI connections');
  });

  it('connections that could not be loaded can be asked for again', () => {
    setup(['a'], { rows: [], error: 'failed' });
    expect(text('ai-error')).toContain('could not be loaded');
    api.aiConnections.mockReturnValue(of(ai));
    click(q('ai-error')!.querySelector('button'));
    expect(q('ai-error')).toBeNull();
    expect(q('run')).not.toBeNull();
  });

  describe('tables', () => {
    it('all of them by default, as a choice one can see and go back to', () => {
      setup(['a', 'b', 'c'], ai, of(report()));
      expect(pressedChips()).toEqual(['All 3 tables']);
      expect(text('tables-picked')).toBe('');
      click(chips()[1]);
      click(chips()[3]);
      expect(pressedChips()).toEqual(['a', 'c']);
      expect(text('tables-picked')).toBe('2 of 3');
      click(chips()[0]);
      expect(pressedChips()).toEqual(['All 3 tables']);
      click(q('run'));
      expect(api.draft.mock.calls[0][1].tables).toBeUndefined();
    });

    it('offers no "all" for a single table, and nothing to run without any', () => {
      setup(['only']);
      expect(pressedChips()).toEqual(['only']);
      expect(dialog.canRun).toBe(true);
      TestBed.resetTestingModule();
      setup([]);
      expect(chips()).toHaveLength(0);
      expect(dialog.canRun).toBe(false);
    });

    it('must be picked, from a bounded searchable list, on a service with 1,200', () => {
      setup(many);
      expect(chips().length).toBeLessThanOrEqual(61);
      expect(chips()[0].textContent).not.toContain('All');
      expect(q('tables-search')).not.toBeNull();
      expect(text('tables-picked')).toBe('Up to 60 tables per draft');
      expect(q<HTMLButtonElement>('run')!.disabled).toBe(true);
      click(chips()[0]);
      expect(text('tables-picked')).toBe('1 of 60');
      expect(q<HTMLButtonElement>('run')!.disabled).toBe(false);
    });

    it('refuses a 61st and says so', () => {
      setup(many);
      many.slice(0, 60).forEach(t => dialog.toggleTable(t));
      fixture.detectChanges();
      expect(text('tables-picked')).toBe('60 of 60');
      dialog.toggleTable('t_0061');
      fixture.detectChanges();
      expect(dialog.tables).toHaveLength(60);
      expect(text('tables-picked')).toBe('Choose up to 60 tables');
      expect(dialog.canRun).toBe(true);
      dialog.toggleTable('t_0001');
      fixture.detectChanges();
      expect(text('tables-picked')).toBe('59 of 60');
    });

    it('are typed when the list is unknown', () => {
      setup(null);
      expect(dialog.canRun).toBe(false);
      dialog.tablesText = 'orders, customers, orders,';
      expect(dialog.picked).toEqual(['orders', 'customers']);
      expect(dialog.canRun).toBe(true);
      dialog.tablesText = many.slice(0, 61).join();
      expect(dialog.canRun).toBe(false);
      expect(dialog.tablesNote).toBe('Choose up to 60 tables');
    });
  });

  it('sends only what was asked for; samples only when ticked', () => {
    setup(['orders', 'lines'], ai, of(report()));
    dialog.run();
    expect(api.draft).toHaveBeenLastCalledWith('db', {
      ai_service: 'ai',
      max_entries: 40,
    });
    dialog.report = null;
    dialog.includeSamples = true;
    dialog.model = ' big ';
    dialog.maxEntries = null;
    dialog.toggleTable('lines');
    dialog.run();
    expect(api.draft).toHaveBeenLastCalledWith('db', {
      ai_service: 'ai',
      tables: ['lines'],
      model: 'big',
      include_samples: true,
    });
  });

  it('shows time passing, and Cancel stops waiting and keeps the choices', fakeAsync(() => {
    const pending = new Subject<SemanticDraftReport>();
    setup(['orders', 'lines'], ai, pending);
    tick();
    dialog.toggleTable('lines');
    fixture.detectChanges();
    click(q('run'));
    expect(q('run')).toBeNull();
    expect(text('running')).toBe('Drafting… 0:00');
    expect(document.activeElement).toBe(q('cancel'));
    tick(65_000);
    fixture.detectChanges();
    expect(text('running')).toBe('Drafting… 1:05');

    // Escape and a stray click cannot drop it.
    ref.keydownEvents().next({ key: 'Escape' });
    ref.backdropClick().next(null);
    expect(ref.close).not.toHaveBeenCalled();

    click(q('cancel'));
    expect(pending.observed).toBe(false);
    expect(ref.close).not.toHaveBeenCalled();
    expect(q('running')).toBeNull();
    expect(document.activeElement).toBe(q('run'));
    expect(dialog.tables).toEqual(['lines']);
    click(q('cancel'));
    expect(ref.close).toHaveBeenCalledWith(undefined);
    discardPeriodicTasks();
  }));

  it('tells the page when a draft that may still be stored was given up on', () => {
    setup(['orders'], ai, of(report()));
    click(q('run'));
    expect(dialog.abandoned).toBe(false);
    TestBed.resetTestingModule();
    setup(['orders'], ai, new Subject());
    expect(dialog.abandoned).toBe(false);
    click(q('run'));
    click(q('cancel'));
    expect(dialog.abandoned).toBe(true);
    // Still so when the next one is answered.
    api.draft.mockReturnValue(of(report()));
    click(q('run'));
    expect(dialog.abandoned).toBe(true);
  });

  it('stops waiting when the dialog goes away', () => {
    const pending = new Subject<SemanticDraftReport>();
    setup(['orders'], ai, pending);
    dialog.run();
    fixture.destroy();
    expect(pending.observed).toBe(false);
  });

  it('lists what was added, then what was not and why', () => {
    setup(
      ['orders'],
      ai,
      of(
        report({
          created: 1,
          note: 'The reply was cut off.',
          entries: [{ kind: 'metric', name: 'revenue' }] as any,
          rejected: [{ kind: 'term', name: '', reason: 'name is required' }],
          failed: [{ kind: 'term', name: 'late', reason: 'too long' }],
        })
      )
    );
    click(q('run'));
    const headings = Array.from(
      fixture.nativeElement.querySelectorAll(
        '[data-testid="semantic-draft-result"] h3'
      )
    ).map(h => (h as HTMLElement).textContent?.replace(/\s+/g, ' ').trim());
    expect(headings).toEqual(['Added 1', 'Rejected 1', 'Not saved 1']);
    expect(text('result')).toContain('revenue');
    expect(text('rejected')).toContain('(unnamed)');
    expect(text('rejected')).toContain('name is required');
    expect(text('failed')).toContain('late');
    expect(text('note')).toBe('The reply was cut off.');
    expect(text('result')).toContain('12,000 tokens in, 1 out');
    expect(q('run')).toBeNull();
    expect(text('cancel')).toBe('Close');
    expect(document.activeElement).toBe(q('cancel'));
  });

  it('says when the model returned nothing usable', () => {
    setup(['orders'], ai, of(report()));
    click(q('run'));
    expect(text('result')).toContain('Nothing usable came back');
  });

  it.each([
    ['the button', () => q('cancel')!.click()],
    ['Escape', () => ref.keydownEvents().next({ key: 'Escape' })],
    ['the backdrop', () => ref.backdropClick().next(null)],
  ])('closes with the report by %s', (_, close) => {
    const r = report({ created: 1 });
    setup(['orders'], ai, of(r));
    expect(ref.disableClose).toBe(true);
    click(q('run'));
    ref.keydownEvents().next({ key: 'a' });
    expect(ref.close).not.toHaveBeenCalled();
    close();
    expect(ref.close).toHaveBeenCalledWith(r);
  });

  it('a connection without a default model opens the options at Model', () => {
    const message =
      "AI service 'ai' has no default model. Set one on the connection, or pass `model`.";
    setup(
      ['orders'],
      ai,
      throwError(() => ({ raw: { error: { message } } }))
    );
    expect(q('model')).toBeNull();
    expect(q('options')!.getAttribute('aria-expanded')).toBe('false');
    click(q('run'));
    expect(text('error')).toBe(message);
    expect(q('options')!.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(q('model'));
  });

  it('any other failure keeps the form as it was, ready to try again', () => {
    setup(
      ['orders'],
      ai,
      throwError(() => ({ raw: { error: { message: 'took too long' } } }))
    );
    click(q('run'));
    expect(text('error')).toBe('took too long');
    expect(q('model')).toBeNull();
    expect(document.activeElement).toBe(q('run'));
  });
});
