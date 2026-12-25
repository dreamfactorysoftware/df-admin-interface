import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DfSchedulerDetailsComponent } from './df-scheduler-details.component';
import { TranslocoService } from '@ngneat/transloco';
import { DfBreakpointService } from '../../shared/services/df-breakpoint.service';
import { DfSystemConfigDataService } from '../../shared/services/df-system-config-data.service';
import { DfBaseCrudService } from '../../shared/services/df-base-crud.service';
import { createTestBedConfig } from 'src/app/shared/utilities/testbed-config';
import { of } from 'rxjs';
import { mockSchedulerTaskData, mockServices } from './test-mocks/mocks';

const editModeActivatedRoute = {
  data: { resource: mockServices },
  schedulerObject: mockSchedulerTaskData,
  type: 'edit',
};

const createModeActivatedRoute = {
  data: { resource: mockServices },
  schedulerObject: undefined,
  type: 'create',
};

describe('DfSchedulerDetailsComponent - create scheduler task flow', () => {
  let component: DfSchedulerDetailsComponent;
  let fixture: ComponentFixture<DfSchedulerDetailsComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule(
      createTestBedConfig(
        DfSchedulerDetailsComponent,
        [DfBreakpointService, TranslocoService, DfSystemConfigDataService],
        { ...createModeActivatedRoute }
      )
    );

    fixture = TestBed.createComponent(DfSchedulerDetailsComponent);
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

  it('scheduler task is successfully created given that form has valid input and save button is clicked', () => {
    const spy = jest.spyOn(DfBaseCrudService.prototype, 'create');
    component.formGroup.patchValue({
      name: 'test',
      description: 'test',
      active: false,
      serviceId: 1,
      component: 'test',
      method: 'GET',
      frequency: 600,
    });
    component.formGroup.markAsDirty();

    component.onSubmit();
    expect(spy).toHaveBeenCalled();
  });

  it('scheduler task is not created given that form has invalid input and save button is clicked ', () => {
    const spy = jest.spyOn(DfBaseCrudService.prototype, 'create');
    component.formGroup.patchValue({
      name: '',
      description: 'test',
      active: false,
      serviceId: 1,
      component: 'test',
      method: 'GET',
      frequency: 600,
    });

    component.formGroup.markAsDirty();

    component.onSubmit();
    expect(spy).not.toHaveBeenCalled();
  });

  it('the payload input is not visible by default', () => {
    expect(component.formGroup.get('payload')).toBeFalsy();
  });

  it('the payload input is not visible when the method input is GET', () => {
    component.formGroup.patchValue({
      method: 'GET',
    });

    expect(component.formGroup.get('payload')).toBeFalsy();
  });

  it('the payload input is visible when the method input is not GET', () => {
    component.formGroup.patchValue({
      method: 'POST',
    });

    expect(component.formGroup.get('payload')).toBeTruthy();
  });
});

describe('DfSchedulerDetailsComponent - edit scheduler task flow', () => {
  let component: DfSchedulerDetailsComponent;
  let fixture: ComponentFixture<DfSchedulerDetailsComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule(
      createTestBedConfig(
        DfSchedulerDetailsComponent,
        [DfBreakpointService, TranslocoService, DfSystemConfigDataService],
        { ...editModeActivatedRoute }
      )
    );

    fixture = TestBed.createComponent(DfSchedulerDetailsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    jest.clearAllMocks();
    fixture.detectChanges();
  });

  it('scheduler task is successfully updated given that form has valid input and save button is clicked', () => {
    const spy = jest.spyOn(DfBaseCrudService.prototype, 'update');

    component.formGroup.patchValue({
      name: 'new-name',
    });

    component.formGroup.markAsDirty();

    component.onSubmit();

    expect(spy).toHaveBeenCalled();
  });

  it('scheduler task is not updated given that form has invalid input and save button is clicked', () => {
    const spy = jest.spyOn(DfBaseCrudService.prototype, 'update');

    component.formGroup.patchValue({
      name: '',
    });

    component.formGroup.markAsDirty();

    component.onSubmit();

    expect(spy).not.toHaveBeenCalled();
  });
});

describe('DfSchedulerDetailsComponent - a path missing from the list', () => {
  it('still offers the path that is saved', () => {
    jest
      .spyOn(DfBaseCrudService.prototype, 'get')
      .mockReturnValue(of({ resource: ['', '*'] }));
    TestBed.configureTestingModule(
      createTestBedConfig(
        DfSchedulerDetailsComponent,
        [DfBreakpointService, TranslocoService, DfSystemConfigDataService],
        {
          ...editModeActivatedRoute,
          schedulerObject: {
            ...mockSchedulerTaskData,
            component: '_table/orders',
          },
        }
      )
    );
    const fixture = TestBed.createComponent(DfSchedulerDetailsComponent);
    fixture.detectChanges();
    expect(fixture.componentInstance.componentDropdownOptions).toEqual([
      '_table/orders',
      '',
      '*',
    ]);
  });
});
