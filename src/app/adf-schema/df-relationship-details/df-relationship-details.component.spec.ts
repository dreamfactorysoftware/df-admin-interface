import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DfRelationshipDetailsComponent } from './df-relationship-details.component';
import { TranslocoService, provideTransloco } from '@ngneat/transloco';
import { TranslocoHttpLoader } from '../../../transloco-loader';
import { ActivatedRoute } from '@angular/router';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { DfBaseCrudService } from '../../shared/services/df-base-crud.service';
import { of } from 'rxjs';
import { Router } from '@angular/router';

const ROUTE_DATA = {
  alias: 'many alias',
  label: 'many label',
  description: 'many description',
  type: 'many_many',
  field: 'testfield',
  refServiceId: 5,
  refTable: 'testtable',
  refField: 'id',
  junctionServiceId: 5,
  junctionTable: 'testtable2',
  junctionField: 'name',
  junctionRefField: 'id',
  alwaysFetch: true,
};

const ROUTE_FIELDS = {
  resource: [
    {
      name: 'id',
      label: 'id',
    },
  ],
};

const ROUTE_SERVICES = {
  resource: [
    {
      id: 5,
      name: 'db',
      label: 'Local SQL Database',
    },
  ],
};

let routerMock: any;
let activatedRouteMock: any;

describe('DfRelationshipDetailsComponent - Create View', () => {
  let component: DfRelationshipDetailsComponent;
  let fixture: ComponentFixture<DfRelationshipDetailsComponent>;

  beforeEach(() => {
    routerMock = {
      navigate: jest.fn(),
    };
    activatedRouteMock = {
      data: of({
        fields: ROUTE_FIELDS,
        services: ROUTE_SERVICES,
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
        DfRelationshipDetailsComponent,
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
    fixture = TestBed.createComponent(DfRelationshipDetailsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should be invalid if form is missing required fields', () => {
    const crudServiceSpy = jest.spyOn(DfBaseCrudService.prototype, 'create');
    component.save();
    expect(component.relationshipForm.valid).toBeFalsy();
    expect(crudServiceSpy).not.toHaveBeenCalled();
  });

  it('should be valid if form has all required fields', () => {
    const crudServiceSpy = jest.spyOn(DfBaseCrudService.prototype, 'create');
    component.relationshipForm.patchValue({
      name: 'Test Name',
      type: 'belongs_to',
      field: 'testField',
      refServiceId: 1,
      refTable: 'testTable',
      refField: 'testField',
    });

    component.save();
    expect(component.relationshipForm.valid).toBeTruthy();
    expect(crudServiceSpy).toHaveBeenCalled();
  });

  it('finds a table among many by typing', () => {
    component.referenceTableOptions = ['orders', 'visits', 'visit_notes'].map(
      name => ({ label: name, value: name })
    );
    fixture.detectChanges();
    fixture.nativeElement
      .querySelector('[formcontrolname=refTable] .mat-mdc-select-trigger')
      .click();
    fixture.detectChanges();
    const box = document.querySelector<HTMLInputElement>(
      'df-select-search input'
    );
    if (!box) throw new Error('no search field');
    box.value = 'VISIT';
    box.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const found = Array.from(document.querySelectorAll('mat-option'));
    expect(found.map(one => one.textContent?.trim())).toEqual([
      'visits',
      'visit_notes',
    ]);
    (found[1] as HTMLElement).click();
    expect(component.relationshipForm.value.refTable).toBe('visit_notes');
  });

  it('counts typed input as unsaved until it is saved', () => {
    jest
      .spyOn(DfBaseCrudService.prototype, 'create')
      .mockReturnValueOnce(of({}));
    expect(component.hasUnsavedChanges()).toBe(false);
    component.relationshipForm.patchValue({
      type: 'belongs_to',
      field: 'testField',
      refServiceId: 1,
      refTable: 'testTable',
      refField: 'testField',
    });
    component.relationshipForm.markAsDirty();
    expect(component.hasUnsavedChanges()).toBe(true);
    component.save();
    expect(component.hasUnsavedChanges()).toBe(false);
  });

  it('should disable controls when type is set to "belongs_to"', () => {
    component.relationshipForm.controls['type'].setValue('belongs_to');
    expect(
      component.relationshipForm.controls['junctionServiceId'].enabled
    ).toBeFalsy();
    expect(
      component.relationshipForm.controls['junctionTable'].enabled
    ).toBeFalsy();
    expect(
      component.relationshipForm.controls['junctionField'].enabled
    ).toBeFalsy();
    expect(
      component.relationshipForm.controls['junctionRefField'].enabled
    ).toBeFalsy();
  });

  it('should enable controls when type is set to "many_many"', () => {
    component.relationshipForm.controls['type'].setValue('many_many');
    expect(
      component.relationshipForm.controls['junctionServiceId'].enabled
    ).toBeTruthy();

    component.relationshipForm.controls['junctionServiceId'].setValue(1);
    expect(
      component.relationshipForm.controls['junctionTable'].enabled
    ).toBeTruthy();

    component.relationshipForm.controls['junctionTable'].setValue('testTable');
    expect(
      component.relationshipForm.controls['junctionField'].enabled
    ).toBeTruthy();
    expect(
      component.relationshipForm.controls['junctionRefField'].enabled
    ).toBeTruthy();
  });

  it('should route to parent when goBack() is called', () => {
    component.goBack();
    expect(routerMock.navigate).toHaveBeenCalledWith(
      ['../../'],
      expect.objectContaining({ relativeTo: activatedRouteMock })
    );
  });
});

describe('DfRelationshipDetailsComponent - Edit View', () => {
  let component: DfRelationshipDetailsComponent;
  let fixture: ComponentFixture<DfRelationshipDetailsComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        DfRelationshipDetailsComponent,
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
            data: of({
              data: ROUTE_DATA,
              fields: ROUTE_FIELDS,
              services: ROUTE_SERVICES,
              type: 'edit',
            }),
            snapshot: {
              params: {
                id: 'testDb',
                name: 'testTable',
              },
            },
          },
        },
      ],
    });
    fixture = TestBed.createComponent(DfRelationshipDetailsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should populate form with edit data', () => {
    expect(component.relationshipForm.value).toEqual(ROUTE_DATA);
  });
});
