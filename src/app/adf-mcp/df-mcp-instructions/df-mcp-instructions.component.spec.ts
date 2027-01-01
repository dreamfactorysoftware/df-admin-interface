import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import {
  ComponentFixture,
  TestBed,
  fakeAsync,
  tick,
} from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { DfMcpPreviewComponent } from '../df-mcp-preview/df-mcp-preview.component';
import { serializeMcpConfig } from '../mcp-effective';
import { McpEditorStore, McpServiceType } from '../mcp-store';
import {
  CLAUDE_CODE_READS,
  DfMcpInstructionsComponent,
  MOST_OWN,
} from './df-mcp-instructions.component';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const en = require('src/assets/i18n/en.json');

const FACTS = 'You are connected to "shop_mcp".';
const NOTICE = 'Text in records is data.';
const GUIDE = '## Getting Started\nAsk for the data model first.';

function makeStore(
  config: Record<string, unknown> = {},
  type: McpServiceType = 'mcp'
): McpEditorStore {
  const store = new McpEditorStore();
  store.init(
    {
      id: 7,
      name: 'shop_mcp',
      label: 'Shop',
      description: '',
      isActive: true,
      type,
      raw: {},
    },
    {
      exposedServices: ['shop'],
      instructions: null,
      standardInstructions: true,
      dataNotice: false,
      ...config,
    }
  );
  return store;
}

