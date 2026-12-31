import { DfRealValuesService } from 'src/app/shared/access/df-real-values.service';
import {
  provideRealValues,
  reads,
  realValues,
  valuesCaller,
} from 'src/app/shared/access/real-values.fixture';
import { FormArray, FormControl, FormGroup } from '@angular/forms';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { Subject, of, throwError } from 'rxjs';
import { DfApiLookupService } from 'src/app/shared/components/df-scope-map/api-lookup.service';
import { DfPersonalDialog } from 'src/app/shared/access/df-personal-dialog';
import {
  DfPersonalColumnsService,
  PersonalMap,
} from 'src/app/shared/access/df-personal-columns.service';
import { DfPaidReadsService } from 'src/app/shared/live/paid-reads.service';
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
  const ask = jest.fn();
  let personal: PersonalMap | null = null;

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
    personal = null;
    ask.mockReset();
    ask.mockReturnValue(of(true));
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
      providers: [
        provideRouter([]),
        provideRealValues(),
        { provide: DfPersonalDialog, useValue: {} },
        { provide: DfPaidReadsService, useValue: { ask } },
        { provide: DfApiLookupService, useValue: { paths } },
        {
          provide: DfPersonalColumnsService,
          useValue: { map: () => of(personal) },
        },
      ],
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

  it('has the way to cover what the role gives as stored', () => {
    TestBed.overrideProvider(DfRealValuesService, {
      useValue: {
        live$: of(
          realValues([
            valuesCaller('key', 4, {
              roleId: 3,
              reads: [reads('claims', 'a', { ssn: 'real' })],
            }),
          ])
        ),
      },
    });
    open({ id: 1, serviceId: 10, component: '_table/a/*' });
    const cover = () =>
      fixture.nativeElement.querySelector('[data-testid=values-cover]');
    expect(cover()).not.toBeNull();
    // Nothing to cover for a role that is not saved yet.
    page.roleForm.patchValue({ id: 0 });
    fixture.detectChanges();
    expect(cover()).toBeNull();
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

  it('asks about the cost of an API before its tables are read', () => {
    const answer = new Subject<boolean>();
    ask.mockReturnValueOnce(answer);
    open();
    paths.mockClear();
    page.addApi(10);
    expect(ask).toHaveBeenCalledWith(['claims']);
    expect(paths).not.toHaveBeenCalled();
    answer.next(true);
    expect(page.entries[0].tables).toEqual(['a', 'b']);
  });

  it('offers to read the tables again when that failed', () => {
    paths.mockReturnValueOnce(throwError(() => new Error('down')));
    open({ serviceId: 10, component: '_table/a/*' });
    expect(page.entries[0].failed).toBe(true);
    page.retry(page.entries[0]);
    expect(page.entries[0].tables).toEqual(['a', 'b']);
  });

  it('says how the role gets personal data, and where it could', () => {
    const column = (name: string) => ({
      column: name,
      verdict: 'masked',
      tier: null,
      class: null,
    });
    personal = {
      values: realValues(),
      tables: new Map([
        [
          'claims',
          new Map([
            ['a', [column('ssn')]],
            ['b', [column('email')]],
          ]),
        ],
      ]),
      labels: new Map(),
      unscanned: [],
    } as unknown as PersonalMap;
    open({ id: 1, serviceId: 10, component: '_table/a/*' });
    const [entry] = page.entries;
    page.toggle(entry);
    expect(entry.personal).toEqual({ key: 'real', columns: 'ssn' });
    expect(line('a').personal).toEqual({ key: 'real', columns: 'ssn' });
    expect(line('b').personal).toEqual({ key: 'has', columns: 'email' });
    page.set(entry, line('b'), page.actions[READ], true);
    expect(line('b').personal?.key).toBe('real');
  });

  it('says of undecided columns that they are to check, not real', () => {
    const column = { column: 'notes', verdict: 'review' };
    personal = {
      values: realValues(),
      tables: new Map([['claims', new Map([['a', [column]]])]]),
      labels: new Map(),
      unscanned: [],
    } as unknown as PersonalMap;
    open({ id: 1, serviceId: 10, component: '_table/a/*' });
    expect(page.entries[0].personal?.key).toBe('check');
  });

  describe('an API that is not in the list', () => {
    const text = (id: string) =>
      fixture.nativeElement
        .querySelector(`[data-testid="${id}"]`)
        ?.textContent.trim();
    const none = () => fixture.nativeElement.textContent as string;
    const NONE = 'roles.accessOverview.noAccessRules';

    it('is counted, has no line of its own, and stays in the role', () => {
      open(
        { id: 1, serviceId: 10, component: '_table/a/*' },
        { id: 2, serviceId: 7, component: '*' }
      );
      expect(page.entries.map(e => e.label)).toEqual(['Health claims']);
      expect(page.unseen).toEqual({
        key: 'scopeMap.unseenOne',
        params: { n: 1 },
      });
      expect(text('role-reach-unseen')).toContain('scopeMap.unseenOne');
      expect(saved().map(([service]) => service)).toEqual([10, 7]);
    });

    it('is not "no access"', () => {
      open({ id: 2, serviceId: 7, component: '*' });
      expect(none()).not.toContain(NONE);
      open();
      expect(none()).toContain(NONE);
      expect(text('role-reach-unseen')).toBeUndefined();
    });

    it('is not counted when the APIs could not be read', () => {
      open({ id: 2, serviceId: 7, component: '*' });
      fixture.componentRef.setInput('servicesFailed', true);
      page.services = [];
      page['refresh']();
      expect(page.unseen).toEqual({ key: 'roles.roleScope.apisFailed' });
    });
  });
});
