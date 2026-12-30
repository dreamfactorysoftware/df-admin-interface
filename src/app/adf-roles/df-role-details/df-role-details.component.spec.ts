import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DfRoleDetailsComponent } from './df-role-details.component';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import {
  provideTransloco,
  TranslocoService,
  TranslocoTestingModule,
} from '@ngneat/transloco';
import { DfBreakpointService } from '../../shared/services/df-breakpoint.service';
import { DfSystemConfigDataService } from '../../shared/services/df-system-config-data.service';
import { TranslocoHttpLoader } from '../../../transloco-loader';
import { HttpErrorResponse } from '@angular/common/http';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { DfBaseCrudService } from '../../shared/services/df-base-crud.service';
import { of, throwError } from 'rxjs';
import { accessGroup } from '../df-roles-access/access-row';

const mockRole = {
  id: 3,
  name: 'name',
  description: 'description',
  isActive: true,
  roleServiceAccessByRoleId: [
    {
      id: 6,
      roleId: 3,
      serviceId: 7,
      component: 'profile/',
      verbMask: 16,
      requestorMask: 3,
      filters: [],
      filterOp: 'AND',
      createdDate: '2023-09-21T17:51:20.000000Z',
      lastModifiedDate: '2023-09-21T17:51:20.000000Z',
      createdById: null,
      lastModifiedById: null,
    },
  ],
  lookupByRoleId: [],
};

describe('DfRoleDetailsComponent - create', () => {
  let component: DfRoleDetailsComponent;
  let fixture: ComponentFixture<DfRoleDetailsComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        DfRoleDetailsComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
        MatSnackBarModule,
      ],
      declarations: [],
      providers: [
        provideTransloco({
          config: {
            availableLangs: ['en'],
            defaultLang: 'en',
          },
          loader: TranslocoHttpLoader,
        }),
        DfSystemConfigDataService,
        DfBreakpointService,
        TranslocoService,
        {
          provide: ActivatedRoute,
          useValue: {
            data: of({
              type: 'create',
            }),
          },
        },
      ],
    });
    fixture = TestBed.createComponent(DfRoleDetailsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    jest.clearAllMocks();
    component.roleForm.reset();
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('Role is successfully created when the create button is clicked given the role based access form has valid input', () => {
    const crudServiceSpy = jest.spyOn(DfBaseCrudService.prototype, 'create');

    component.roleForm.patchValue({
      id: null,
      name: 'test',
      description: 'description',
    });

    component.onSubmit();

    expect(crudServiceSpy).toHaveBeenCalled();
    expect(crudServiceSpy.mock.calls[0][0]).toMatchObject({
      resource: [{ name: 'test', isActive: true }],
    });
  });

  it('does not ask whether a new role is active', () => {
    expect(
      fixture.nativeElement.querySelector('[formcontrolname=active]')
    ).toBeNull();
  });

  it('Role is not created when the create button is clicked given the role based access form has invalid input', () => {
    const crudServiceSpy = jest.spyOn(DfBaseCrudService.prototype, 'create');

    component.roleForm.patchValue({
      id: null,
      name: null,
      description: 'description',
      active: true,
    });

    component.onSubmit();

    expect(crudServiceSpy).not.toHaveBeenCalled();
  });
});

