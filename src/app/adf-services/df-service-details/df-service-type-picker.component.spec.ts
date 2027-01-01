import { ChangeDetectorRef } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { ServiceType } from 'src/app/shared/types/service';
import { DfServiceTypePickerComponent } from './df-service-type-picker.component';

const type = (name: string, label: string) =>
  ({ name, label, group: 'Database' }) as ServiceType;

describe('DfServiceTypePickerComponent', () => {
  let fixture: ComponentFixture<DfServiceTypePickerComponent>;
  let picked: string[];
  let locked: string[];

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        DfServiceTypePickerComponent,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
    });
    fixture = TestBed.createComponent(DfServiceTypePickerComponent);
    const picker = fixture.componentInstance;
    picker.types = [
      type('cassandra', 'Cassandra'),
      type('pgsql', 'PostgreSQL'),
      type('alloydb', 'AlloyDB'),
      type('mysql', 'MySQL'),
    ];
    picker.lockedTypes = [type('snowflake', 'Snowflake')];
    picked = [];
    locked = [];
    picker.picked.subscribe(t => picked.push(t.name));
    picker.lockedPicked.subscribe(t => locked.push(t.name));
    fixture.detectChanges();
  });

  const buttons = () =>
    Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('li button')
    ) as HTMLButtonElement[];
  const labels = () =>
    buttons().map(b => b.querySelector('span')?.textContent?.trim());
  const search = (term: string) => {
    const input = fixture.nativeElement.querySelector('input');
    input.value = term;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    return input as HTMLInputElement;
  };

  it('lists the common types first, then the others by name', () => {
    expect(labels()).toEqual([
      'MySQL',
      'PostgreSQL',
      'Snowflake',
      'AlloyDB',
      'Cassandra',
    ]);
  });

  it('narrows by label or type name, and Enter takes the first match', () => {
    const input = search('pgsql');
    expect(labels()).toEqual(['PostgreSQL']);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(picked).toEqual(['pgsql']);
  });

  it('finds by the maker and by other usual names', () => {
    fixture.componentInstance.types = [
      type('aws_redshift_db', 'AWS Redshift DB'),
      type('azure_documentdb', 'Azure DocumentDB'),
      type('bigquery', 'BigQuery'),
      type('hana', 'SAP HANA'),
      type('ibmdb2', 'IBM DB2'),
      type('pgsql', 'PostgreSQL'),
      type('sqlsrv', 'SQL Server'),
    ];
    const found = (term: string) => {
      search(term);
      return labels();
    };
    expect(found('Microsoft')).toEqual(['SQL Server', 'Azure DocumentDB']);
    expect(found('mssql')).toEqual(['SQL Server']);
    expect(found('sqlserver')).toEqual(['SQL Server']);
    expect(found('postgres')).toEqual(['PostgreSQL']);
    expect(found('cosmos db')).toEqual(['Azure DocumentDB']);
    expect(found('cosmosdb')).toEqual(['Azure DocumentDB']);
    expect(found('google')).toEqual(['BigQuery']);
    expect(found('amazon')).toEqual(['AWS Redshift DB']);
    expect(found('ibm')).toEqual(['IBM DB2']);
    expect(found('sap')).toEqual(['SAP HANA']);
  });

  it('puts what is called so before what is only made by it', () => {
    fixture.componentInstance.types = [
      type('sqlsrv', 'SQL Server'),
      type('azure_table', 'Azure Table Storage'),
    ];
    const input = search('azure');
    expect(labels()).toEqual(['Azure Table Storage', 'SQL Server']);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(picked).toEqual(['azure_table']);
  });

  it('shows marks only where databases are listed', () => {
    const marks = () =>
      fixture.nativeElement.querySelectorAll('li df-product-mark').length;
    expect(marks()).toBe(0);
    fixture.componentRef.setInput('databases', true);
    fixture.detectChanges();
    expect(marks()).toBe(5);
  });

  it('reports a type the licence lacks separately', () => {
    search('snow');
    buttons()[0].click();
    expect(picked).toEqual([]);
    expect(locked).toEqual(['snowflake']);
  });

  it('marks a type whose driver the server lacks', () => {
    fixture.componentInstance.types = [
      { ...type('oracle', 'Oracle'), driver: { loaded: false, needs: 'oci8' } },
      { ...type('pgsql', 'PostgreSQL'), driver: { loaded: true } },
      type('mysql', 'MySQL'),
    ];
    fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
    fixture.detectChanges();
    const marked = (fixture.nativeElement as HTMLElement).querySelectorAll(
      '[data-testid^="no-driver-"]'
    );
    expect(marked).toHaveLength(1);
    expect(marked[0].closest('button')?.textContent).toContain('Oracle');
  });
});
