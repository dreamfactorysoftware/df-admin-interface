import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslocoTestingModule } from '@ngneat/transloco';
import {
  DfSemanticConditionsComponent,
  valueInput,
} from './df-semantic-conditions.component';
import { SemanticParam } from './semantic-catalog';
import { translocoEn } from './semantic-i18n.testing';

const types = {
  id: 'id',
  status: 'integer',
  name: 'string',
  day: 'date',
  paid: 'boolean',
};

describe('DfSemanticConditionsComponent', () => {
  let fixture: ComponentFixture<DfSemanticConditionsComponent>;
  let c: DfSemanticConditionsComponent;
  let filters: string[];
  let params: SemanticParam[][];
  let complete: boolean[];

  function setup(inputs: Record<string, unknown> = {}) {
    TestBed.configureTestingModule({
      imports: [
        DfSemanticConditionsComponent,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot(translocoEn),
      ],
    });
    fixture = TestBed.createComponent(DfSemanticConditionsComponent);
    c = fixture.componentInstance;
    filters = [];
    params = [];
    complete = [];
    // As a parent with two-way binding does.
    c.filterChange.subscribe(f => {
      filters.push(f);
      fixture.componentRef.setInput('filter', f);
    });
    c.paramsChange.subscribe(p => {
      params.push(p);
      fixture.componentRef.setInput('params', p);
    });
    c.completeChange.subscribe(v => complete.push(v));
    const all = { columns: Object.keys(types), types, params: [], ...inputs };
    Object.entries(all).forEach(([k, v]) =>
      fixture.componentRef.setInput(k, v)
    );
    fixture.detectChanges();
  }

  /** Typed into a field, as the browser reports it. */
  function type(id: string, text: string) {
    const input = all(id)[0] as HTMLInputElement;
    input.focus();
    input.value = text;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    return input;
  }

  const last = <T>(list: T[]) => list[list.length - 1];
  const all = (id: string): HTMLElement[] =>
    Array.from(fixture.nativeElement.querySelectorAll(`[data-testid="${id}"]`));

  it.each([
    "(status = 2) and (name like '%x%')",
    "name contains 'x'",
    'status<2 or id=7',
    '(a = 1) and ((b = 2) or (c = 3))',
  ])('opening and switching views leaves %p alone', filter => {
    setup({ filter });
    c.check();
    fixture.detectChanges();
    c.toggleText();
    if (c.fitsRows) c.toggleText();
    fixture.detectChanges();
    expect(filters).toEqual([]);
    expect(params).toEqual([]);
    expect(complete).toEqual([]);
    expect(c.filter).toBe(filter);
  });

  it('shows a filter as rows, or as text when rows cannot say it', async () => {
    setup({ filter: "(status = 2) and (name = 'x')" });
    expect(all('semantic-condition')).toHaveLength(2);
    fixture.componentRef.setInput('filter', 'not (status = 2)');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(all('semantic-condition')).toHaveLength(0);
    expect(
      (all('semantic-conditions-text')[0] as HTMLTextAreaElement).value
    ).toBe('not (status = 2)');
    expect(all('semantic-conditions-mode')).toHaveLength(0);
  });

  it('writes only the edited row anew', () => {
    setup({ filter: 'status<2 and id=7' });
    c.edit(c.rows[1], { value: '8' });
    expect(last(filters)).toBe('(status<2) and (id = 8)');
    c.setJoin('or');
    expect(last(filters)).toBe('(status<2) or (id = 8)');
    c.remove(0);
    expect(last(filters)).toBe('id = 8');
    c.remove(0);
    expect(last(filters)).toBe('');
  });

  it('says when a row is not in the filter yet, and what it needs', () => {
    setup();
    c.add();
    expect(c.check()).toBe(true);
    c.setColumn(c.rows[0], 'status');
    expect(last(filters)).toBe('');
    expect(complete).toEqual([false]);
    c.check();
    expect(c.rows[0].valueError).toBe('Enter the value.');
    c.edit(c.rows[0], { value: 'two' });
    c.check();
    expect(c.rows[0].valueError).toBe('Enter a whole number.');
    c.edit(c.rows[0], { value: '2' });
    expect(last(filters)).toBe('status = 2');
    expect(complete).toEqual([false, true]);
  });

  it('names the part of a value that cannot be used', () => {
    setup();
    c.add();
    c.setColumn(c.rows[0], 'name');
    c.edit(c.rows[0], { op: 'contains', value: 'made in china' });
    expect(c.check()).toBe(false);
    expect(c.rows[0].valueError).toBe('“ in ” can’t be used here.');
  });

  it('a required filter starts with a row and has to be filled in', () => {
    setup({ required: true });
    expect(all('semantic-condition')).toHaveLength(1);
    expect(all('semantic-condition-remove')).toHaveLength(0);
    expect(c.check()).toBe(false);
    expect(c.rows[0].columnError).toBe('Pick a column.');
  });

  describe('a value the agent fills in', () => {
    it('is a param named and typed after its column and operator', () => {
      setup();
      c.add();
      c.setColumn(c.rows[0], 'day');
      c.ask(c.rows[0], true);
      expect(last(filters)).toBe('day = {date}');
      expect(last(params)).toEqual([
        { name: 'date', type: 'date', description: '' },
      ]);
      // What is already said about it stays with it.
      c.editParam('date', { description: 'First day' });
      c.setOp(c.rows[0], '>=');
      expect(last(filters)).toBe('day >= {start_date}');
      expect(last(params)).toEqual([
        { name: 'start_date', type: 'date', description: 'First day' },
      ]);
      c.setOp(c.rows[0], '=');
      // Until it is renamed the name follows the column.
      c.setColumn(c.rows[0], 'status');
      expect(last(filters)).toBe('status = {status}');
      expect(last(params)[0].type).toBe('integer');
      c.ask(c.rows[0], false);
      expect(last(params)).toEqual([]);
    });

    it('keeps its type and description when renamed', () => {
      const stored = { name: 'since', type: 'date', description: 'First day' };
      setup({ filter: 'day >= {since}', params: [stored] });
      // Every key counts, so what shows the name follows it.
      for (const text of ['', 'start', 'start ', 'start day']) {
        type('semantic-condition-param', text);
      }
      expect(filters).toEqual(['day >= {start}', 'day >= {start_day}']);
      expect(last(params)).toEqual([{ ...stored, name: 'start_day' }]);
      const input = type('semantic-condition-param', 'start day ');
      expect(input.value).toBe('start day ');
      input.dispatchEvent(new Event('blur'));
      fixture.detectChanges();
      expect(input.value).toBe('start_day');
      c.editParam('start_day', { description: 'Edited' });
      type('semantic-condition-param', 'since');
      expect(last(params)[0].description).toBe('Edited');
    });

    it('a name typed on the way past another one leaves that one alone', () => {
      const day = { name: 'a', type: 'date', description: 'Other' };
      const id = { name: 'x', type: 'integer', description: 'Mine' };
      setup({ filter: '(id = {x}) and (day > {a})', params: [id, day] });
      type('semantic-condition-param', 'a');
      type('semantic-condition-param', 'ab');
      expect(last(params)).toEqual([day, { ...id, name: 'ab' }]);
    });

    it('a stored name never changes by itself', () => {
      setup({
        filter: 'day >= {start_date}',
        params: [{ name: 'start_date', type: 'date' }],
      });
      c.setOp(c.rows[0], '<=');
      expect(last(filters)).toBe('day <= {start_date}');
      c.setColumn(c.rows[0], 'status');
      expect(last(filters)).toBe('status <= {start_date}');
    });

    it('has its name labelled in sight', () => {
      setup({ filter: 'day >= {since}', params: [] });
      const field = all('semantic-condition-param')[0].closest(
        'mat-form-field'
      );
      expect(field!.querySelector('label')!.textContent).toBe('Name');
    });

    it('two rows on one column get two names', () => {
      setup();
      for (const op of ['>=', '<'] as const) {
        c.add();
        c.setColumn(last(c.rows), 'day');
        c.setOp(last(c.rows), op);
        c.ask(last(c.rows), true);
      }
      expect(last(filters)).toBe(
        '(day >= {start_date}) and (day < {end_date})'
      );
      c.setOp(c.rows[1], '>');
      expect(last(filters)).toBe(
        '(day >= {start_date}) and (day > {start_date_2})'
      );
    });

    it('is not offered where nobody fills anything in', () => {
      setup({ filter: 'status = 2', params: null });
      expect(all('semantic-condition-ask')).toHaveLength(0);
      c.edit(c.rows[0], { value: '3' });
      expect(params).toEqual([]);
    });
  });

  it('text: each {placeholder} is a param, and comes back as it was', () => {
    setup({ filter: 'not (status = 1)' });
    c.setText('not (day > {from})');
    fixture.detectChanges();
    expect(last(params)).toEqual([
      { name: 'from', type: 'string', description: '' },
    ]);
    expect(all('semantic-conditions-param')).toHaveLength(1);
    c.editParam('from', { type: 'date', description: 'First day' });
    c.setText('not (day > {fro})');
    c.setText('not (day > {from})');
    expect(last(params)).toEqual([
      { name: 'from', type: 'date', description: 'First day' },
    ]);
    c.setText('day > {from}');
    expect(c.fitsRows).toBe(true);
    c.toggleText();
    expect(c.rows[0].param).toBe('from');
    expect(last(filters)).toBe('day > {from}');
  });

  it('a new column keeps a value it can hold and drops any other', () => {
    setup({ filter: "name = '12'" });
    c.setColumn(c.rows[0], 'status');
    expect(last(filters)).toBe('status = 12');
    c.setColumn(c.rows[0], 'paid');
    expect(c.rows[0].value).toBe('');
    expect(c.rows[0].input).toBe('boolean');
    expect(last(filters)).toBe('');
  });

  it('lists: several values, typed or pasted', () => {
    setup({ filter: "name = 'a'" });
    c.setOp(c.rows[0], 'in');
    const chip = { value: 'b, a,c', chipInput: { clear: jest.fn() } };
    c.addValue(c.rows[0], chip as never);
    expect(last(filters)).toBe("name in ('a','b','c')");
    c.removeValue(c.rows[0], 'a');
    expect(last(filters)).toBe("name in ('b','c')");
    c.setOp(c.rows[0], '=');
    expect(last(filters)).toBe("name = 'b'");
  });

  it('a date is after or before, anything else more or less', async () => {
    setup({ filter: '(day >= {a}) and (id >= 1)' });
    await fixture.whenStable();
    fixture.detectChanges();
    const shown = all('semantic-condition-operator').map(e =>
      e.textContent?.trim()
    );
    expect(shown).toEqual(['is on or after', 'is at least']);
  });

  it('a column with a time of day keeps only the date words that hold', () => {
    setup({ filter: 'seen <= {a}', types: { seen: 'datetime' } });
    expect(c.opKey(c.rows[0], '=')).toBe('ops.=');
    expect(c.opKey(c.rows[0], '<=')).toBe('ops.<=');
    expect(c.opKey(c.rows[0], '>=')).toBe('dateOps.>=');
  });

  it('suggests the known values of a column, and takes the value', async () => {
    setup({
      filter: "name = 'x'",
      values: {
        name: [
          { value: 'C', name: 'current loan' },
          { value: 'L', name: 'late loan' },
        ],
      },
    });
    c.add();
    c.setColumn(c.rows[1], 'status');
    expect(c.suggestions(c.rows[1])).toEqual([]);
    c.edit(c.rows[0], { value: '' });
    fixture.detectChanges();
    await fixture.whenStable();
    const input = all('semantic-condition-value')[0];
    input.dispatchEvent(new Event('focusin'));
    fixture.detectChanges();
    const options = () =>
      Array.from(document.querySelectorAll('mat-option')).map(o =>
        o.textContent?.replace(/\s+/g, ' ').trim()
      );
    expect(options()).toEqual(['C current loan', 'L late loan']);
    type('semantic-condition-value', 'late');
    expect(options()).toEqual(['L late loan']);
    (document.querySelector('mat-option') as HTMLElement).click();
    expect(last(filters)).toBe("name = 'L'");
  });

  it('each Remove says which condition it removes', () => {
    setup({ filter: '(day > {a}) and (id = 1)' });
    c.add();
    fixture.detectChanges();
    expect(
      all('semantic-condition-remove').map(b => b.getAttribute('aria-label'))
    ).toEqual(['Remove day', 'Remove id', 'Remove condition']);
  });

  it.each([
    ['date', '2025-01-31', 'date'],
    ['date', '2025-01-31 10:00', 'text'],
    ['boolean', '1', 'text'],
    ['boolean', 'true', 'boolean'],
    ['integer', '1', 'decimal'],
    ['unknown', '', 'text'],
  ] as const)('a %s holding %p is shown in a %s control', (kind, v, input) => {
    expect(valueInput(kind, v)).toBe(input);
  });
});
