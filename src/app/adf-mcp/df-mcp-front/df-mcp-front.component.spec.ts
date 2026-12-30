import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { provideRouter } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { DfRulesService } from 'src/app/shared/rules/df-rules.service';
import { DfMayOpenService } from 'src/app/shared/shell/may-open.service';
import { Identity, adminText } from '../mcp-context.service';
import { McpEditorStore, McpServiceRecord, Tried } from '../mcp-store';
import { DfMcpFrontComponent } from './df-mcp-front.component';

const KEY: Identity = {
  id: 'key-4',
  roleId: 2,
  name: 'reader',
  keyId: 4,
  apiKey: 'k',
  rows: [],
} as never;

function storeOf(
  type: McpServiceRecord['type'],
  isActive: boolean
): McpEditorStore {
  const store = new McpEditorStore();
  store.init(
    {
      id: 7,
      name: 'helper',
      label: 'Helper',
      description: '',
      isActive,
      type,
      raw: {},
    },
    { exposed_services: [], allow_api_key_auth: true }
  );
  return store;
}

describe('DfMcpFrontComponent', () => {
  function create(
    type: McpServiceRecord['type'] = 'mcp',
    active = true,
    tried?: Partial<Tried>,
    who = KEY
  ) {
    TestBed.configureTestingModule({
      imports: [
        DfMcpFrontComponent,
        MatSnackBarModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        provideRouter([]),
        {
          provide: DfRulesService,
          useValue: { book: signal(null), state: signal('ready') },
        },
        { provide: DfMayOpenService, useValue: { mayOpen: () => true } },
      ],
    });
    const store = storeOf(type, active);
    store.who.set(who);
    if (tried) {
      store.tried.set({
        who: KEY.id,
        at: new Date(2030, 0, 1, 9, 5),
        state: 'ok',
        ...tried,
      } as Tried);
    }
    const fixture = TestBed.createComponent(DfMcpFrontComponent);
    fixture.componentRef.setInput('store', store);
    fixture.detectChanges();
    const by = (id: string): HTMLElement | null =>
      fixture.nativeElement.querySelector(`[data-testid="${id}"]`);
    return { fixture, by, text: (id: string) => by(id)?.textContent ?? '' };
  }

  it('leads back to the agents, like every other page', () => {
    const { fixture } = create();
    const back = fixture.nativeElement.querySelector('df-back a');
    expect(back.getAttribute('href')).toBe('/agents');
  });

  it('has the name alone until it is known what the agent gets', () => {
    const { text } = create();
    expect(text('mcp-headline').trim()).toBe('Helper');
    expect(text('mcp-switch-server').trim()).toBe('Stop Helper');
  });

  it('says that it is stopped, and starts it from there', () => {
    const { fixture, text, by } = create('mcp', false);
    const pressed = jest.fn();
    fixture.componentInstance.switchServer.subscribe(pressed);
    expect(text('mcp-headline')).toContain('Helper is stopped');
    expect(text('mcp-switch-server').trim()).toBe('Start Helper');
    by('mcp-switch-server')!.click();
    expect(pressed).toHaveBeenCalledTimes(1);
  });

  it('says what the server for this server does', () => {
    const { text } = create('system_mcp');
    expect(text('mcp-headline')).toContain('Helper manages this server');
  });

  it.each([
    ['ok', 'tried 09:05'],
    ['refused', 'refused 09:05'],
    ['failed', 'no answer 09:05'],
  ])('has the word of the last try: %s', (state, word) => {
    const { text } = create('mcp', true, { state } as Partial<Tried>);
    expect(text('mcp-headline')).toContain(word);
  });

  it('says that the key is stopped with which nobody comes in now', () => {
    const { text } = create('mcp', true, undefined, { ...KEY, stopped: true });
    expect(text('mcp-headline')).toContain('key stopped');
  });

  it('says in one sentence what an administrator who signs in may do', () => {
    const { fixture, text } = create();
    const store = fixture.componentInstance['from']()!;
    store.backendServices = [
      { id: 1, name: 'hr', label: 'HR', kind: 'db', active: true },
    ];
    store.savedCfg.exposedServices = ['hr'];
    const context = {
      callers: [],
      access: null,
      identities: [KEY],
      tables: new Map([['hr', ['staff', 'offices']]]),
      personal: [],
      values: null,
    };
    store.context.set(context);
    fixture.componentRef.setInput('changed', 1);
    fixture.detectChanges();
    expect(text('mcp-unless').trim()).toBe(adminText(store, context));
    expect(text('mcp-unless')).toContain(
      'An administrator who signs in can read 2 tables.'
    );
  });

  it('leaves out a try of somebody else', () => {
    const { text } = create('mcp', true, { who: 'key-9' });
    expect(text('mcp-headline')).not.toContain('tried');
  });
});