describe('DfRoleDetailsComponent - edit', () => {
  let component: DfRoleDetailsComponent;
  let fixture: ComponentFixture<DfRoleDetailsComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        DfRoleDetailsComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
        MatSnackBarModule,
      ],
      declarations: [],
      providers: [
        provideTransloco({
          config: {
            availableLangs: ['en'],
            defaultLang: 'en',
          },
          loader: TranslocoHttpLoader,
        }),
        DfSystemConfigDataService,
        DfBreakpointService,
        TranslocoService,
        {
          provide: ActivatedRoute,
          useValue: {
            data: of({
              data: mockRole,
              type: 'edit',
            }),
          },
        },
      ],
    });
    fixture = TestBed.createComponent(DfRoleDetailsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    jest.clearAllMocks();
    fixture.detectChanges();
  });

  it('Role is successfully updated when the update button is clicked given the role based access form has valid input', () => {
    const crudServiceSpy = jest.spyOn(DfBaseCrudService.prototype, 'update');
    jest
      .spyOn(DfBaseCrudService.prototype, 'get')
      .mockReturnValue(of(mockRole));

    component.roleForm.patchValue({
      active: false,
    });

    component.onSubmit();

    expect(crudServiceSpy).toHaveBeenCalled();
    expect(component.outdated).toBe(false);
  });

  it('asks first when someone else saved the role in the meantime', () => {
    const update = jest
      .spyOn(DfBaseCrudService.prototype, 'update')
      .mockReturnValue(of({}));
    jest
      .spyOn(DfBaseCrudService.prototype, 'get')
      .mockReturnValue(of({ ...mockRole, description: 'theirs' }));
    jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    component.roleForm.patchValue({ description: 'mine' });

    component.onSubmit();
    expect(update).not.toHaveBeenCalled();
    expect(component.outdated).toBe(true);
    expect(component.hasUnsavedChanges()).toBe(true);

    component.onSubmit(true);
    expect(update).toHaveBeenCalledTimes(1);
    expect(component.hasUnsavedChanges()).toBe(false);
  });

  it('Role is not updated when the update button is clicked given the role based access form has invalid input', () => {
    const crudServiceSpy = jest.spyOn(DfBaseCrudService.prototype, 'update');

    component.roleForm.patchValue({
      id: null,
      name: null,
      description: 'description',
      active: true,
    });

    component.onSubmit();

    expect(crudServiceSpy).not.toHaveBeenCalled();
  });

  it('saves nothing while nothing differs', () => {
    const update = jest.spyOn(DfBaseCrudService.prototype, 'update');
    component.onSubmit();
    expect(update).not.toHaveBeenCalled();
    expect(component.alertMsg).toBe('roles.nothingToSave');
  });

  it('counts as changed only while something differs', () => {
    expect(component.hasUnsavedChanges()).toBe(false);
    component.roleForm.patchValue({ name: 'other' });
    expect(component.hasUnsavedChanges()).toBe(true);
    component.roleForm.patchValue({ name: 'name' });
    component.serviceAccess.push(accessGroup());
    component.visibilityArray.push(true);
    expect(component.hasUnsavedChanges()).toBe(false);
  });

  it('stays after saving, with the ids of the new rows', () => {
    const update = jest
      .spyOn(DfBaseCrudService.prototype, 'update')
      .mockReturnValue(of({}));
    const [row] = mockRole.roleServiceAccessByRoleId;
    jest
      .spyOn(DfBaseCrudService.prototype, 'get')
      .mockReturnValueOnce(of(mockRole))
      .mockReturnValueOnce(
        of({
          ...mockRole,
          roleServiceAccessByRoleId: [row, { ...row, id: 9, component: '*' }],
        })
      );
    const navigate = jest.spyOn(TestBed.inject(Router), 'navigate');
    component.serviceAccess.push(accessGroup({ serviceId: 7, component: '*' }));
    component.visibilityArray.push(true);
    // Added and left empty: nothing to save.
    component.serviceAccess.push(accessGroup());
    component.visibilityArray.push(true);

    component.onSubmit();
    const [, payload] = update.mock.calls[0] as any;
    expect(payload.roleServiceAccessByRoleId).toHaveLength(2);
    expect(navigate).not.toHaveBeenCalled();
    expect(component.serviceAccess.getRawValue().map((r: any) => r.id)).toEqual(
      [6, 9]
    );
    expect(component.hasUnsavedChanges()).toBe(false);
  });

  it('shows every row to those who read the rows as they come', () => {
    const shown: boolean[] = [];
    const sub = component.serviceAccess.valueChanges.subscribe(rows =>
      shown.push(component.visibilityArray.length >= rows.length)
    );
    component['addAccess']({ serviceId: 7, component: '*' });
    sub.unsubscribe();
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.every(Boolean)).toBe(true);
  });

  it('offers no next step on an ordinary visit', () => {
    expect(
      fixture.nativeElement.querySelector('[data-testid="role-next-step"]')
    ).toBeNull();
  });
});

