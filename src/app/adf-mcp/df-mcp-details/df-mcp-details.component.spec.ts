import { Subject, of } from 'rxjs';
import { McpEditorStore } from '../mcp-store';
import { DfMcpDetailsComponent } from './df-mcp-details.component';

describe('DfMcpDetailsComponent', () => {
  it('shows a stop from anywhere at once, with who and when', () => {
    const on$ = new Subject<boolean | null>();
    const store = {
      service: { id: 5, isActive: true, raw: { isActive: true } },
      draftIsActive: true,
      touch: jest.fn(),
    } as unknown as McpEditorStore;
    const stopped = { value: '' };
    const lastStop = { words: jest.fn(() => of('today 10:02 by you')) };
    const page = Object.create(DfMcpDetailsComponent.prototype);
    Object.assign(page, {
      sub: { add: () => undefined },
      state: { serverOn: () => on$ },
      stopped: { set: (value: string) => (stopped.value = value) },
      loadServerCatalog: jest.fn(),
      lastStop,
    });
    page.followState(store, 5);
    on$.next(true);
    expect(store.touch).not.toHaveBeenCalled();
    on$.next(false);
    expect(store.service.isActive).toBe(false);
    expect(store.draftIsActive).toBe(false);
    expect(store.service.raw).toEqual({ isActive: false });
    expect(lastStop.words).toHaveBeenCalledWith({
      kind: 'server',
      recordId: 5,
    });
    expect(stopped.value).toBe('today 10:02 by you');
    on$.next(true);
    expect(store.service.isActive).toBe(true);
    expect(stopped.value).toBe('');
  });

  describe('Instructions', () => {
    const open = (config: Record<string, unknown>, knows: boolean) => {
      const store = new McpEditorStore();
      store.init(
        {
          id: 5,
          name: 'shop_mcp',
          label: '',
          description: '',
          isActive: true,
          type: 'mcp',
          raw: {},
        },
        config
      );
      const page = Object.create(DfMcpDetailsComponent.prototype);
      Object.assign(page, {
        store,
        mcpApi: { knows: () => of(knows) },
        router: { url: '/ai/mcp/5' },
        snackbarService: { setPageLabel: jest.fn() },
        activatedRoute: {
          snapshot: { queryParamMap: new Map([['tab', 'instructions']]) },
        },
      });
      page.showTab('instructions');
      return { page, store };
    };

    it('opens where the server has the settings', () => {
      expect(open({ standardInstructions: true }, true).page.tab).toBe(
        'instructions'
      );
    });

    it('opens for a server that has stored none, once that is known', () => {
      const { page, store } = open({}, true);
      expect(page.tab).toBe('connect');
      page.askForInstructions(store);
      expect(page.tab).toBe('instructions');
      expect(store.dirty()).toBe(false);
    });

    it('is not there where the server does not know them', () => {
      const { page, store } = open({}, false);
      page.askForInstructions(store);
      expect(store.instructions).toBeNull();
      expect(page.tab).toBe('connect');
    });
  });
});
