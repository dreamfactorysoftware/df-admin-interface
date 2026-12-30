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
});
