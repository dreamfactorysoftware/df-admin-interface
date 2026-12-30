import {
  ComponentFixture,
  TestBed,
  fakeAsync,
  tick,
} from '@angular/core/testing';
import { createTestBedConfig } from '../../utilities/testbed-config';
import {
  DfManageTableComponent,
  DfManageTableModules,
} from './df-manage-table.component';
import { Component } from '@angular/core';
import { ActivatedRoute, Params, Router } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { BehaviorSubject, of } from 'rxjs';

interface MockTableDataType {
  id: number;
  name: string;
  description: string;
  isActive: boolean;
}

@Component({
  standalone: true,
  templateUrl: './df-manage-table.component.html',
  imports: [...DfManageTableModules],
})
class TestManageTableComponent<
  MockTableDataType,
> extends DfManageTableComponent<MockTableDataType> {
  override columns: {
    columnDef: string;
    cell?: ((element: MockTableDataType) => any) | undefined;
    header?: string | undefined;
  }[] = [];
  override mapDataToTable(data: any[]): MockTableDataType[] {
    throw new Error('Method not implemented.');
  }
  override refreshTable(
    limit?: number | undefined,
    offset?: number | undefined,
    filter?: string | undefined
  ): void {
    throw new Error('Method not implemented.');
  }
  override filterQuery(value: string): string {
    throw new Error('Method not implemented.');
  }
}

class MockDialog {
  open() {
    return jest.fn();
  }
}

