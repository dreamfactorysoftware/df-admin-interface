import {
  ComponentFixture,
  TestBed,
  fakeAsync,
  tick,
} from '@angular/core/testing';

import { DfLimitDetailsComponent } from './df-limit-details.component';
import { DfBaseCrudService } from '../../shared/services/df-base-crud.service';
import { createTestBedConfig } from 'src/app/shared/utilities/testbed-config';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { TranslocoService, TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';

const LIMIT_DETAILS = {
  id: 17,
  type: 'instance.user.service.endpoint',
  keyText: 'instance.user:3.service:6.endpoint:foo.com/bar.verb:GET.day',
  rate: 2,
  period: 'hour',
  userId: 3,
  roleId: null,
  serviceId: 6,
  name: 'test',
  description: 'test',
  isActive: true,
  createdDate: '2023-08-23T19:37:13.000000Z',
  lastModifiedDate: '2023-08-24T20:25:45.000000Z',
  endpoint: 'foo.com/bar',
  verb: 'GET',
};

const SERVICE = {
  id: 2,
  name: 'api_docs',
  label: 'Live API Docs',
  description: 'API documenting and testing service.',
  is_active: true,
  type: 'swagger',
  mutable: false,
  deletable: false,
  config: [],
};

const USER = {
  id: 2,
  name: 'testUser',
  username: 'user@email.com',
  ldap_username: null,
  first_name: 'firsttest',
  last_name: 'last',
  last_login_date: null,
  email: 'user@email.com',
  is_active: true,
  phone: null,
  security_question: null,
  default_app_id: null,
  adldap: null,
  oauth_provider: null,
  saml: null,
  is_root_admin: 0,
  confirmed: true,
  expired: false,
};

const ROLE = {
  id: 3,
  name: 'abc role',
  description: null,
  is_active: true,
  lookup_by_role_id: [],
};

describe('DfLimitDetailsComponent - Create View', () => {
  let component: DfLimitDetailsComponent;
  let fixture: ComponentFixture<DfLimitDetailsComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule(
      createTestBedConfig(DfLimitDetailsComponent, [TranslocoService], {
        data: undefined,
        type: 'create',
        services: {
          resource: [SERVICE],
        },
        users: {
          resource: [USER],
        },
        roles: {
          resource: [ROLE],
        },
      })
    );
    fixture = TestBed.createComponent(DfLimitDetailsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should be invalid if form is missing required fields', () => {
    const crudServiceSpy = jest.spyOn(DfBaseCrudService.prototype, 'create');
    component.onSubmit();
    expect(component.formGroup.valid).toBeFalsy();
    expect(crudServiceSpy).not.toHaveBeenCalled();
  });

  it('should submit form if valid', () => {
    const crudServiceSpy = jest.spyOn(DfBaseCrudService.prototype, 'create');
    component.formGroup.patchValue({
      limitName: 'test',
      limitType: 'test',
      limitRate: 2,
      limitPeriod: 'hour',
      verb: 'GET',
      active: true,
    });
    component.onSubmit();
    expect(component.formGroup.valid).toBeTruthy();
    expect(crudServiceSpy).toHaveBeenCalled();
  });
});

describe('DfLimitDetailsComponent - lists without what the limit is for', () => {
  const list = (resource?: object[]) => ({ resource });
  const names = (services?: object[]) => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule(
      createTestBedConfig(DfLimitDetailsComponent, [TranslocoService], {
        data: LIMIT_DETAILS,
        type: 'edit',
        services: list(services),
        users: list([USER]),
        roles: list([ROLE]),
      })
    );
    const fixture = TestBed.createComponent(DfLimitDetailsComponent);
    fixture.detectChanges();
    return fixture.componentInstance.serviceDropdownOptions.map(
      ({ id, name }) => [id, name]
    );
  };

  it('keeps its number in the field', () => {
    expect(names([{ id: 9, name: 'claims' }])).toEqual([
      [9, 'claims'],
      [6, '#6'],
    ]);
    expect(names(undefined)).toEqual([[6, '#6']]);
  });

  it('adds nothing to a list that has it', () => {
    expect(names([{ id: 6, name: 'shop' }])).toEqual([[6, 'shop']]);
  });
});

