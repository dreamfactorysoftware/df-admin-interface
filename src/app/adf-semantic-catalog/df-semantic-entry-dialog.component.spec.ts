import { TableReadersService } from 'src/app/adf-data-explorer/services/table-readers.service';
import { PersonalScan } from 'src/app/adf-data-explorer/table-readers';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogRef,
} from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { ActivatedRoute } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { McpPaidService } from 'src/app/adf-mcp/mcp-paid.service';
import { Subject, of, throwError } from 'rxjs';
import {
  DfSemanticEntryDialogComponent,
  nameFrom,
} from './df-semantic-entry-dialog.component';
import { SemanticEntry } from './semantic-catalog';
import {
  SchemaTableInfo,
  SemanticCatalogApiService,
} from './semantic-catalog-api.service';
import { translocoEn } from './semantic-i18n.testing';

const approvedQuery: SemanticEntry = {
  id: 7,
  service: 'db',
  kind: 'query',
  name: 'orders for a customer',
  description: null,
  definition: {
    question: 'Orders for a customer?',
    table: 'orders',
    fields: ['id', 'status'],
    filter: 'customer_id = {customer_id}',
    limit: 10,
    params: [{ name: 'customer_id', type: 'integer', required: true }],
  },
  status: 'approved',
  source: 'manual',
  stale_reason: null,
  approved_date: null,
  approved_by_id: null,
  created_date: '',
  last_modified_date: '',
};

