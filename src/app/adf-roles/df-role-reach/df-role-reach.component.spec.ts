import { FormArray, FormControl, FormGroup } from '@angular/forms';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of, throwError } from 'rxjs';
import { DfApiLookupService } from 'src/app/shared/components/df-scope-map/api-lookup.service';
import { accessGroup } from '../df-roles-access/access-row';
import { DfRoleReachComponent } from './df-role-reach.component';

const services = [
  { id: 10, name: 'claims', label: 'Health claims' },
  { id: 11, name: 'lending', label: 'Lending' },
] as any[];
const [READ, CREATE] = [0, 1];

describe('DfRoleReachComponent', () => {
  let fixture: ComponentFixture<DfRoleReachComponent>;
  let page: DfRoleReachComponent;
  const paths = jest.fn();

  const open = (...rows: Parameters<typeof accessGroup>[0][]) => {
    fixture = TestBed.createComponent(DfRoleReachComponent);
    page = fixture.componentInstance;
    page.formArray = new FormArray(rows.map(row => accessGroup(row))) as any;
    page.roleForm = new FormGroup({
      id: new FormControl(3),
      serviceAccess: page.formArray,
    });
    page.visible = rows.map(() => true);
    page.services = services;
    fixture.detectChanges();
  };
  const saved = () =>
    page.formArray
      .getRawValue()
      .filter((_, i) => page.visible[i])
      .map((r: any) => [r.service, r.component, r.access]);
  const line = (table: string) =>
    page.entries[0].lines.find(l => l.table === table)!;

  beforeEach(() => {
    paths.mockReset();
    paths.mockReturnValue(
      of(['', '*', '_schema/a/', '_table/*', '_table/a/', '_table/b/'])
    );
    TestBed.configureTestingModule({
      imports: [
        DfRoleReachComponent,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [{ provide: DfApiLookupService, useValue: { paths } }],
    });
  });

  it('says what the role can do, one line for each API', () => {
    open(
      { id: 1, serviceId: 11, component: '*', verbMask: 31 },
      { id: 2, serviceId: 10, component: '_table/a/*' }
    );
    expect(page.entries.map(e => e.label)).toEqual([
      'Health claims',
      'Lending',
    ]);
    expect(page.entries[0].words.params).toMatchObject({ first: 'a' });
    expect(page.options).toEqual([]);
  });

  it('adds and takes away a table with a tick', () => {
    open({ id: 1, serviceId: 10, component: '_table/a/*' });
    const [entry] = page.entries;
    page.toggle(entry);
    page.set(entry, line('b'), page.actions[READ], true);
    expect(saved()).toEqual([
      [10, '_table/a/*', [1]],
      [10, '_table/b/*', [1]],
    ]);
    page.set(entry, line('a'), page.actions[READ], false);
    page.set(entry, line('b'), page.actions[CREATE], true);
    expect(saved()).toEqual([[10, '_table/b/*', [1, 2]]]);
    // The saved row is still named, so that the save can remove it.
    expect(page.formArray).toHaveLength(2);
  });

  it('keeps an API in view after its last tick', () => {
    open({ serviceId: 10, component: '_table/a/*' });
    const [entry] = page.entries;
    page.toggle(entry);
    page.set(entry, line('a'), page.actions[READ], false);
    expect(saved()).toEqual([]);
    expect(page.entries).toHaveLength(1);
    expect(line('a').ticks[READ]).toBe('off');
  });

  it('adds and removes a whole API', () => {
    open();
    page.addApi(10);
    expect(page.entries[0].open).toBe(true);
    expect(page.entries[0].lines).toHaveLength(4);
    expect(saved()).toEqual([]);
    page.removeApi(page.entries[0]);
    expect(page.entries).toEqual([]);
    expect(page.options).toHaveLength(2);
  });

  it('offers to read the tables again when that failed', () => {
    paths.mockReturnValueOnce(throwError(() => new Error('down')));
    open({ serviceId: 10, component: '_table/a/*' });
    expect(page.entries[0].failed).toBe(true);
    page.retry(page.entries[0]);
    expect(page.entries[0].tables).toEqual(['a', 'b']);
  });
});
