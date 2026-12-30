import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DfFieldDetailsComponent } from './df-field-details.component';
import { TranslocoService, provideTransloco } from '@ngneat/transloco';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { of } from 'rxjs';
import { TranslocoHttpLoader } from 'src/transloco-loader';
import { ActivatedRoute, Router } from '@angular/router';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';

const MOCK_FORM_DATA = {
  alias: null,
  name: 'test field',
  label: 'Test Field',
  description: null,
  native: [],
  type: 'id',
  db_type: 'integer',
  length: '12',
  precision: null,
  scale: null,
  default: 1,
  required: false,
  allow_null: false,
  fixed_length: false,
  supports_multibyte: false,
  auto_increment: true,
  is_primary_key: true,
  is_unique: false,
  is_index: false,
  is_foreign_key: false,
  ref_table: null,
  ref_field: null,
  ref_on_update: null,
  ref_on_delete: null,
  picklist: null,
  validation: null,
  db_function: null,
  is_virtual: false,
  is_aggregate: false,
};

let routerMock: any;
let activatedRouteMock: any;

describe('DfFieldDetailsComponent - create field details', () => {
  let component: DfFieldDetailsComponent;
  let fixture: ComponentFixture<DfFieldDetailsComponent>;
  let router: Router;

  beforeEach(() => {
    routerMock = {
      navigate: jest.fn(),
    };
    activatedRouteMock = {
      data: of({
        type: 'create',
      }),
      snapshot: {
        params: {
          id: 'testDb',
          name: 'testTable',
        },
      },
    };

    TestBed.configureTestingModule({
      imports: [
        DfFieldDetailsComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
      ],
      providers: [
        provideTransloco({
          config: {
            defaultLang: 'en',
            availableLangs: ['en'],
          },
          loader: TranslocoHttpLoader,
        }),
        TranslocoService,
        {
          provide: ActivatedRoute,
          useValue: activatedRouteMock,
        },
        { provide: Router, useValue: routerMock },
      ],
    });

    fixture = TestBed.createComponent(DfFieldDetailsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should create field given form input is valid and create field button is clicked', () => {
    const crudServiceSpy = jest.spyOn(DfBaseCrudService.prototype, 'create');

    component.fieldDetailsForm.patchValue({
      name: 'test-field',
      type: 'string',
      length: 255,
    });

    component.onSubmit();

    expect(crudServiceSpy).toHaveBeenCalled();
  });

  it('counts typed input as unsaved until it is saved', () => {
    jest
      .spyOn(DfBaseCrudService.prototype, 'create')
      .mockReturnValueOnce(of({}));
    expect(component.hasUnsavedChanges()).toBe(false);
    component.fieldDetailsForm.patchValue({ name: 'a', type: 'text' });
    component.fieldDetailsForm.markAsDirty();
    expect(component.hasUnsavedChanges()).toBe(true);
    component.onSubmit();
    expect(component.hasUnsavedChanges()).toBe(false);
  });

  it('should send validation rules as an object when creating a field', () => {
    const crudServiceSpy = jest.spyOn(DfBaseCrudService.prototype, 'create');

    component.fieldDetailsForm.patchValue({
      name: 'test-field',
      type: 'string',
      length: 255,
      validation: '{"not_null": true}',
    });

    component.onSubmit();

    const [payload] =
      crudServiceSpy.mock.calls[crudServiceSpy.mock.calls.length - 1];
    expect(
      (payload as { resource: Record<string, unknown>[] }).resource[0][
        'validation'
      ]
    ).toEqual({ not_null: true });
  });

  it('should set isAggregate validation if isVirtual is true', () => {
    expect(component.fieldDetailsForm.controls['isAggregate'].enabled).toBe(
      false
    );

    component.fieldDetailsForm.controls['isVirtual'].setValue(true);

    expect(component.fieldDetailsForm.controls['isAggregate'].enabled).toBe(
      true
    );
    expect(component.fieldDetailsForm.controls['dbType'].enabled).toBe(false);
  });

  it('should enable form controls if type is "I will manually enter a type"', () => {
    component.fieldDetailsForm.controls['type'].setValue(
      'I will manually enter a type'
    );
    expect(component.fieldDetailsForm.controls['dbType'].enabled).toBe(true);
    expect(component.fieldDetailsForm.controls['length'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['precision'].enabled).toBe(
      false
    );
    expect(component.fieldDetailsForm.controls['scale'].enabled).toBe(false);
  });

  it('should disable form controls if type is "id"', () => {
    component.fieldDetailsForm.controls['type'].setValue('id');
    expect(component.fieldDetailsForm.controls['dbType'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['length'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['precision'].enabled).toBe(
      false
    );
    expect(component.fieldDetailsForm.controls['scale'].enabled).toBe(false);
  });

  it('should disable form controls if type is "string"', () => {
    component.fieldDetailsForm.controls['type'].setValue('string');
    expect(component.fieldDetailsForm.controls['dbType'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['length'].enabled).toBe(true);
    expect(component.fieldDetailsForm.controls['precision'].enabled).toBe(
      false
    );
    expect(component.fieldDetailsForm.controls['scale'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['fixedLength'].enabled).toBe(
      true
    );
    expect(
      component.fieldDetailsForm.controls['supportsMultibyte'].enabled
    ).toBe(true);
  });

  it('should disable form controls if type is "integer"', () => {
    component.fieldDetailsForm.controls['type'].setValue('integer');
    expect(component.fieldDetailsForm.controls['dbType'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['length'].enabled).toBe(true);
    expect(component.fieldDetailsForm.controls['precision'].enabled).toBe(
      false
    );
    expect(component.fieldDetailsForm.controls['scale'].enabled).toBe(false);
  });

  it('should disable form controls if type is "text"', () => {
    component.fieldDetailsForm.controls['type'].setValue('text');
    expect(component.fieldDetailsForm.controls['dbType'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['length'].enabled).toBe(true);
    expect(component.fieldDetailsForm.controls['precision'].enabled).toBe(
      false
    );
    expect(component.fieldDetailsForm.controls['scale'].enabled).toBe(false);
  });

  it('should disable form controls if type is "boolean"', () => {
    component.fieldDetailsForm.controls['type'].setValue('boolean');
    expect(component.fieldDetailsForm.controls['dbType'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['length'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['precision'].enabled).toBe(
      false
    );
    expect(component.fieldDetailsForm.controls['scale'].enabled).toBe(false);
  });

  it('should disable form controls if type is "binary"', () => {
    component.fieldDetailsForm.controls['type'].setValue('binary');
    expect(component.fieldDetailsForm.controls['dbType'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['length'].enabled).toBe(true);
    expect(component.fieldDetailsForm.controls['precision'].enabled).toBe(
      false
    );
    expect(component.fieldDetailsForm.controls['scale'].enabled).toBe(false);
  });

  it('should disable form controls if type is "float"', () => {
    component.fieldDetailsForm.controls['type'].setValue('float');
    expect(component.fieldDetailsForm.controls['dbType'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['length'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['precision'].enabled).toBe(true);
    expect(component.fieldDetailsForm.controls['scale'].enabled).toBe(true);
  });

  it('should disable form controls if type is "double"', () => {
    component.fieldDetailsForm.controls['type'].setValue('double');
    expect(component.fieldDetailsForm.controls['dbType'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['length'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['precision'].enabled).toBe(true);
    expect(component.fieldDetailsForm.controls['scale'].enabled).toBe(true);
  });

  it('should disable form controls if type is "decimal"', () => {
    component.fieldDetailsForm.controls['type'].setValue('decimal');
    expect(component.fieldDetailsForm.controls['dbType'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['length'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['precision'].enabled).toBe(true);
    expect(component.fieldDetailsForm.controls['scale'].enabled).toBe(true);
  });

  it('should disable form controls if type is "datetime"', () => {
    component.fieldDetailsForm.controls['type'].setValue('datetime');
    expect(component.fieldDetailsForm.controls['dbType'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['length'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['precision'].enabled).toBe(
      false
    );
    expect(component.fieldDetailsForm.controls['scale'].enabled).toBe(false);
  });

  it('should disable form controls if type is "date"', () => {
    component.fieldDetailsForm.controls['type'].setValue('date');
    expect(component.fieldDetailsForm.controls['dbType'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['length'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['precision'].enabled).toBe(
      false
    );
    expect(component.fieldDetailsForm.controls['scale'].enabled).toBe(false);
  });

  it('should disable form controls if type is "time"', () => {
    component.fieldDetailsForm.controls['type'].setValue('time');
    expect(component.fieldDetailsForm.controls['dbType'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['length'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['precision'].enabled).toBe(
      false
    );
    expect(component.fieldDetailsForm.controls['scale'].enabled).toBe(false);
  });

  it('should disable form controls if type is "reference"', () => {
    component.fieldDetailsForm.controls['type'].setValue('reference');
    expect(component.fieldDetailsForm.controls['dbType'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['length'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['precision'].enabled).toBe(
      false
    );
    expect(component.fieldDetailsForm.controls['scale'].enabled).toBe(false);
  });

  it('should disable form controls if type is "user_id"', () => {
    component.fieldDetailsForm.controls['type'].setValue('user_id');
    expect(component.fieldDetailsForm.controls['dbType'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['length'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['precision'].enabled).toBe(
      false
    );
    expect(component.fieldDetailsForm.controls['scale'].enabled).toBe(false);
  });

  it('should disable form controls if type is "user_id"', () => {
    component.fieldDetailsForm.controls['type'].setValue('user_id');
    expect(component.fieldDetailsForm.controls['dbType'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['length'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['precision'].enabled).toBe(
      false
    );
    expect(component.fieldDetailsForm.controls['scale'].enabled).toBe(false);
  });

  it('should disable form controls if type is "user_id_on_create"', () => {
    component.fieldDetailsForm.controls['type'].setValue('user_id_on_create');
    expect(component.fieldDetailsForm.controls['dbType'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['length'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['precision'].enabled).toBe(
      false
    );
    expect(component.fieldDetailsForm.controls['scale'].enabled).toBe(false);
  });

  it('should disable form controls if type is "user_id_on_update"', () => {
    component.fieldDetailsForm.controls['type'].setValue('user_id_on_update');
    expect(component.fieldDetailsForm.controls['dbType'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['length'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['precision'].enabled).toBe(
      false
    );
    expect(component.fieldDetailsForm.controls['scale'].enabled).toBe(false);
  });

  it('should disable form controls if type is "timestamp"', () => {
    component.fieldDetailsForm.controls['type'].setValue('timestamp');
    expect(component.fieldDetailsForm.controls['dbType'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['length'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['precision'].enabled).toBe(
      false
    );
    expect(component.fieldDetailsForm.controls['scale'].enabled).toBe(false);
  });

  it('should disable form controls if type is "timestamp_on_create"', () => {
    component.fieldDetailsForm.controls['type'].setValue('timestamp_on_create');
    expect(component.fieldDetailsForm.controls['dbType'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['length'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['precision'].enabled).toBe(
      false
    );
    expect(component.fieldDetailsForm.controls['scale'].enabled).toBe(false);
  });

  it('should disable form controls if type is "timestamp_on_update"', () => {
    component.fieldDetailsForm.controls['type'].setValue('timestamp_on_update');
    expect(component.fieldDetailsForm.controls['dbType'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['length'].enabled).toBe(false);
    expect(component.fieldDetailsForm.controls['precision'].enabled).toBe(
      false
    );
    expect(component.fieldDetailsForm.controls['scale'].enabled).toBe(false);
  });

  it('should call router.navigate with correct arguments on onCancel', () => {
    component.onCancel();
    expect(routerMock.navigate).toHaveBeenCalledWith(
      ['../../'],
      expect.objectContaining({ relativeTo: activatedRouteMock })
    );
  });
});

describe('DfFieldDetailsComponent - edit field details', () => {
  let component: DfFieldDetailsComponent;
  let fixture: ComponentFixture<DfFieldDetailsComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        DfFieldDetailsComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
      ],
      providers: [
        provideTransloco({
          config: {
            defaultLang: 'en',
            availableLangs: ['en'],
          },
          loader: TranslocoHttpLoader,
        }),
        TranslocoService,
        {
          provide: ActivatedRoute,
          useValue: {
            data: of({ type: 'edit', data: { ...MOCK_FORM_DATA } }),
            snapshot: {
              params: {
                name: 'dbName',
                fieldName: 'field-name',
                tableName: 'table-name',
              },
            },
          },
        },
      ],
    });

    jest
      .spyOn(DfBaseCrudService.prototype, 'get')
      .mockReturnValue(of({ ...MOCK_FORM_DATA }));

    fixture = TestBed.createComponent(DfFieldDetailsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should edit existing field given form input is valid and update field button is clicked', () => {
    const crudServiceSpy = jest.spyOn(DfBaseCrudService.prototype, 'update');

    component.fieldDetailsForm.patchValue({
      name: 'new-field-name',
    });

    component.onSubmit();

    expect(crudServiceSpy).toHaveBeenCalled();
  });

  describe('validation rules', () => {
    const loadField = (validation: unknown) => {
      jest
        .spyOn(DfBaseCrudService.prototype, 'get')
        .mockReturnValue(of({ ...MOCK_FORM_DATA, dbFunction: [], validation }));
      component.ngOnInit();
    };

    const submittedField = () => {
      const updateSpy = jest.spyOn(DfBaseCrudService.prototype, 'update');
      component.onSubmit();
      const [, payload] = updateSpy.mock.calls[updateSpy.mock.calls.length - 1];
      return (payload as { resource: Record<string, unknown>[] }).resource[0];
    };

    it('shows stored rules as formatted JSON', () => {
      loadField({ api_read_only: true });

      expect(component.fieldDetailsForm.controls['validation'].value).toBe(
        JSON.stringify({ api_read_only: true }, null, 2)
      );
    });

    it('recovers rules that older builds saved as wrapped text', () => {
      loadField(['{"api_read_only": true}']);
      expect(component.fieldDetailsForm.controls['validation'].value).toBe(
        JSON.stringify({ api_read_only: true }, null, 2)
      );

      loadField(['']);
      expect(component.fieldDetailsForm.controls['validation'].value).toBe('');
    });

    it('sends rules as an object, not as text', () => {
      loadField(null);
      component.fieldDetailsForm.patchValue({
        validation: '{"api_read_only": true}',
      });

      expect(submittedField()['validation']).toEqual({ api_read_only: true });
    });

    it('sends null to clear rules when the box is empty', () => {
      loadField({ api_read_only: true });
      component.fieldDetailsForm.patchValue({ validation: '  ' });

      expect(submittedField()['validation']).toBeNull();
    });

    it('rejects JSON that is not an object', () => {
      const control = component.fieldDetailsForm.controls['validation'];

      control.setValue('"api_read_only"');
      expect(control.hasError('jsonInvalid')).toBe(true);

      control.setValue('{"api_read_only": true}');
      expect(control.hasError('jsonInvalid')).toBe(false);
    });
  });
});