describe('DfSemanticEntryDialogComponent', () => {
  let fixture: ComponentFixture<DfSemanticEntryDialogComponent>;
  let component: DfSemanticEntryDialogComponent;
  let api: jest.Mocked<
    Pick<
      SemanticCatalogApiService,
      | 'create'
      | 'update'
      | 'approve'
      | 'unapprove'
      | 'table'
      | 'list'
      | 'values'
    >
  >;
  let close: jest.Mock;
  let backdrop: Subject<MouseEvent>;
  let keys: Subject<KeyboardEvent>;
  let confirm: jest.Mock;
  let open: jest.Mock;

  const orders: SchemaTableInfo = {
    fields: ['id', 'status', 'customer_id'],
    related: ['customers_by_customer_id', 'items_by_order_id'],
    types: { id: 'id', status: 'string', customer_id: 'integer' },
  };

  let scan: PersonalScan | null = null;
  let asks = false;
  const agree = jest.fn(() => (asks = false));
  beforeEach(() => {
    scan = null;
    asks = false;
  });

  function setup(
    data: Record<string, unknown>,
    table: SchemaTableInfo | null = orders
  ) {
    api = {
      create: jest.fn(),
      update: jest.fn(),
      approve: jest.fn(),
      unapprove: jest
        .fn()
        .mockReturnValue(of({ ...approvedQuery, status: 'draft' })),
      list: jest.fn().mockReturnValue(of([])),
      table: jest.fn().mockReturnValue(of(table)),
      values: jest
        .fn()
        .mockImplementation(() =>
          of({ more: false, values: [{ value: 'late', count: 7 }] })
        ),
    };
    close = jest.fn();
    backdrop = new Subject();
    keys = new Subject();
    confirm = jest.fn();
    open = jest.fn(() => ({ afterClosed: () => of(confirm()) }));
    TestBed.configureTestingModule({
      imports: [
        HttpClientTestingModule,
        DfSemanticEntryDialogComponent,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot(translocoEn),
      ],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: { tables: ['orders'], ...data } },
        {
          provide: MatDialogRef,
          useValue: {
            close,
            backdropClick: () => backdrop,
            keydownEvents: () => keys,
          },
        },
        { provide: SemanticCatalogApiService, useValue: api },
        {
          provide: McpPaidService,
          useValue: { asksFirstBy: () => of(asks), agree },
        },
        {
          provide: TableReadersService,
          useValue: { personal: () => of(scan) },
        },
        { provide: ActivatedRoute, useValue: {} },
      ],
    });
    TestBed.overrideProvider(MatDialog, {
      useValue: { open },
    });
    fixture = TestBed.createComponent(DfSemanticEntryDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  const el = (id: string): HTMLElement | null =>
    fixture.nativeElement.querySelector(`[data-testid="${id}"]`);
  const problem = () => el('semantic-editor-error')?.textContent?.trim();
  const refusal = (message: string) =>
    throwError(() => ({ raw: { error: { message } } }));

  it.each([
    ['approved', true],
    ['draft', false],
    ['stale', false],
  ])('an untouched %s one is left alone, and returned to nobody', (s, ok) => {
    const entry = { ...approvedQuery, status: s };
    setup({ service: 'db', kind: 'query', entry });
    component.save(ok);
    expect(api.update).not.toHaveBeenCalled();
    expect(api.approve).not.toHaveBeenCalled();
    expect(api.unapprove).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledWith(undefined);
  });

  const term = {
    service: 'db',
    kind: 'term',
    target: { table: 'orders', field: 'status' },
  };

  it('shows what a column holds, to pick the value a term is about', () => {
    setup(term);
    fixture.detectChanges();
    const value = el('semantic-editor-values')!.querySelector('button')!;
    expect(value.textContent).toMatch(/late\s*7/);
    value.click();
    expect(component.mapMode).toBe('value');
    expect(component.mapValue).toBe('late');
  });

  it('reads the values of a personal column only when asked', () => {
    scan = new Map([['orders', [{ name: 'status', tier: 'pii' }]]]) as never;
    setup(term);
    fixture.detectChanges();
    expect(api.values).not.toHaveBeenCalled();
    el('semantic-editor-values-show')!.click();
    fixture.detectChanges();
    expect(el('semantic-editor-values')!.textContent).toContain('late');
  });

  it('reads no values of a database that costs money before a yes', () => {
    asks = true;
    setup(term);
    fixture.detectChanges();
    expect(el('semantic-editor-costs')!.textContent).toContain('cost money');
    el('semantic-editor-paid-show')!.click();
    expect(api.values).not.toHaveBeenCalled();
    el('semantic-editor-know')!.querySelector('input')!.click();
    fixture.detectChanges();
    el('semantic-editor-paid-show')!.click();
    fixture.detectChanges();
    expect(agree).toHaveBeenCalledWith([{ name: 'db' }]);
    expect(el('semantic-editor-values')!.textContent).toContain('late');
  });

  it('keeps one control for the columns while they are read', () => {
    setup({ service: 'db', kind: 'query' });
    const read = new Subject<SchemaTableInfo | null>();
    api.table.mockReturnValue(read);
    component.onTableChange('orders');
    fixture.detectChanges();
    const control = el('semantic-editor-fields');
    expect(control?.tagName).toBe('MAT-SELECT');
    fixture.detectChanges();
    expect(component.isReading('orders')).toBe(true);
    read.next(orders);
    fixture.detectChanges();
    expect(component.isReading('orders')).toBe(false);
    expect(el('semantic-editor-fields')).toBe(control);
  });

  it('takes typed columns when they cannot be read', () => {
    setup({ service: 'db', kind: 'query' }, null);
    component.onTableChange('orders');
    fixture.detectChanges();
    expect(el('semantic-editor-fields')?.tagName).toBe('INPUT');
  });

  describe('an approved one', () => {
    const buttons = () =>
      Array.from(
        fixture.nativeElement.querySelectorAll('mat-dialog-actions button')
      ).map(b => (b as HTMLElement).textContent?.trim());
    const draft = { ...approvedQuery, status: 'draft' } as SemanticEntry;

    it('has Save, which keeps it approved', () => {
      setup({ service: 'db', kind: 'query', entry: approvedQuery });
      expect(buttons()).toEqual(['Save', 'Move to drafts', 'Cancel']);
      api.update.mockReturnValue(of(draft));
      const again = { ...approvedQuery, description: 'x' };
      api.approve.mockReturnValue(of(again));
      component.limit = 5;
      el('semantic-editor-save')!.click();
      expect(api.approve).toHaveBeenCalledWith('db', 7);
      expect(close).toHaveBeenCalledWith(again);
    });

    it('moves to the drafts, changed or not', () => {
      setup({ service: 'db', kind: 'query', entry: approvedQuery });
      api.unapprove.mockReturnValue(of(draft));
      el('semantic-editor-save-draft')!.click();
      expect(api.update).not.toHaveBeenCalled();
      expect(api.unapprove).toHaveBeenCalledWith('db', 7);
      expect(close).toHaveBeenCalledWith(draft);
    });

    it('any other has Save draft, Save and approve', () => {
      setup({ service: 'db', kind: 'query', entry: draft });
      expect(buttons()).toEqual(['Save and approve', 'Save draft', 'Cancel']);
    });
  });

  describe('a note or a term without a table', () => {
    const reach = 'Choose a table, or send to every role';

    it.each(['note', 'term'])('a %s: needs one, or every role', kind => {
      setup({ service: 'db', kind });
      component.onNameChange('rates');
      component.text = component.meaning = 'In basis points.';
      component.save(false);
      fixture.detectChanges();
      expect(component.errors).toEqual({ reach });
      expect(fixture.nativeElement.querySelector('mat-error').textContent).toBe(
        reach
      );
      api.create.mockReturnValue(of({ id: 1 } as SemanticEntry));
      if (kind === 'note') {
        component.onTargetTableChange(component.targets[0], 'orders');
      } else {
        component.onMapTableChange('orders');
      }
      component.save(false);
      expect(api.create).toHaveBeenCalledTimes(1);
    });

    it('one stored like that can stay so, until it says something else', () => {
      const entry = {
        ...approvedQuery,
        kind: 'note',
        definition: { text: 'Cents.', severity: 'info' },
      } as SemanticEntry;
      setup({ service: 'db', kind: 'note', entry });
      api.update.mockReturnValue(of(entry));
      component.description = 'Checked';
      component.save(true);
      expect(api.update).toHaveBeenCalledTimes(1);
      component.saving = false;
      component.text = 'Dollars.';
      component.save(true);
      expect(component.errors).toEqual({ reach });
      component.serviceWide = true;
      component.save(true);
      expect(api.update).toHaveBeenCalledTimes(2);
    });
  });

  describe('known values', () => {
    const term = (
      name: string,
      maps_to: Record<string, unknown>,
      status = 'approved'
    ) =>
      ({
        ...approvedQuery,
        kind: 'term',
        name,
        status,
        definition: { meaning: name, maps_to },
      }) as SemanticEntry;
    const terms = [
      term('paid', { table: 'orders', field: 'status', value: 2 }),
      term('any status', { table: 'orders', field: 'status' }),
      term('gone', { table: 'orders', field: 'status', value: 9 }, 'stale'),
      term('other', { table: 'lines', field: 'status', value: 3 }),
      approvedQuery,
    ];
    const paid = { status: [{ value: '2', name: 'paid' }] };

    it('come from the terms of the catalog, read once a table is picked', () => {
      setup({ service: 'db', kind: 'metric' });
      expect(api.list).not.toHaveBeenCalled();
      api.list.mockReturnValue(of(terms));
      component.onTableChange('orders');
      component.onTableChange('lines');
      component.onTableChange('orders');
      expect(api.list).toHaveBeenCalledTimes(1);
      expect(component.knownValues('orders')).toEqual(paid);
      expect(component.knownValues('orders')).toBe(
        component.knownValues('orders')
      );
    });

    it('are not read again when the page passes them', () => {
      setup({ service: 'db', kind: 'metric', terms });
      component.onTableChange('orders');
      expect(api.list).not.toHaveBeenCalled();
      expect(component.knownValues('orders')).toEqual(paid);
    });

    it('are only left out when the catalog cannot be read', () => {
      setup({ service: 'db', kind: 'metric' });
      api.list.mockReturnValue(refusal('no'));
      component.onTableChange('orders');
      expect(component.knownValues('orders')).toEqual({});
      expect(component.run).not.toBeNull();
    });
  });

  it('a param renamed is asked for by its new name at once', () => {
    setup({ service: 'db', kind: 'query', entry: approvedQuery });
    const dialog: HTMLElement = fixture.nativeElement;
    el('semantic-run')!.click();
    fixture.detectChanges();
    const label = () => dialog.querySelector('.run__label')?.textContent;
    expect(label()).toBe('customer_id');
    const name = el('semantic-condition-param') as HTMLInputElement;
    name.value = 'who';
    name.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(label()).toBe('who');
  });

  it('Split by says what it takes', () => {
    setup({ service: 'db', kind: 'metric' });
    expect(
      (el('semantic-editor-group-by') as HTMLInputElement).placeholder
    ).toBe('Column');
  });

  it('names its Remove buttons and the kind of note', () => {
    setup({ service: 'db', kind: 'note' });
    component.onTargetTableChange(component.targets[0], 'orders');
    component.targets[0].field = 'status';
    fixture.detectChanges();
    expect(
      fixture.nativeElement
        .querySelector('.sheet__remove')
        .getAttribute('aria-label')
    ).toBe('Remove orders.status');
    expect(el('semantic-editor-severity')!.getAttribute('aria-label')).toBe(
      'Kind of note'
    );
  });

  it('a description-only edit does not resend the definition', () => {
    setup({ service: 'db', kind: 'query', entry: approvedQuery });
    api.update.mockReturnValue(of(approvedQuery));
    component.description = 'Checked with finance';
    component.save(false);
    expect(api.update).toHaveBeenCalledWith('db', 7, {
      description: 'Checked with finance',
    });
  });

  it('blocks a save the server would reject and shows its 400 inline', () => {
    setup({ service: 'db', kind: 'metric' });
    component.save(false);
    expect(component.errors).toEqual({
      name: 'Enter a name',
      table: 'Choose a table',
    });
    expect(api.create).not.toHaveBeenCalled();

    component.onNameChange('revenue');
    component.onTableChange('orders');
    component.aggregates[0].function = 'SUM';
    component.aggregates[0].field = 'amount';
    api.create.mockReturnValue(
      refusal('resource[0] (revenue): column orders.amount does not exist')
    );
    component.save(false);
    fixture.detectChanges();
    expect(component.errors).toEqual({});
    expect(problem()).toBe('column orders.amount does not exist');
    expect(component.saving).toBe(false);
    expect(close).not.toHaveBeenCalled();
  });

  describe('a stored mapping', () => {
    const term = (maps_to: Record<string, unknown>): SemanticEntry => ({
      ...approvedQuery,
      kind: 'term',
      name: 'paid claim',
      definition: { meaning: 'Paid', maps_to },
    });

    it.each([2, 0, true, false, null, '', '3'])(
      'keeps value %p, with its type, when something else is edited',
      value => {
        const map = { table: 'orders', field: 'status', value };
        setup({ service: 'db', kind: 'term', entry: term(map) });
        expect(component.mapMode).toBe('value');
        expect(component.mapValue).toBe(String(value));
        api.update.mockReturnValue(
          of({ ...term(map), description: 'reviewed' })
        );
        component.description = 'reviewed';
        component.save(false);
        expect(api.update).toHaveBeenLastCalledWith('db', 7, {
          description: 'reviewed',
        });
        // A save closes the dialog; go on as if it had been opened again.
        component.saving = false;
        component.meaning = 'Paid in full';
        component.save(false);
        expect(api.update.mock.calls[1][2].definition).toEqual({
          meaning: 'Paid in full',
          maps_to: map,
        });
      }
    );

    it('shows and keeps a filter stored beside the value', () => {
      const map = {
        table: 'orders',
        field: 'status',
        value: '3',
        filter: 'id > 1',
      };
      setup({ service: 'db', kind: 'term', entry: term(map) });
      expect(
        fixture.nativeElement.querySelector(
          '[data-testid="semantic-editor-map-filter"]'
        )
      ).not.toBeNull();
      api.update.mockReturnValue(of(approvedQuery));
      component.meaning = 'x';
      component.save(false);
      expect(api.update.mock.calls[0][2].definition).toEqual({
        meaning: 'x',
        maps_to: map,
      });
    });

    it('clearing the column drops the value and keeps the filter', () => {
      setup({
        service: 'db',
        kind: 'term',
        entry: term({
          table: 'orders',
          field: 'status',
          value: 3,
          filter: 'id > 1',
        }),
      });
      api.update.mockReturnValue(of(approvedQuery));
      component.onMapFieldChange('');
      component.save(false);
      expect(api.update.mock.calls[0][2].definition).toEqual({
        meaning: 'Paid',
        maps_to: { table: 'orders', filter: 'id > 1' },
      });
    });

    it('an emptied value still has to be filled in', () => {
      setup({
        service: 'db',
        kind: 'term',
        entry: term({ table: 'orders', field: 'status', value: 0 }),
      });
      component.mapValue = '';
      component.save(false);
      expect(component.errors).toEqual({ mapValue: 'Enter the value' });
      expect(api.update).not.toHaveBeenCalled();
    });
  });

  describe('Escape and a click outside', () => {
    const escape = () => keys.next({ keyCode: 27 } as unknown as KeyboardEvent);

    it('close an untouched form at once', () => {
      setup({ service: 'db', kind: 'query', entry: approvedQuery });
      escape();
      expect(close).toHaveBeenCalledTimes(1);
      backdrop.next({} as MouseEvent);
      expect(close).toHaveBeenCalledTimes(2);
      expect(confirm).not.toHaveBeenCalled();
    });

    it('ask first once something was typed, and wait for a running save', () => {
      setup({ service: 'db', kind: 'note' });
      component.onTextChange('A paragraph');
      confirm.mockReturnValue(false);
      backdrop.next({} as MouseEvent);
      expect(confirm).toHaveBeenCalledTimes(1);
      expect(close).not.toHaveBeenCalled();
      component.saving = true;
      escape();
      expect(confirm).toHaveBeenCalledTimes(1);
      component.saving = false;
      confirm.mockReturnValue(true);
      escape();
      expect(close).toHaveBeenCalledTimes(1);
    });

    it('and so does Cancel, which gives the focus back when one stays', () => {
      setup({ service: 'db', kind: 'term' });
      document.body.appendChild(fixture.nativeElement);
      const cancel = el('semantic-editor-cancel')!;
      component.meaning = 'zz';
      confirm.mockReturnValue(false);
      cancel.focus();
      cancel.click();
      expect(close).not.toHaveBeenCalled();
      const { data, restoreFocus } = open.mock.calls[0][1];
      expect(data).toMatchObject({
        cancel: 'Keep editing',
        confirm: 'Discard',
      });
      expect(restoreFocus === cancel).toBe(true);
      confirm.mockReturnValue(true);
      cancel.click();
      expect(close).toHaveBeenCalledWith(undefined);
    });
  });

  it('Send to every role is stored as service_wide only when ticked', () => {
    setup({ service: 'db', kind: 'note' });
    expect(el('semantic-editor-service-wide')).not.toBeNull();
    api.create.mockReturnValue(of({ id: 1 } as SemanticEntry));
    component.onNameChange('test rows');
    component.text = 'Rows with total 0 are tests.';
    component.onTargetTableChange(component.targets[0], 'orders');
    component.save(false);
    expect(api.create.mock.calls[0][1].definition).toEqual({
      text: 'Rows with total 0 are tests.',
      severity: 'warning',
      applies_to: [{ table: 'orders' }],
    });
  });

  it('Send to every role shows without a table, and whenever it is on', () => {
    setup({ service: 'db', kind: 'note' });
    component.onTargetTableChange(component.targets[0], 'orders');
    fixture.detectChanges();
    expect(el('semantic-editor-service-wide')).toBeNull();
    component.serviceWide = true;
    fixture.detectChanges();
    expect(el('semantic-editor-service-wide')).not.toBeNull();
    api.create.mockReturnValue(of({ id: 1 } as SemanticEntry));
    component.onTextChange('Rows with total 0 are tests.');
    component.save(false);
    expect(api.create.mock.calls[0][1].definition).toMatchObject({
      service_wide: true,
      applies_to: [{ table: 'orders' }],
    });
  });

  it('metrics and queries have no service-wide switch', () => {
    setup({ service: 'db', kind: 'metric' });
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="semantic-editor-service-wide"]'
      )
    ).toBeNull();
  });

  describe('Save and approve', () => {
    const draft = { ...approvedQuery, id: 9, status: 'draft' } as SemanticEntry;
    const fill = () => {
      component.onQuestionChange('Open orders?');
      component.onTableChange('orders');
    };

    it('creates, approves, and returns the approved one', () => {
      setup({ service: 'db', kind: 'query' });
      fill();
      const approved = { ...draft, status: 'approved' } as SemanticEntry;
      api.create.mockReturnValue(of(draft));
      api.approve.mockReturnValue(of(approved));
      component.save(true);
      expect(api.create).toHaveBeenCalledWith('db', {
        kind: 'query',
        name: 'Open orders?',
        definition: { question: 'Open orders?', table: 'orders' },
      });
      expect(api.approve).toHaveBeenCalledWith('db', 9);
      expect(close).toHaveBeenCalledWith(approved);
    });

    it('stays open on the stored draft when only the approval is refused', () => {
      setup({ service: 'db', kind: 'query' });
      fill();
      const stored = {
        ...draft,
        name: 'Open orders?',
        description: null,
        definition: { question: 'Open orders?', table: 'orders' },
      } as SemanticEntry;
      api.create.mockReturnValue(of(stored));
      api.approve.mockReturnValue(
        refusal("Cannot approve 'Open orders?': orders.x does not exist")
      );
      component.save(true);
      fixture.detectChanges();
      expect(problem()).toBe(
        'Saved as a draft. It can’t be approved yet: orders.x does not exist'
      );
      expect(el('semantic-editor-title')?.textContent).toContain('Edit query');
      expect(close).not.toHaveBeenCalled();

      // Nothing is unsaved, so leaving does not ask, and returns the draft.
      keys.next({ keyCode: 27 } as unknown as KeyboardEvent);
      expect(confirm).not.toHaveBeenCalled();
      expect(close).toHaveBeenLastCalledWith(stored);

      // The next save changes that draft instead of adding a second one.
      component.limit = 5;
      const changed = { ...stored, id: 9 } as SemanticEntry;
      api.update.mockReturnValue(of(changed));
      api.approve.mockReturnValue(of(changed));
      component.save(true);
      expect(api.create).toHaveBeenCalledTimes(1);
      expect(api.update).toHaveBeenCalledWith('db', 9, {
        definition: { question: 'Open orders?', table: 'orders', limit: 5 },
      });
    });

    it('approves an untouched draft without saving it again', () => {
      setup({ service: 'db', kind: 'query', entry: draft });
      api.approve.mockReturnValue(of(approvedQuery));
      component.save(true);
      expect(api.update).not.toHaveBeenCalled();
      expect(api.approve).toHaveBeenCalledWith('db', 9);
    });

    it('sends one request at a time', () => {
      setup({ service: 'db', kind: 'query' });
      fill();
      const pending = new Subject<SemanticEntry>();
      api.create.mockReturnValue(pending);
      component.save(true);
      component.save(true);
      component.save(false);
      expect(api.create).toHaveBeenCalledTimes(1);
    });
  });

  describe('what is stored stays as written', () => {
    const query = (extra: Record<string, unknown>): SemanticEntry => ({
      ...approvedQuery,
      definition: { question: 'Q?', table: 'orders', ...extra } as never,
    });

    it.each<[string, Record<string, unknown>]>([
      ['a filter', { filter: ' (status=1)  AND (id<9) ' }],
      ['an order', { order: 'id  DESC , status' }],
      ['an order shown as text', { order: 'id desc nulls last' }],
      ['relationships', { related: 'items_by_order_id, gone_by_id' }],
      ['columns the table no longer has', { fields: ['status', 'old', 'id'] }],
    ])('%s', (_, extra) => {
      setup({ service: 'db', kind: 'query', entry: query(extra) });
      component.question = 'Edited?';
      api.update.mockReturnValue(of(approvedQuery));
      component.save(false);
      expect(api.update.mock.calls[0][2].definition).toEqual({
        question: 'Edited?',
        table: 'orders',
        ...extra,
      });
    });

    it('a table the schema no longer lists is still offered', () => {
      setup({ service: 'db', kind: 'query', entry: query({ table: 'gone' }) });
      expect(component.tables).toEqual(['orders', 'gone']);
    });

    it('an order that is more than columns stays a text field', () => {
      const order = 'id desc nulls last';
      setup({ service: 'db', kind: 'query', entry: query({ order }) });
      expect(el('semantic-editor-order')).not.toBeNull();
      expect(el('semantic-editor-sort')).toBeNull();
    });
  });

  it('sorts by picked columns', () => {
    setup({ service: 'db', kind: 'query' });
    component.onTableChange('orders');
    component.sorts![0].column = 'id';
    component.sorts![0].desc = true;
    component.addSort();
    component.sorts![1].column = 'status';
    component.writeSorts();
    expect(component.order).toBe('id desc, status asc');
    component.removeSort(0);
    expect(component.order).toBe('status asc');
  });

  describe('the name', () => {
    it('follows the question until one is typed', () => {
      setup({ service: 'db', kind: 'query' });
      component.onQuestionChange('  Which orders are   open? ');
      expect(component.name).toBe('Which orders are open?');
      component.onNameChange('open orders');
      component.onQuestionChange('Which orders are late?');
      expect(component.name).toBe('open orders');
      component.onNameChange('');
      component.onQuestionChange('Which orders are lost?');
      expect(component.name).toBe('Which orders are lost?');
    });

    it('of a stored query is not touched by its question', () => {
      setup({ service: 'db', kind: 'query', entry: approvedQuery });
      component.onQuestionChange('Something else?');
      expect(component.name).toBe('orders for a customer');
    });

    it('of a note is how its text starts', () => {
      setup({ service: 'db', kind: 'note' });
      component.onTextChange('Amounts are in cents. Divide by 100.');
      expect(component.name).toBe('Amounts are in cents');
    });

    it('is cut between words, within what the server stores', () => {
      expect(nameFrom('one two three', 9)).toBe('one two');
      expect(nameFrom('one two three', 7)).toBe('one two');
      expect(nameFrom('one, two', 5)).toBe('one');
      expect(nameFrom('x'.repeat(200), 128)).toHaveLength(128);
    });
  });

  describe('Run', () => {
    it('gets the definition on screen once it is whole', () => {
      setup({ service: 'db', kind: 'metric' });
      expect(component.run).toBeNull();
      component.onTableChange('orders');
      // It needs no name to run.
      const target = component.run;
      expect(target).toEqual({
        kind: 'metric',
        definition: {
          table: 'orders',
          aggregates: [{ function: 'COUNT', field: '*' }],
        },
      });
      expect(component.run).toBe(target);
      component.filterComplete = false;
      expect(component.run).toBeNull();
    });

    it('is there for a term only when it points at rows', () => {
      setup({ service: 'db', kind: 'term' });
      component.meaning = 'Paid';
      expect(component.canRun).toBe(false);
      component.onMapTableChange('orders');
      expect(component.canRun).toBe(false);
      component.setMapMode('value');
      expect(component.canRun).toBe(true);
      expect(component.run).toBeNull();
      component.onMapFieldChange('customer_id');
      component.mapMode = 'value';
      component.mapValue = '3';
      expect(component.run).toMatchObject({
        definition: {
          maps_to: { table: 'orders', field: 'customer_id', value: 3 },
        },
      });
    });

    it('is not there for a note', () => {
      setup({ service: 'db', kind: 'note' });
      expect(component.canRun).toBe(false);
    });
  });

  it('a value has to fit its column, and gets its type', () => {
    setup({ service: 'db', kind: 'term' });
    component.onNameChange('paid');
    component.meaning = 'Paid';
    component.onMapTableChange('orders');
    component.onMapFieldChange('customer_id');
    component.setMapMode('value');
    component.mapValue = 'three';
    component.save(false);
    expect(component.errors).toEqual({ mapValue: 'Enter a whole number' });
    component.onMapFieldChange('status');
    component.mapMode = 'value';
    component.mapValue = '007';
    expect(component.run).toMatchObject({
      definition: { maps_to: { value: '007' } },
    });
  });

  it('puts the focus on the first field to fix', async () => {
    setup({ service: 'db', kind: 'term' });
    document.body.appendChild(fixture.nativeElement);
    component.onNameChange('paid');
    component.save(false);
    fixture.detectChanges();
    await new Promise(done => setTimeout(done));
    expect(document.activeElement).toBe(el('semantic-editor-meaning'));
    expect(
      el('semantic-editor-meaning')?.closest('.mat-form-field-invalid')
        ?.textContent
    ).toContain('Enter what it means');
  });

  it('keeps the focus in the rows when one is added or removed', async () => {
    setup({ service: 'db', kind: 'note' });
    document.body.appendChild(fixture.nativeElement);
    const settle = async () => {
      fixture.detectChanges();
      await new Promise(done => setTimeout(done));
      return (document.activeElement as HTMLElement)?.dataset['testid'];
    };
    component.onTargetTableChange(component.targets[0], 'orders');
    fixture.detectChanges();
    el('semantic-editor-add-target')!.click();
    expect(await settle()).toBe('semantic-editor-target-table');
    expect(component.targets).toHaveLength(2);
    const remove = () =>
      (
        fixture.nativeElement.querySelector('.sheet__remove') as HTMLElement
      ).click();
    component.onTargetTableChange(component.targets[1], 'orders');
    fixture.detectChanges();
    remove();
    expect(await settle()).toBe('semantic-editor-add-target');
    remove();
    expect(await settle()).toBe('semantic-editor-target-table');
    expect(component.targets).toEqual([{ table: '', field: '' }]);
  });

  it('a condition without a value blocks the save', () => {
    setup({ service: 'db', kind: 'metric' });
    component.onNameChange('orders');
    component.onTableChange('orders');
    fixture.detectChanges();
    el('semantic-conditions-add')!.click();
    fixture.detectChanges();
    const column = fixture.nativeElement.querySelector(
      '[data-testid="semantic-condition-column"]'
    ) as HTMLInputElement;
    column.focus();
    column.value = 'id';
    column.dispatchEvent(new Event('input'));
    column.dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    component.save(false);
    fixture.detectChanges();
    expect(api.create).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('Enter the value');
  });

  it('works without a schema: every picker takes what is typed', () => {
    setup({ service: 'db', kind: 'metric', tables: null }, null);
    component.onNameChange('n');
    component.onTableChange('legacy');
    fixture.detectChanges();
    expect(component.hasFields('legacy')).toBe(false);
    component.addChip(component.groupBy, {
      value: 'region',
      chipInput: { clear: jest.fn() },
    } as never);
    api.create.mockReturnValue(of({ id: 1 } as SemanticEntry));
    component.save(false);
    expect(api.create.mock.calls[0][1].definition).toEqual({
      table: 'legacy',
      aggregates: [{ function: 'COUNT', field: '*' }],
      group_by: ['region'],
    });
  });

  it('shows why an out-of-date one broke', () => {
    const entry = {
      ...approvedQuery,
      status: 'stale',
      stale_reason: 'orders.status does not exist',
    };
    setup({ service: 'db', kind: 'query', entry });
    expect(problem()).toBe('orders.status does not exist');
  });

  it.each([
    ['term', { meaning: 'x' }, null, false],
    ['term', { meaning: 'x' }, 'About it', true],
    ['note', { text: 'x', severity: 'info' }, null, true],
    ['query', { question: 'x', table: 'orders' }, null, true],
    ['query', { question: approvedQuery.name, table: 'orders' }, null, false],
    ['query', { question: 'x', table: 'orders', examples: ['y'] }, null, true],
  ])(
    'More options of a stored %s %j opens only with something in it',
    (kind, definition, description, open) => {
      const entry = { ...approvedQuery, kind, definition, description };
      setup({ service: 'db', kind, entry });
      expect(component.optionsOpen).toBe(open);
    }
  );
});
