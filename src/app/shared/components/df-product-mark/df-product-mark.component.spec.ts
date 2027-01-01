import * as fs from 'fs';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { GOLD_SERVICES, SILVER_SERVICES } from '../../constants/services';
import { DfProductMarkComponent } from './df-product-mark.component';
import { PRODUCT_MARKS } from './product-marks';

const DATABASES = [
  'alloydb',
  'apache_hive',
  'aws_dynamodb',
  'aws_redshift_db',
  'azure_documentdb',
  'azure_table',
  'bigquery',
  'cassandra',
  'couchdb',
  'databricks',
  'dremio',
  'firebird',
  'hana',
  'ibmdb2',
  'informix',
  'mariadb',
  'memsql',
  'mongodb',
  'mysql',
  'oracle',
  'pgsql',
  'salesforce_db',
  'snowflake',
  'sqlanywhere',
  'sqlite',
  'sqlsrv',
  'trino',
];

describe('product marks', () => {
  it('has one for every kind of database', () => {
    const locked = [...SILVER_SERVICES, ...GOLD_SERVICES]
      .filter(({ group }) => ['Database', 'Big Data'].includes(group))
      .map(({ name }) => name);
    const missing = [...DATABASES, ...locked].filter(
      name => !PRODUCT_MARKS[name]
    );
    expect(missing).toEqual([]);
  });

  it('says of each where it comes from', () => {
    const doc = fs.readFileSync('docs/product-marks.md', 'utf8');
    const rows = Array.from(doc.matchAll(/^\|[^|]+\| `(\w+)` +\| *\S/gm));
    expect(rows.map(([, name]) => name).sort()).toEqual(
      Object.keys(PRODUCT_MARKS).sort()
    );
  });
});

describe('DfProductMarkComponent', () => {
  let fixture: ComponentFixture<DfProductMarkComponent>;
  const drawn = () =>
    fixture.nativeElement.querySelector('path').getAttribute('d');
  const show = async (type: string) => {
    fixture.componentRef.setInput('type', type);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  beforeEach(() => {
    fixture = TestBed.createComponent(DfProductMarkComponent);
  });

  it('draws the mark of the type and follows when it changes', async () => {
    await show('pgsql');
    expect(drawn()).toBe(PRODUCT_MARKS['pgsql']);
    await show('mysql');
    expect(drawn()).toBe(PRODUCT_MARKS['mysql']);
  });

  it('stays empty for a type it does not know', async () => {
    await show('somethingelse');
    expect(drawn()).toBeNull();
  });

  it('is hidden from screen readers', () => {
    const svg = fixture.nativeElement.querySelector('svg');
    expect(svg.getAttribute('aria-hidden')).toBe('true');
  });
});
