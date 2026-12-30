import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { EMPTY, of } from 'rxjs';
import { McpAgentApiService } from '../mcp-agent-api.service';
import { McpContextService } from '../mcp-context.service';
import { McpPaidService } from '../mcp-paid.service';
import { McpEditorStore } from '../mcp-store';
import { DfMcpTryComponent } from './df-mcp-try.component';

describe('DfMcpTryComponent', () => {
  it('asks a database that costs money only after a yes', () => {
    const store = new McpEditorStore();
    store.init(
      {
        id: 7,
        name: 'helper',
        label: 'Helper',
        description: '',
        isActive: true,
        type: 'mcp',
        raw: {},
      },
      { exposed_services: ['billing'], tool_style: 'merged' }
    );
    store.backendServices = [
      { name: 'billing', label: 'Billing', kind: 'db', active: true },
    ];
    store.backendLoaded = true;
    store.serverCatalog = {
      count: 1,
      tools: [{ name: 'get_tables' }],
    } as never;
    let agreed = false;
    const agree = jest.fn(() => (agreed = true));
    const call = jest.fn(() =>
      of({ state: 'ok', status: 200, ms: 5, bytes: 9, text: '{}', fact: '' })
    );
    TestBed.configureTestingModule({
      imports: [DfMcpTryComponent],
      providers: [
        provideNoopAnimations(),
        { provide: MAT_DIALOG_DATA, useValue: { store, tool: 'get_tables' } },
        { provide: MatDialogRef, useValue: {} },
        { provide: McpAgentApiService, useValue: { call } },
        {
          provide: McpContextService,
          useValue: {
            load: () =>
              of({
                callers: [],
                access: null,
                identities: [],
                tables: new Map(),
                personal: [],
                values: null,
              }),
          },
        },
        {
          provide: McpPaidService,
          useValue: {
            known: () => true,
            whenKnown: () => of(true),
            asksFirst: () => !agreed,
            costs: () => true,
            agree,
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(DfMcpTryComponent);
    fixture.detectChanges();
    const by = (id: string): HTMLElement =>
      fixture.nativeElement.querySelector(`[data-testid="${id}"]`);
    expect(by('mcp-try-costs').textContent).toContain('Billing');

    fixture.componentInstance.run();
    expect(call).not.toHaveBeenCalled();

    fixture.componentInstance.knowsCost.set(true);
    fixture.componentInstance.run();
    expect(agree).toHaveBeenCalled();
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('has the hint of what must be filled in from the start', () => {
    const store = new McpEditorStore();
    const service = { id: 7, name: 'helper', label: 'Helper' };
    store.init(
      { ...service, type: 'mcp', description: '', isActive: true, raw: {} },
      {}
    );
    const inputSchema = {
      required: ['name'],
      properties: {
        name: { type: 'string', description: 'Name of the procedure' },
        offset: { type: 'integer', description: 'Rows to leave out' },
      },
    };
    store.serverCatalog = {
      count: 1,
      tools: [{ name: 'call_stored_procedure', inputSchema }],
    } as never;
    TestBed.configureTestingModule({
      imports: [DfMcpTryComponent],
      providers: [
        provideNoopAnimations(),
        {
          provide: MAT_DIALOG_DATA,
          useValue: { store, tool: 'call_stored_procedure' },
        },
        { provide: MatDialogRef, useValue: {} },
        { provide: McpAgentApiService, useValue: {} },
        { provide: McpContextService, useValue: { load: () => EMPTY } },
        { provide: McpPaidService, useValue: { known: () => true } },
      ],
    });
    const fixture = TestBed.createComponent(DfMcpTryComponent);
    fixture.detectChanges();
    const hints = () =>
      Array.from<HTMLElement>(
        fixture.nativeElement.querySelectorAll('mat-hint')
      ).map(one => one.textContent?.trim());
    expect(hints()).toEqual(['Name of the procedure']);
    fixture.componentInstance.showAll.set(true);
    fixture.detectChanges();
    expect(hints()).toEqual(['Name of the procedure', 'Rows to leave out']);
  });

  it('knows the columns of an answer that only hold codes', () => {
    const store = new McpEditorStore();
    const service = { id: 7, name: 'helper', label: 'Helper' };
    store.init(
      { ...service, type: 'mcp', description: '', isActive: true, raw: {} },
      {}
    );
    store.serverCatalog = { count: 0, tools: [] } as never;
    store.backendServices = [
      { name: 'billing', label: 'Billing', kind: 'db', active: true },
    ];
    TestBed.configureTestingModule({
      imports: [DfMcpTryComponent],
      providers: [
        provideNoopAnimations(),
        {
          provide: MAT_DIALOG_DATA,
          useValue: { store, tool: 'billing_get_table_data' },
        },
        { provide: MatDialogRef, useValue: {} },
        { provide: McpAgentApiService, useValue: {} },
        { provide: McpContextService, useValue: { load: () => of(null) } },
        { provide: McpPaidService, useValue: { known: () => true } },
      ],
    });
    const cmp = TestBed.createComponent(DfMcpTryComponent).componentInstance;
    jest
      .spyOn(cmp as never as { currentApi(): unknown }, 'currentApi')
      .mockReturnValue({ name: 'billing', tables: ['invoices'] });
    cmp.values.set({ table_name: 'invoices' });
    const text = JSON.stringify({ resource: [{ id: 17, state: 'PD' }] });
    cmp.answer.set({ state: 'ok', text } as never);
    expect(cmp.codes()).toEqual({
      api: 'billing',
      table: 'invoices',
      columns: ['state'],
    });
    cmp.answer.set({ state: 'refused', text } as never);
    expect(cmp.codes()).toBeNull();
  });
});