describe('DfLimitDetailsComponent - Edit View', () => {
  let component: DfLimitDetailsComponent;
  let fixture: ComponentFixture<DfLimitDetailsComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule(
      createTestBedConfig(DfLimitDetailsComponent, [TranslocoService], {
        data: LIMIT_DETAILS,
        type: 'edit',
        services: {
          resource: [SERVICE],
        },
        users: {
          resource: [USER],
        },
        roles: {
          resource: [ROLE],
        },
      })
    );

    fixture = TestBed.createComponent(DfLimitDetailsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    jest.clearAllMocks();
    component.formGroup.reset();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should populate the form with edit data', () => {
    expect(component.formGroup.value).toEqual({
      limitName: 'test',
      description: 'test',
      limitType: 'instance.user.service.endpoint',
      serviceId: 6,
      userId: 3,
      endpoint: 'foo.com/bar',
      limitRate: 2,
      limitPeriod: 'hour',
      verb: 'GET',
      active: true,
    });
  });

  it('should submit form if valid', () => {
    const crudServiceSpy = jest.spyOn(DfBaseCrudService.prototype, 'update');
    component.formGroup.patchValue({
      active: false,
    });
    component.onSubmit();
    expect(component.formGroup.valid).toBeTruthy();
    expect(crudServiceSpy).toHaveBeenCalled();
  });

  it('takes a limit back by deleting it', () => {
    const remove = jest
      .spyOn(DfBaseCrudService.prototype, 'delete')
      .mockReturnValue(of({}));
    component.undo();
    expect(remove).toHaveBeenCalledWith(17);
    expect(component.hasUnsavedChanges()).toBe(false);
  });

  it('says beforehand what a change would have refused', fakeAsync(() => {
    expect(component.change).toBeNull();
    component.formGroup.patchValue({ limitRate: 1 });
    tick(300);
    expect(component.change?.limit?.['rate']).toBe(1);
  }));

  it('should set formControl validators when limit type is instance', () => {
    component.formGroup.controls['limitType'].setValue('instance');
    expect(component.formGroup.get('limitRate')?.validator).toBeTruthy();
  });

  it('should set formControl validators when limit type is instance.user', () => {
    component.formGroup.controls['limitType'].setValue('instance.user');
    expect(component.formGroup.get('userId')?.validator).toBeTruthy();
  });

  it('should set formControl validators when limit type is instance.user.service', () => {
    component.formGroup.controls['limitType'].setValue('instance.user.service');
    expect(component.formGroup.get('userId')?.validator).toBeTruthy();
    expect(component.formGroup.get('serviceId')?.validator).toBeTruthy();
  });

  it('should set formControl validators when limit type is instance.each_user.service', () => {
    component.formGroup.controls['limitType'].setValue(
      'instance.each_user.service'
    );
    expect(component.formGroup.get('serviceId')?.validator).toBeTruthy();
  });

  it('should set formControl validators when limit type is instance.service', () => {
    component.formGroup.controls['limitType'].setValue('instance.service');
    expect(component.formGroup.get('serviceId')?.validator).toBeTruthy();
  });

  it('should set formControl validators when limit type is instance.role', () => {
    component.formGroup.controls['limitType'].setValue('instance.role');
    expect(component.formGroup.get('roleId')?.validator).toBeTruthy();
  });

  it('should set formControl validators when limit type is instance.user.service.endpoint', () => {
    component.formGroup.controls['limitType'].setValue(
      'instance.user.service.endpoint'
    );
    expect(component.formGroup.get('userId')?.validator).toBeTruthy();
    expect(component.formGroup.get('serviceId')?.validator).toBeTruthy();
    expect(component.formGroup.get('endpoint')?.validator).toBeTruthy();
  });

  it('should set formControl validators when limit type is instance.service.endpoint', () => {
    component.formGroup.controls['limitType'].setValue(
      'instance.service.endpoint'
    );
    expect(component.formGroup.get('serviceId')?.validator).toBeTruthy();
    expect(component.formGroup.get('endpoint')?.validator).toBeTruthy();
  });

  it('should set formControl validators when limit type is instance.each_user.service.endpoint', () => {
    component.formGroup.controls['limitType'].setValue(
      'instance.each_user.service.endpoint'
    );
    expect(component.formGroup.get('serviceId')?.validator).toBeTruthy();
    expect(component.formGroup.get('endpoint')?.validator).toBeTruthy();
  });
});

describe('DfLimitDetailsComponent - limit per minute', () => {
  it('shows the period the API gives as a number', () => {
    TestBed.configureTestingModule(
      createTestBedConfig(DfLimitDetailsComponent, [TranslocoService], {
        data: { ...LIMIT_DETAILS, period: 0 },
        type: 'edit',
        services: { resource: [SERVICE] },
        users: { resource: [USER] },
        roles: { resource: [ROLE] },
      })
    );
    const page = TestBed.createComponent(
      DfLimitDetailsComponent
    ).componentInstance;
    page.ngOnInit();
    expect(page.formGroup.value.limitPeriod).toBe('minute');
    expect(page.hasUnsavedChanges()).toBe(false);
  });
});

describe('DfLimitDetailsComponent - setup links', () => {
  const services = { resource: [SERVICE, { ...SERVICE, id: 4, label: '' }] };
  const open = (service: string, role = '') => {
    TestBed.configureTestingModule({
      imports: [
        DfLimitDetailsComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
        MatSnackBarModule,
        TranslocoTestingModule.forRoot({
          langs: { en: { suggestedLimitName: '{{service}} limit' } },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
        }),
      ],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: {
            data: of({
              type: 'create',
              services,
              users: { resource: [USER] },
              roles: { resource: [ROLE] },
            }),
            snapshot: { queryParamMap: convertToParamMap({ service, role }) },
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(DfLimitDetailsComponent);
    fixture.detectChanges();
    return fixture.componentInstance.formGroup;
  };

  it('?service= limits that service, ready to save', () => {
    const form = open('2');
    expect(form.value).toMatchObject({
      limitName: 'Live API Docs limit',
      limitType: 'instance.service',
      serviceId: 2,
      limitRate: 1000,
      limitPeriod: 'minute',
    });
    expect(form.valid).toBe(true);
  });

  it('?role= limits that role, ready to save', () => {
    const form = open('', String(ROLE.id));
    expect(form.value).toMatchObject({
      limitName: `${ROLE.name} limit`,
      limitType: 'instance.role',
      roleId: ROLE.id,
    });
    expect(form.valid).toBe(true);
  });

  it('?service= names a service without a label by its name', () => {
    expect(open('4').value.limitName).toBe('api_docs limit');
  });

  it.each(['999', 'abc', ''])('ignores ?service=%s', service => {
    const form = open(service);
    expect(form.value.limitType).toBe('instance');
    expect(form.value.limitName).toBe('');
    expect(form.contains('serviceId')).toBe(false);
  });

  it('keeps the service when the limit is narrowed to one user', () => {
    const form = open('2');
    form.patchValue({ limitType: 'instance.user.service' });
    expect(form.value.serviceId).toBe(2);
    expect(form.contains('userId')).toBe(true);
  });

  it.each([0, 1.5, -3])('does not accept a rate of %s', limitRate => {
    const form = open('2');
    form.patchValue({ limitRate });
    expect(form.valid).toBe(false);
  });
});
