import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DfEmailTemplateDetailsComponent } from './df-email-template-details.component';
import { createTestBedConfig } from '../../shared/utilities/testbed-config';
import { of } from 'rxjs';
import { DfBaseCrudService } from '../../shared/services/df-base-crud.service';

describe('DfEmailTemplateDetailsComponent - create email template flow', () => {
  let component: DfEmailTemplateDetailsComponent;
  let fixture: ComponentFixture<DfEmailTemplateDetailsComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule(
      createTestBedConfig(DfEmailTemplateDetailsComponent, [], {
        data: undefined,
        type: 'create',
      })
    );
    fixture = TestBed.createComponent(DfEmailTemplateDetailsComponent);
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

  it('An email template is created given the form has valid input and the save button is clicked', () => {
    const crudServiceSpy = jest.spyOn(DfBaseCrudService.prototype, 'create');

    component.emailTemplateForm.patchValue({
      name: 'test',
      description: 'test',
    });

    component.onSubmit();

    expect(crudServiceSpy).toHaveBeenCalled();
  });

  it('counts typed input as unsaved until it is saved', () => {
    jest
      .spyOn(DfBaseCrudService.prototype, 'create')
      .mockReturnValueOnce(of({}));
    jest.spyOn(component, 'goBack').mockReturnValue();
    expect(component.hasUnsavedChanges()).toBe(false);
    component.emailTemplateForm.patchValue({ name: 'test' });
    component.emailTemplateForm.markAsDirty();
    expect(component.hasUnsavedChanges()).toBe(true);
    component.onSubmit();
    expect(component.hasUnsavedChanges()).toBe(false);
  });

  it('An email template is not created given the form has invalid input and the save button is clicked', () => {
    const crudServiceSpy = jest.spyOn(DfBaseCrudService.prototype, 'create');

    component.onSubmit();

    expect(crudServiceSpy).not.toHaveBeenCalled();
  });
});

describe('DfEmailTemplateDetailsComponent - edit email template flow', () => {
  let component: DfEmailTemplateDetailsComponent;
  let fixture: ComponentFixture<DfEmailTemplateDetailsComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule(
      createTestBedConfig(DfEmailTemplateDetailsComponent, [], {
        data: {
          id: 1,
          name: 'test',
          description: 'test',
        },
        type: 'edit',
      })
    );
    fixture = TestBed.createComponent(DfEmailTemplateDetailsComponent);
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

  it('An email template is updated given the form has valid input and the save button is clicked', () => {
    const crudServiceSpy = jest.spyOn(DfBaseCrudService.prototype, 'update');

    component.emailTemplateForm.patchValue({
      name: 'test',
      description: 'test',
    });

    component.onSubmit();

    expect(crudServiceSpy).toHaveBeenCalled();
  });

  it('An email template is not updated given the form has invalid input and the save button is clicked', () => {
    component.emailTemplateForm.reset();

    const crudServiceSpy = jest.spyOn(DfBaseCrudService.prototype, 'update');

    component.onSubmit();

    expect(crudServiceSpy).not.toHaveBeenCalled();
  });
});