describe('DfManageTableComponent', () => {
  let component: TestManageTableComponent<MockTableDataType>;
  let fixture: ComponentFixture<TestManageTableComponent<MockTableDataType>>;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule(
      createTestBedConfig(
        TestManageTableComponent,
        [...DfManageTableModules, { provide: MatDialog, useClass: MockDialog }],
        {}
      )
    );

    router = TestBed.inject(Router);

    fixture = TestBed.createComponent<
      TestManageTableComponent<MockTableDataType>
    >(TestManageTableComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    jest.clearAllMocks();
    fixture.detectChanges();
  });

  it('lists only the rows that a link asked for', () => {
    const params$ = new BehaviorSubject<Params>({ only: '2,3' });
    const route = TestBed.inject(ActivatedRoute);
    Object.assign(route, { queryParams: params$ });
    const fixture = TestBed.createComponent<
      TestManageTableComponent<MockTableDataType>
    >(TestManageTableComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();
    component.dataSource.data = [1, 2, 3].map(
      id => ({ id, name: `${id}` }) as MockTableDataType
    );
    const ids = () => component.dataSource.filteredData.map(({ id }) => id);
    expect(ids()).toEqual([2, 3]);
    params$.next({});
    expect(ids()).toEqual([1, 2, 3]);
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('is not the main button where the page has another', () => {
    const quiet = TestBed.createComponent<
      TestManageTableComponent<MockTableDataType>
    >(TestManageTableComponent);
    quiet.componentInstance['quietCreate'] = true;
    quiet.detectChanges();
    const main = (from: { nativeElement: HTMLElement }) =>
      from.nativeElement
        .querySelector('[data-testid="manage-table-create"]')
        ?.classList.contains('mat-mdc-unelevated-button');
    expect(main(fixture)).toBe(true);
    expect(main(quiet)).toBe(false);
  });

  it('should navigate to the create route relative to the current route when the create button is clicked', () => {
    const navigateSpy = jest.spyOn(router, 'navigate');

    component.createRow();

    expect(navigateSpy).toHaveBeenCalled();
  });

  it('should navigate to the view route relative to the current route when the table row is clicked', () => {
    const navigateSpy = jest.spyOn(router, 'navigate');

    component.viewRow({
      id: 1,
      name: 'test',
      description: 'test',
      isActive: true,
    });

    expect(navigateSpy).toHaveBeenCalled();
  });

  it('shows one that is switched on and does not answer with its own word', () => {
    const column = {
      columnDef: 'active',
      cell: (row: MockTableDataType) => row.isActive,
    };
    const word = (isActive: boolean, probe?: string) =>
      component.rowState(column, { isActive, probe } as never).word;
    expect(word(true)).toBe('active');
    expect(word(true, 'ok')).toBe('active');
    expect(word(true, 'failed')).toBe('doesNotAnswer');
    expect(word(false, 'failed')).toBe('inactive');
  });

  it('should open the delete confirmation dialog when the delete button is clicked', () => {
    const dialogRefMock = {
      afterClosed: () => {
        return {
          subscribe: (fn: (value: any) => void) => fn({}),
        };
      },
    };

    const openSpy = jest
      .spyOn(component.dialog, 'open')
      .mockReturnValue(dialogRefMock as any);

    component.confirmDelete({
      id: 1,
      name: 'test',
      description: 'test',
      isActive: true,
    });

    expect(openSpy).toHaveBeenCalled();
  });
});

describe('DfManageTableComponent focus', () => {
  type Row = { id: number; name: string };

  @Component({
    standalone: true,
    templateUrl: './df-manage-table.component.html',
    imports: [...DfManageTableModules],
  })
  class ListComponent extends DfManageTableComponent<Row> {
    override columns = [
      { columnDef: 'name', header: 'name', cell: (row: Row) => row.name },
      { columnDef: 'actions' },
    ];
    override mapDataToTable = (data: Row[]) => data.map(row => ({ ...row }));
    override refreshTable = () => this.load(['a', 'b', 'c']);
    override filterQuery = () => '';
    load(names: string[]) {
      this.read(() =>
        of({ resource: names.map((name, id) => ({ id, name })) })
      );
    }
  }

  let fixture: ComponentFixture<ListComponent>;
  const buttons = (): HTMLElement[] =>
    Array.from(
      fixture.nativeElement.querySelectorAll('.df-row-actions button')
    );

  /** The list is read again while the button of row `index` has the focus. */
  function reload(index: number, names: string[]) {
    buttons()[index].focus();
    fixture.componentInstance.load(names);
    fixture.detectChanges();
    tick();
  }

  beforeEach(() => {
    TestBed.configureTestingModule(
      createTestBedConfig(ListComponent, [...DfManageTableModules], {})
    );
    fixture = TestBed.createComponent(ListComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    fixture.componentInstance.refreshTable();
    fixture.detectChanges();
  });

  afterEach(() => fixture.nativeElement.remove());

  it('goes to the next row after a delete, or to the last one', fakeAsync(() => {
    reload(1, ['a', 'c']);
    expect(document.activeElement).toBe(buttons()[1]);
    reload(1, ['a']);
    expect(document.activeElement).toBe(buttons()[0]);
  }));

  it('goes to the create button when the last row is gone', fakeAsync(() => {
    reload(0, []);
    expect(document.activeElement?.getAttribute('data-testid')).toBe(
      'manage-table-create'
    );
  }));

  it('stays where it is outside the rows', fakeAsync(() => {
    const search = fixture.nativeElement.querySelector('input');
    search.focus();
    fixture.componentInstance.load(['a']);
    fixture.detectChanges();
    tick();
    expect(document.activeElement).toBe(search);
  }));
});

describe('DfManageTableComponent rows', () => {
  type Row = { id: number; name: string; active: boolean };

  @Component({
    standalone: true,
    templateUrl: './df-manage-table.component.html',
    imports: [...DfManageTableModules],
  })
  class StateListComponent extends DfManageTableComponent<Row> {
    override columns = [
      { columnDef: 'active', cell: (row: Row) => row.active },
      { columnDef: 'name', header: 'name', cell: (row: Row) => row.name },
      { columnDef: 'actions' },
    ];
    override mapDataToTable = (data: Row[]) => data;
    override refreshTable = () => undefined;
    override filterQuery = () => '';
    load(...active: boolean[]) {
      this.read(() =>
        of({
          resource: active.map((on, id) => ({
            id,
            name: `r${id}`,
            active: on,
          })),
        })
      );
    }
  }

  let fixture: ComponentFixture<StateListComponent>;
  let list: StateListComponent;

  beforeEach(() => {
    TestBed.configureTestingModule(
      createTestBedConfig(StateListComponent, [...DfManageTableModules], {})
    );
    fixture = TestBed.createComponent(StateListComponent);
    list = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('has a column for the state, behind the name, only when one is not on', () => {
    list.load(true, true);
    expect(list.displayedColumns).toEqual(['name', 'actions']);
    list.load(true, false);
    expect(list.displayedColumns).toEqual(['name', 'active', 'actions']);
  });

  it('shows one action as its word, with the name of the row', () => {
    list.load(true);
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector(
      'td.df-row-actions button'
    );
    expect(button.classList).toContain('act');
    expect(button.getAttribute('aria-label')).toMatch(/r0$/);
    expect(button.getAttribute('aria-haspopup')).toBeNull();
  });

  it('puts several into the menu, the one that deletes last', () => {
    const additional = [
      ...(list.actions.additional ?? []),
      { label: 'duplicate', function: jest.fn() },
    ];
    list.actions = { ...list.actions, additional };
    expect(list.menuActions.map(a => a.label)).toEqual(['duplicate', 'delete']);
    list.load(true);
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector(
      'td.df-row-actions button'
    );
    expect(button.getAttribute('aria-haspopup')).toBe('menu');
  });
});
