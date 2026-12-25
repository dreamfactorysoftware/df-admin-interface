import { TestBed } from '@angular/core/testing';
import { createTestBedConfig } from '../../shared/utilities/testbed-config';
import { DfFieldsTableComponent } from './df-fields-table.component';

describe('DfFieldsTableComponent', () => {
  it('keeps the type, not the alias, next to the name on a phone', () => {
    TestBed.configureTestingModule(
      createTestBedConfig(DfFieldsTableComponent, [], {}, [], {
        name: 'claims',
      })
    );
    const table = TestBed.createComponent(
      DfFieldsTableComponent
    ).componentInstance;
    expect(
      table.columns.map(c => c.columnDef).filter(c => !table.isWide(c))
    ).toEqual(['name', 'type', 'actions']);
  });
});
