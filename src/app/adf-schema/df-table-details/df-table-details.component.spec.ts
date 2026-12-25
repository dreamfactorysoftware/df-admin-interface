import { Router } from '@angular/router';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { DfTableDetailsComponent } from './df-table-details.component';
import {
  createTestBedConfig,
  mockTableDetailsData,
} from 'src/app/shared/utilities/testbed-config';
import { of } from 'rxjs';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';

describe('DfTableDetailsComponent - edit table details', () => {
  let component: DfTableDetailsComponent;
  let fixture: ComponentFixture<DfTableDetailsComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule(
      createTestBedConfig(
        DfTableDetailsComponent,
        [],
        {
          data: { ...mockTableDetailsData },
          type: 'edit',
          system: false,
        },
        [],
        {
          name: 'test-table',
        }
      )
    );
    fixture = TestBed.createComponent(DfTableDetailsComponent);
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

  it('the name field should be disabled when editing table details', () => {
    expect(component.tableDetailsForm.get('name')?.disabled).toBeTruthy();
  });

  it('table fields should be populated with fetched table data', () => {
    expect(component.tableDetailsForm.get('label')?.value).toEqual(
      mockTableDetailsData.label
    );
    expect(component.tableDetailsForm.get('description')?.value).toEqual(
      mockTableDetailsData.description
    );
    expect(component.tableDetailsForm.get('alias')?.value).toEqual(
      mockTableDetailsData.alias
    );
    expect(component.tableDetailsForm.get('name')?.value).toEqual(
      mockTableDetailsData.name
    );
    expect(component.tableDetailsForm.get('plural')?.value).toEqual(
      mockTableDetailsData.plural
    );
  });

  it('table is updated given form has valid input and the update button is clicked', () => {
    const crudServiceSpy = jest.spyOn(DfBaseCrudService.prototype, 'patch');

    component.tableDetailsForm.get('label')?.setValue('new-label');

    component.save();

    expect(crudServiceSpy).toHaveBeenCalled();
  });
});

describe('DfTableDetailsComponent - JSON tab', () => {
  let component: DfTableDetailsComponent;

  beforeEach(() => {
    TestBed.configureTestingModule(
      createTestBedConfig(
        DfTableDetailsComponent,
        [],
        { data: { ...mockTableDetailsData }, type: 'edit', system: false },
        [],
        { name: 'test-table' }
      )
    );
    const fixture = TestBed.createComponent(DfTableDetailsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => jest.clearAllMocks());

  it('sends the edited JSON', () => {
    const patch = jest.spyOn(DfBaseCrudService.prototype, 'patch');
    component.jsonData.setValue('{"label": "From JSON"}');
    component.saveJson();
    expect(patch.mock.calls[0][1]).toEqual({ label: 'From JSON' });
  });

  it('counts input on either tab as unsaved until it is saved', () => {
    jest
      .spyOn(DfBaseCrudService.prototype, 'patch')
      .mockReturnValueOnce(of({}));
    jest.spyOn(component, 'goBack').mockReturnValue();
    expect(component.hasUnsavedChanges()).toBe(false);
    component.tableDetailsForm.markAsDirty();
    expect(component.hasUnsavedChanges()).toBe(true);
    component.tableDetailsForm.markAsPristine();
    component.jsonData.setValue('{}');
    component.jsonData.markAsDirty();
    expect(component.hasUnsavedChanges()).toBe(true);
    component.saveJson();
    expect(component.hasUnsavedChanges()).toBe(false);
  });

  it('says so when the text is not JSON', () => {
    const patch = jest.spyOn(DfBaseCrudService.prototype, 'patch');
    component.jsonData.setValue('{nope');
    component.saveJson();
    expect(patch).not.toHaveBeenCalled();
    expect(component.alertMsg).toBe('schema.notJson');
  });
});

describe('DfTableDetailsComponent - create table details', () => {
  let component: DfTableDetailsComponent;
  let fixture: ComponentFixture<DfTableDetailsComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule(
      createTestBedConfig(
        DfTableDetailsComponent,
        [],
        {
          data: undefined,
          type: 'create',
          system: false,
        },
        [],
        {
          name: 'test-table',
        }
      )
    );
    fixture = TestBed.createComponent(DfTableDetailsComponent);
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

  it('the name field should be enabled when creating table details', () => {
    expect(component.tableDetailsForm.get('name')?.enabled).toBeTruthy();
  });

  it('table is created given form has valid input and the update button is clicked', () => {
    const crudServiceSpy = jest.spyOn(DfBaseCrudService.prototype, 'create');

    component.tableDetailsForm.get('name')?.setValue('new-table-name');

    component.save();

    expect(crudServiceSpy).toHaveBeenCalled();
  });

  it('goes on to the rows of the new table', () => {
    const navigate = jest
      .spyOn(TestBed.inject(Router), 'navigate')
      .mockResolvedValue(true);
    jest
      .spyOn(DfBaseCrudService.prototype, 'create')
      .mockReturnValue(of({ resource: [{ name: 'loans' }] }) as never);
    component.dbName = 'db';
    component.tableDetailsForm.patchValue({ name: 'loans' });
    component.save();
    expect(navigate).toHaveBeenCalledWith(['/api-connections/data-explorer'], {
      queryParams: { service: 'db', table: 'loans' },
    });
  });

  it('table is not created given form has invalid input and the update button is clicked', () => {
    const crudServiceSpy = jest.spyOn(DfBaseCrudService.prototype, 'create');

    component.tableDetailsForm.get('name')?.setValue('');

    component.save();

    expect(crudServiceSpy).not.toHaveBeenCalled();
  });
});
