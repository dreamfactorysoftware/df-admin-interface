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
import { Router } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { of } from 'rxjs';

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

  it('should create', () => {
    expect(component).toBeTruthy();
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