describe('DfRoleDetailsComponent - setup link', () => {
  const services = {
    resource: [
      { id: 10, name: 'claims', label: 'Health claims' },
      { id: 11, name: 'lending', label: '' },
    ],
  };

  const open = (query: Record<string, string>, data: object) => {
    TestBed.configureTestingModule({
      imports: [
        DfRoleDetailsComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
        MatSnackBarModule,
        TranslocoTestingModule.forRoot({
          langs: { en: { roles: { suggestedName: '{{service}} read only' } } },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
        }),
      ],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: {
            data: of(data),
            snapshot: { queryParamMap: convertToParamMap(query) },
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(DfRoleDetailsComponent);
    fixture.detectChanges();
    return fixture;
  };

  it('?service= starts with one read-only row and a name', () => {
    const { roleForm, visibilityArray } = open(
      { service: '10' },
      { type: 'create', services }
    ).componentInstance;
    const rows = roleForm.getRawValue().serviceAccess;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      service: 10,
      component: '*',
      access: [1],
      requester: [1],
    });
    expect(visibilityArray).toEqual([true]);
    expect(roleForm.value.name).toBe('Health claims read only');
    expect(roleForm.valid).toBe(true);
  });

  it('?service= names a service without a label by its name', () => {
    const { roleForm } = open(
      { service: '11' },
      { type: 'create', services }
    ).componentInstance;
    expect(roleForm.value.name).toBe('lending read only');
  });

  it.each(['999', 'abc', ''])('ignores ?service=%s', service => {
    const { roleForm } = open(
      { service },
      { type: 'create', services }
    ).componentInstance;
    expect(roleForm.value.serviceAccess).toEqual([]);
    expect(roleForm.value.name).toBe('');
  });

  it('lands on the created role with the API key as the next step', () => {
    const fixture = open(
      { created: '1' },
      { type: 'edit', data: mockRole, services }
    );
    const link = fixture.nativeElement.querySelector(
      '[data-testid="role-next-step"] a'
    ) as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe(
      '/api-connections/api-keys/create?role=3'
    );
  });

  it('opens the role it created', () => {
    const { componentInstance } = open(
      { service: '10' },
      { type: 'create', services }
    );
    jest
      .spyOn(DfBaseCrudService.prototype, 'create')
      .mockReturnValue(of({ resource: [{ id: 7 }] }));
    const navigate = jest
      .spyOn(TestBed.inject(Router), 'navigate')
      .mockResolvedValue(true);
    componentInstance.onSubmit();
    expect(navigate).toHaveBeenCalledWith(
      ['../', 7],
      expect.objectContaining({ queryParams: { created: 1 } })
    );
  });

  it('puts a name that is taken at the name', () => {
    const { componentInstance: page } = open(
      { service: '10' },
      { type: 'create', services }
    );
    jest.spyOn(DfBaseCrudService.prototype, 'create').mockReturnValueOnce(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 400,
            error: {
              error: {
                message: 'Batch Error: Not all requested records...',
                context: {
                  resource: [
                    {
                      message: "Duplicate entry 'a' for key 'role_name_unique'",
                    },
                  ],
                },
              },
            },
          })
      )
    );
    page['roleService']
      .create({})
      .subscribe({ error: err => page['showServerErrors'](err) });
    expect(page.roleForm.controls['name'].hasError('taken')).toBe(true);
    expect(page.showAlert).toBe(false);
  });
});
