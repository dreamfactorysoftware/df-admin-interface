import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { DfSemanticTablePickerComponent } from './df-semantic-table-picker.component';
import { filterTables } from './semantic-catalog';
import { translocoEn } from './semantic-i18n.testing';

const many = Array.from(
  { length: 1200 },
  (_, i) => `t_${String(i + 1).padStart(4, '0')}`
);

describe('filterTables', () => {
  it('caps what a picker renders and counts the rest', () => {
    const r = filterTables(many, '');
    expect(r.matches).toHaveLength(50);
    expect(r.hidden).toBe(1150);
  });

  it('matches anywhere, case-insensitive, names starting with the query first', () => {
    const r = filterTables(
      ['customer_orders', 'orders', 'ORDER_lines', 'x'],
      'order'
    );
    expect(r.matches).toEqual(['orders', 'ORDER_lines', 'customer_orders']);
    expect(r.hidden).toBe(0);
  });
});

describe('DfSemanticTablePickerComponent', () => {
  let fixture: ComponentFixture<DfSemanticTablePickerComponent>;
  let picker: DfSemanticTablePickerComponent;
  let emitted: string[];

  function setup(tables: string[], value = '') {
    TestBed.configureTestingModule({
      imports: [
        DfSemanticTablePickerComponent,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot(translocoEn),
      ],
    });
    fixture = TestBed.createComponent(DfSemanticTablePickerComponent);
    picker = fixture.componentInstance;
    emitted = [];
    picker.valueChange.subscribe(v => emitted.push(v));
    fixture.componentRef.setInput('tables', tables);
    fixture.componentRef.setInput('value', value);
    fixture.componentRef.setInput('testId', 'tp');
    fixture.detectChanges();
  }

  function openPanel() {
    const input: HTMLInputElement =
      fixture.nativeElement.querySelector('[data-testid="tp"]');
    input.dispatchEvent(new Event('focusin'));
    input.focus();
    fixture.detectChanges();
  }

  const options = () =>
    Array.from(
      document.querySelectorAll('.cdk-overlay-container mat-option')
    ) as HTMLElement[];

  it('renders a bounded page of options for a 1,200-table service', () => {
    setup(many);
    openPanel();
    const opts = options();
    // 50 names plus the line that counts the rest.
    expect(opts).toHaveLength(51);
    expect(opts[50].textContent?.trim()).toBe('1150 more');
  });

  it('says so when nothing matches', () => {
    setup(['orders']);
    openPanel();
    picker.onQuery('zzz');
    fixture.detectChanges();
    expect(options().map(o => o.textContent?.trim())).toEqual([
      'Nothing matches “zzz”.',
    ]);
  });

  it('typing narrows the options and does not change the value', () => {
    setup(many);
    picker.onQuery('t_119');
    fixture.detectChanges();
    expect(picker.matches).toEqual([
      't_1190',
      't_1191',
      't_1192',
      't_1193',
      't_1194',
      't_1195',
      't_1196',
      't_1197',
      't_1198',
      't_1199',
    ]);
    expect(emitted).toEqual([]);
  });

  it('commits a typed exact name on blur and reverts anything else', () => {
    setup(['orders', 'customers'], 'customers');
    picker.onQuery('ORDERS');
    picker.commit();
    expect(emitted).toEqual(['orders']);
    picker.onQuery('ord');
    picker.commit();
    expect(emitted).toEqual(['orders']);
    expect(picker.query).toBe('orders');
  });

  it('takes free text when the table list is unknown', () => {
    setup([]);
    picker.onQuery('legacy_orders');
    picker.commit();
    expect(emitted).toEqual(['legacy_orders']);
  });

  it('shows a word for a name, and takes the word too', () => {
    setup(['*', 'id', 'amount'], '*');
    fixture.componentRef.setInput('labels', { '*': 'rows' });
    fixture.detectChanges();
    expect(picker.query).toBe('rows');
    openPanel();
    expect(options().map(o => o.textContent?.trim())).toEqual([
      'rows',
      'id',
      'amount',
    ]);
    picker.onQuery('id');
    picker.commit();
    picker.onQuery('Rows');
    picker.commit();
    expect(emitted).toEqual(['id', '*']);
    // "rows" shown for "*" is no edit.
    picker.commit();
    expect(emitted).toHaveLength(2);
  });

  it('keeps what is being typed when the list arrives, and opens it', async () => {
    setup([]);
    openPanel();
    picker.onQuery('ord');
    fixture.componentRef.setInput('tables', ['orders']);
    fixture.detectChanges();
    expect(picker.query).toBe('ord');
    expect(picker.matches).toEqual(['orders']);
    await new Promise(done => setTimeout(done));
    fixture.detectChanges();
    expect(options().map(o => o.textContent?.trim())).toEqual(['orders']);
  });

  it('shows what is known about a name, only in the list', () => {
    setup(['state', 'id'], 'state');
    fixture.componentRef.setInput('descriptions', { state: 'C current' });
    fixture.detectChanges();
    openPanel();
    const about = options().map(
      o => o.querySelector('.sem-table-picker__about')?.textContent
    );
    expect(about).toEqual(['C current', undefined]);
    options()[0].click();
    expect(picker.query).toBe('state');
  });

  it('marks the field and shows the reason under it', () => {
    setup(['orders']);
    fixture.componentRef.setInput('error', 'Choose a table');
    fixture.detectChanges();
    const input: HTMLInputElement =
      fixture.nativeElement.querySelector('[data-testid="tp"]');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(
      fixture.nativeElement.querySelector('mat-error').textContent
    ).toContain('Choose a table');
  });
});