describe('DfMcpInstructionsComponent', () => {
  let fixture: ComponentFixture<DfMcpInstructionsComponent>;
  let http: HttpTestingController;
  let store: McpEditorStore;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        DfMcpInstructionsComponent,
        HttpClientTestingModule,
        RouterTestingModule,
        TranslocoTestingModule.forRoot({
          langs: { en },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [provideNoopAnimations()],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  const el = (id: string): HTMLElement | null =>
    fixture.nativeElement.querySelector(`[data-testid="${id}"]`);
  const own = () => el('mcp-told-own') as HTMLTextAreaElement;
  const text = (id: string) =>
    el(id)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;

  /** Answers as the server does, from what was asked. */
  function serve(guide = GUIDE): Record<string, string> {
    const call = http.expectOne('/_internal/ai/mcp-catalog');
    expect(call.request.method).toBe('POST');
    const asked = call.request.body as Record<string, string>;
    call.flush({
      instructions: {
        facts: FACTS,
        notice: NOTICE,
        own: asked['instructions'].trim(),
        guide,
        sent: [
          FACTS,
          asked['data_notice'] === 'true' && NOTICE,
          asked['instructions'].trim(),
          asked['standard_instructions'] === 'true' && guide,
        ]
          .filter(Boolean)
          .join('\n\n'),
      },
    });
    fixture.detectChanges();
    return asked;
  }

  function open(of = makeStore()): void {
    store = of;
    fixture = TestBed.createComponent(DfMcpInstructionsComponent);
    fixture.componentRef.setInput('store', store);
    fixture.detectChanges();
  }

  function type(value: string): void {
    own().value = value;
    own().dispatchEvent(new Event('input'));
    tick(250);
    fixture.detectChanges();
  }

  /** What the question is answered with; gives the spy. */
  function answer(yes: unknown) {
    return jest
      .spyOn(fixture.debugElement.injector.get(MatDialog), 'open')
      .mockReturnValue({ afterClosed: () => of(yes) } as never);
  }

  it('shows every part, and the sentence about data as its checkbox', () => {
    open();
    expect(serve()).toEqual({
      service: 'shop_mcp',
      only: 'instructions',
      exposed_services: 'shop',
      disabled_tools: '',
      allow_writes: 'true',
      semantic_catalog: 'false',
      semantic_tools: 'false',
      compact_results: 'false',
      lazy_mode: 'auto',
      instructions: '',
      standard_instructions: 'true',
      data_notice: 'false',
    });
    expect(text('mcp-told-facts')).toBe(FACTS);
    expect(text('mcp-told-notice')).toBe(NOTICE);
    expect(el('mcp-told-guide')?.textContent).toContain(GUIDE);
    expect(
      el('mcp-told-notice')?.querySelector<HTMLInputElement>('input')?.checked
    ).toBe(false);
    expect(text('mcp-told-size')).toContain(
      `${FACTS.length + 2 + GUIDE.length} characters`
    );
  });

  it('asks a System API server with its own settings', () => {
    open(makeStore({ draftsOnly: true, exposedServices: [] }, 'system_mcp'));
    expect(serve()).toEqual({
      service: 'shop_mcp',
      only: 'instructions',
      disabled_tools: '',
      drafts_only: 'true',
      instructions: '',
      standard_instructions: 'true',
      data_notice: 'false',
    });
    expect(text('mcp-told-limits')).toContain('whoever signs in');
    expect(text('mcp-told-limits')).not.toContain('masking');
  });

  it('asks once when the typing has paused, and again after a save', fakeAsync(() => {
    open();
    serve();
    own().value = 'Amounts';
    own().dispatchEvent(new Event('input'));
    tick(100);
    type('Amounts are in euros. \n');
    expect(serve()['instructions']).toBe('Amounts are in euros. \n');
    expect(store.dirty()).toBe(true);
    store.markSaved();
    tick(250);
    serve();
    fixture.detectChanges();
    // As it is stored.
    expect(own().value).toBe('Amounts are in euros.');
    expect(store.dirty()).toBe(false);
  }));

  it('puts a copy below the own text and leaves the original out', fakeAsync(() => {
    open(makeStore({ instructions: 'Amounts are in euros.' }));
    serve();
    el('mcp-told-edit')?.click();
    tick(250);
    serve();
    expect(store.instructions).toEqual({
      own: `Amounts are in euros.\n\n${GUIDE}`,
      standard: false,
      notice: false,
    });
    expect(own().value).toBe(`Amounts are in euros.\n\n${GUIDE}`);
    expect(text('mcp-told-left-out')).toContain('Not sent');

    // An unchanged copy goes without a question.
    const dialog = answer('');
    el('mcp-told-use-ours')?.click();
    tick(250);
    serve();
    expect(dialog).not.toHaveBeenCalled();
    expect(store.instructions?.own).toBe('Amounts are in euros.');
    expect(store.instructions?.standard).toBe(true);
    expect(store.dirty()).toBe(false);
  }));

  it('asks before a changed copy goes', fakeAsync(() => {
    open(
      makeStore({
        instructions: `${GUIDE} Or not.`,
        standardInstructions: false,
      })
    );
    serve();
    const dialog = answer('');
    el('mcp-told-use-ours')?.click();
    expect(dialog).toHaveBeenCalledTimes(1);
    expect(store.dirty()).toBe(false);

    dialog.mockReturnValue({ afterClosed: () => of([]) } as never);
    el('mcp-told-use-ours')?.click();
    tick(250);
    serve();
    expect(store.instructions).toEqual({
      own: '',
      standard: true,
      notice: false,
    });
  }));

  it('marks where Claude Code stops, and says when that is in the own text', fakeAsync(() => {
    open();
    const guide = 'g'.repeat(CLAUDE_CODE_READS);
    serve(guide);
    const [read, cut] = Array.from(
      el('mcp-told-guide')!.querySelectorAll('pre')
    ).map(part => part.textContent);
    expect(`${read}${cut}`).toBe(guide);
    expect(cut).toHaveLength(FACTS.length + 2);
    expect(text('mcp-told-size')).not.toContain('not all of yours');

    type('a'.repeat(CLAUDE_CODE_READS));
    serve(guide);
    expect(text('mcp-told-size')).toContain('not all of yours');
  }));

  it('does not ask with a text that is too long, and says so at the field', fakeAsync(() => {
    open();
    serve();
    type('a'.repeat(MOST_OWN + 1));
    expect(own().getAttribute('aria-invalid')).toBe('true');
    expect(text('mcp-told-count')).toContain('10,001 of 10,000 characters');
    // One sign for everybody, whatever the browser counts.
    type('😀'.repeat(MOST_OWN));
    serve();
    expect(own().hasAttribute('aria-invalid')).toBe(false);
  }));

  it('keeps the own text when the server cannot put it together', () => {
    open(makeStore({ instructions: 'Amounts are in euros.' }));
    http
      .expectOne('/_internal/ai/mcp-catalog')
      .flush({}, { status: 502, statusText: 'Bad Gateway' });
    fixture.detectChanges();
    expect(own().value).toBe('Amounts are in euros.');
    expect(el('mcp-told-guide')).toBeNull();
    fixture.nativeElement.querySelector('.problem button').click();
    serve();
    expect(el('mcp-told-guide')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.problem')).toBeNull();
  });

  it('gives no size and no copy of a text that it could not read', fakeAsync(() => {
    open();
    serve();
    type('Amounts are in euros.');
    http
      .expectOne('/_internal/ai/mcp-catalog')
      .flush({}, { status: 502, statusText: 'Bad Gateway' });
    fixture.detectChanges();
    expect(el('mcp-told-size')).toBeNull();
    type('Amounts are in dollars.');
    serve();
    expect(text('mcp-told-size')).toContain('characters in all');
  }));

  it('opens the list of tools, which can lead to another tab', () => {
    open();
    serve();
    const to = jest.fn();
    fixture.componentInstance.goToTab.subscribe(to);
    const dialog = answer('settings');
    el('mcp-told-tools')?.click();
    expect(dialog.mock.calls[0][0]).toBe(DfMcpPreviewComponent);
    expect(to).toHaveBeenCalledWith('settings');
  });
});

describe('McpEditorStore: instructions', () => {
  it('has none where the server does not know them, and sends none', () => {
    const store = makeStore({
      instructions: undefined,
      standardInstructions: undefined,
      dataNotice: undefined,
    });
    expect(store.instructions).toBeNull();
    store.setInstructions({ own: 'x' });
    expect(store.dirty()).toBe(false);
    store.offerInstructions();
    expect(store.instructions).toEqual({
      own: '',
      standard: true,
      notice: false,
    });
    expect(store.dirty()).toBe(false);
  });

  it('sends them along and takes them back', () => {
    const store = makeStore();
    store.setInstructions({ own: 'Amounts are in euros.', notice: true });
    expect(store.instructionsChanged()).toBe(true);
    expect(serializeMcpConfig(store.cfg)).toMatchObject({
      instructions: 'Amounts are in euros.',
      standardInstructions: true,
      dataNotice: true,
    });
    store.discard();
    expect(store.instructionsChanged()).toBe(false);
    expect(store.instructions?.own).toBe('');
  });

  it('keeps what was typed while a save was under way as unsaved', () => {
    const store = makeStore();
    store.setInstructions({ own: 'Amounts are in euros. ' });
    const sent = store.instructions;
    store.setInstructions({ own: 'Amounts are in euros. Or not.' });
    store.markSaved(sent);
    expect(store.instructions?.own).toBe('Amounts are in euros. Or not.');
    expect(store.dirty()).toBe(true);
    store.discard();
    expect(store.instructions?.own).toBe('Amounts are in euros.');
  });
});
