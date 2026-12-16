import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogRef,
} from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { Subject, of, throwError } from 'rxjs';
import { DfSemanticEntryDialogComponent } from './df-semantic-entry-dialog.component';
import { SemanticEntry } from './semantic-catalog';
import { SemanticCatalogApiService } from './semantic-catalog-api.service';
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
    Pick<SemanticCatalogApiService, 'create' | 'update' | 'table'>
  >;
  let close: jest.Mock;
  let backdrop: Subject<MouseEvent>;
  let keys: Subject<KeyboardEvent>;
  let confirm: jest.Mock;

  function setup(data: Record<string, unknown>) {
    api = {
      create: jest.fn(),
      update: jest.fn(),
      table: jest
        .fn()
        .mockReturnValue(
          of({ fields: ['id', 'status', 'customer_id'], related: [] })
        ),
    };
    close = jest.fn();
    backdrop = new Subject();
    keys = new Subject();
    confirm = jest.fn();
    TestBed.configureTestingModule({
      imports: [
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
      ],
    });
    TestBed.overrideProvider(MatDialog, {
      useValue: { open: () => ({ afterClosed: () => of(confirm()) }) },
    });
    fixture = TestBed.createComponent(DfSemanticEntryDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  it('an untouched edit sends nothing and keeps the approval', () => {
    setup({ service: 'db', kind: 'query', entry: approvedQuery });
    component.save();
    expect(api.update).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledWith(approvedQuery);
  });

  it('a description-only edit does not resend the definition', () => {
    setup({ service: 'db', kind: 'query', entry: approvedQuery });
    api.update.mockReturnValue(of(approvedQuery));
    component.description = 'Checked with finance';
    component.save();
    expect(api.update).toHaveBeenCalledWith('db', 7, {
      description: 'Checked with finance',
    });
  });

  it('warns when filter placeholders and params disagree', () => {
    setup({ service: 'db', kind: 'query', entry: approvedQuery });
    component.filter = 'customer_id = {cid}';
    expect(component.mismatch).toEqual({
      undeclared: ['cid'],
      unused: ['customer_id'],
    });
    component.declareMissing();
    expect(component.params.map(p => p.name)).toEqual(['customer_id', 'cid']);
  });

  it('blocks a save the server would reject and shows its 400 inline', () => {
    setup({ service: 'db', kind: 'metric' });
    component.save();
    expect(component.clientErrors).toContain('Name is required.');
    expect(api.create).not.toHaveBeenCalled();

    component.name = 'revenue';
    component.onTableChange('orders');
    component.aggregates[0].field = 'amount';
    api.create.mockReturnValue(
      throwError(() => ({
        raw: {
          error: {
            message:
              'resource[0] (revenue): column orders.amount does not exist',
          },
        },
      }))
    );
    component.save();
    expect(component.clientErrors).toEqual([]);
    expect(component.serverError).toBe('column orders.amount does not exist');
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="semantic-editor-error"]'
      )?.textContent
    ).toContain('column orders.amount does not exist');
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
        api.update.mockReturnValue(of(approvedQuery));
        component.description = 'reviewed';
        component.save();
        expect(api.update).toHaveBeenLastCalledWith('db', 7, {
          description: 'reviewed',
        });
        component.meaning = 'Paid in full';
        component.save();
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
      component.save();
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
      component.save();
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
      component.save();
      expect(component.clientErrors).toEqual([
        'Enter the value this term maps to.',
      ]);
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
      component.text = 'A paragraph';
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
  });

  it('Visible to every role is stored as service_wide only when ticked', () => {
    setup({ service: 'db', kind: 'note' });
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="semantic-editor-service-wide"]'
      )
    ).not.toBeNull();
    api.create.mockReturnValue(of({ id: 1 } as SemanticEntry));
    component.name = 'test rows';
    component.text = 'Rows with total 0 are tests.';
    component.save();
    expect(api.create.mock.calls[0][1].definition).toEqual({
      text: 'Rows with total 0 are tests.',
      severity: 'warning',
    });
    component.serviceWide = true;
    component.save();
    expect(
      (api.create.mock.calls[1][1].definition as { service_wide?: boolean })
        .service_wide
    ).toBe(true);
  });

  it('metrics and queries have no service-wide switch', () => {
    setup({ service: 'db', kind: 'metric' });
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="semantic-editor-service-wide"]'
      )
    ).toBeNull();
  });
});
