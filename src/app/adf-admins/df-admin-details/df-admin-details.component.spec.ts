import { HttpClientTestingModule } from '@angular/common/http/testing';
import { HarnessLoader } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { ActivatedRoute } from '@angular/router';
import {
  provideTransloco,
  TranslocoService,
  TranslocoTestingModule,
  Translation,
} from '@ngneat/transloco';
import { DfBreakpointService } from '../../shared/services/df-breakpoint.service';
import { DfSystemConfigDataService } from '../../shared/services/df-system-config-data.service';
import { TranslocoHttpLoader } from '../../../transloco-loader';
import { DfAdminDetailsComponent } from './df-admin-details.component';
import { AdminProfile, UserProfile } from '../../shared/types/user';
import { DfPaywallService } from '../../shared/services/df-paywall.service';
import { DfBaseCrudService } from '../../shared/services/df-base-crud.service';
import { MatRadioButtonHarness } from '@angular/material/radio/testing';
import { MatCheckboxHarness } from '@angular/material/checkbox/testing';
import { MatInputHarness } from '@angular/material/input/testing';
import { of } from 'rxjs';

/* eslint-disable @typescript-eslint/no-var-requires */
const EN: Translation = require('../../../assets/i18n/en.json');
const ADMINS: Translation = require('../../../assets/i18n/admins/en.json');
/* eslint-enable @typescript-eslint/no-var-requires */

const mockAdminUserProfile = {
  adldap: '',
  defaultAppId: 1,
  email: 'jappleseed@apple.com',
  firstName: 'John',
  lastName: 'Appleseed',
  name: 'John Appleseed',
  oauthProvider: '',
  phone: '',
  username: 'jappleseed@apple.com',
  securityQuestion: '',
  securityAnswer: '',
  currentPassword: 'password',
  id: 5,
  confirmed: true,
  createdById: undefined,
  createdDate: '2023-09-19T15:15:54.000000Z',
  expired: false,
  isActive: true,
  isRootAdmin: 0,
  lastLoginDate: '2023-09-20 20:05:16',
  lastModifiedDate: '2023-09-19T15:15:54.000000Z',
  lastModifiedById: 5,
  ldapUsername: '',
  lookupByUserId: [],
  saml: '',
  userToAppToRoleByUserId: [],
  role: undefined,
  password: 'password',
} as UserProfile;

describe('DfAdminDetailsComponent - create', () => {
  let component: DfAdminDetailsComponent;
  let fixture: ComponentFixture<DfAdminDetailsComponent>;
  let loader: HarnessLoader;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        DfAdminDetailsComponent,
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
              apps: {
                resource: [],
              },
              roles: {
                resource: [],
              },
            }),
          },
        },
      ],
    });
    fixture = TestBed.createComponent(DfAdminDetailsComponent);
    loader = TestbedHarnessEnvironment.loader(fixture);

    component = fixture.componentInstance;
    component.apps = [];
    component.roles = [];
    fixture.detectChanges();
  });

  afterEach(() => {
    jest.clearAllMocks();
    component.userForm.reset();
    fixture.detectChanges();
  });

  it('should create', () => {
    fixture.detectChanges();
    expect(component).toBeTruthy();
  });

  it('a user is successfully created when the form is valid and send email invite option is selected', async () => {
    fixture.detectChanges();

    const crudServiceSpy = jest.spyOn(DfBaseCrudService.prototype, 'create');

    component.userForm.patchValue({
      profileDetailsGroup: {
        email: 'jdoe@fake.com',
        firstName: 'John',
        lastName: 'Doe',
        name: 'John Doe',
      },
      isActive: false,
    });

    const sendEmailInviteRadioBtn =
      await loader.getHarness<MatRadioButtonHarness>(MatRadioButtonHarness);

    expect(sendEmailInviteRadioBtn).toBeTruthy();

    await sendEmailInviteRadioBtn.check();

    component.save();

    expect(crudServiceSpy).toHaveBeenCalled();
  });

  it('a user is successfully created when the form is valid and set password option is selected', async () => {
    const crudServiceSpy = jest.spyOn(DfBaseCrudService.prototype, 'create');

    component.userForm.patchValue({
      profileDetailsGroup: {
        email: 'jdoe@test.com',
        firstName: 'John',
        lastName: 'Doe',
        name: 'John Doe',
      },
      isActive: true,
    });

    const setPasswordRadioBtn = await loader.getHarness<MatRadioButtonHarness>(
      MatRadioButtonHarness.with({ selector: '.userform-password-radio-btn' })
    );

    await setPasswordRadioBtn.check();

    const isChecked = await setPasswordRadioBtn.isChecked();

    expect(isChecked).toBeTruthy();

    component.userForm.patchValue({
      password: 'sixteen-chars-pw',
      confirmPassword: 'sixteen-chars-pw',
    });

    component.save();
    expect(crudServiceSpy).toHaveBeenCalled();
    const [{ resource }] = crudServiceSpy.mock.calls[0];
    expect(resource[0].isRestrictedAdmin).toBe(false);
    expect(resource[0].accessByTabs).toHaveLength(11);
  });

  it('a user is not created when the form input is invalid and save button is clicked', () => {
    const crudServiceSpy = jest.spyOn(DfBaseCrudService.prototype, 'create');

    component.userForm.patchValue({
      profileDetailsGroup: {
        email: '',
        firstName: 'John',
        lastName: 'Doe',
        name: '',
      },
      isActive: false,
    });

    component.save();

    expect(crudServiceSpy).not.toHaveBeenCalled();
  });
});

describe('DfAdminDetailsComponent - edit', () => {
  let component: DfAdminDetailsComponent;
  let fixture: ComponentFixture<DfAdminDetailsComponent>;
  let loader: HarnessLoader;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        DfAdminDetailsComponent,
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
              data: mockAdminUserProfile,
              type: 'edit',
              apps: {
                resource: [],
              },
              roles: {
                resource: [],
              },
            }),
          },
        },
      ],
    });
    fixture = TestBed.createComponent(DfAdminDetailsComponent);
    loader = TestbedHarnessEnvironment.loader(fixture);

    component = fixture.componentInstance;
    component.apps = [];
    component.roles = [];
    fixture.detectChanges();
  });

  afterEach(() => {
    jest.clearAllMocks();
    fixture.detectChanges();
  });

  it('should create', () => {
    fixture.detectChanges();
    expect(component).toBeTruthy();
  });

  it('edit admin form has valid input and successfully updates', async () => {
    const crudServiceSpy = jest.spyOn(DfBaseCrudService.prototype, 'update');

    const inputs = await loader.getAllHarnesses(MatInputHarness);

    // 3rd index is the last name form control, used this method to set input value as formGroup pristine value is not toggled when set programmatically
    await inputs[3].setValue('Red');
    await inputs[3].blur();

    component.save();

    expect(crudServiceSpy).toHaveBeenCalled();
  });

  it('edit admin form has invalid input and does not update', () => {
    const crudServiceSpy = jest.spyOn(DfBaseCrudService.prototype, 'update');

    component.userForm.patchValue({
      profileDetailsGroup: {
        email: '',
        firstName: 'John',
        lastName: 'Doe',
        name: '',
      },
      isActive: true,
    });

    component.save();

    expect(crudServiceSpy).not.toHaveBeenCalled();
  });
});

describe('DfAdminDetailsComponent - areas', () => {
  const AREAS = [
    'apps',
    'users',
    'services',
    'apidocs',
    'schema/data',
    'files',
    'scripts',
    'config',
    'packages',
    'limits',
    'scheduler',
  ];
  const LEAVES = 'Saving lets this admin read and change everything.';
  let fixture: ComponentFixture<DfAdminDetailsComponent>;
  let component: DfAdminDetailsComponent;
  let loader: HarnessLoader;
  let update: jest.SpyInstance;

  /** Opens the form of an admin, with the areas of the role if there is one. */
  const open = (areas?: string[], more: Partial<UserProfile> = {}) => {
    const data = {
      ...mockAdminUserProfile,
      ...(areas && {
        userToAppToRoleByUserId: [{ id: 1, userId: 5, appId: 1, roleId: 12 }],
        role: { id: 12, accessibleTabs: areas },
      }),
      ...more,
    };
    TestBed.configureTestingModule({
      imports: [
        DfAdminDetailsComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
        MatSnackBarModule,
        TranslocoTestingModule.forRoot({
          langs: { en: { ...EN, admins: ADMINS } },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: { data: of({ data, type: 'edit' }) },
        },
        {
          provide: DfPaywallService,
          useValue: { activatePaywall: () => of(false) },
        },
      ],
    });
    update = jest
      .spyOn(DfBaseCrudService.prototype, 'update')
      .mockReturnValue(of({ id: 5 }));
    fixture = TestBed.createComponent(DfAdminDetailsComponent);
    component = fixture.componentInstance;
    loader = TestbedHarnessEnvironment.loader(fixture);
    fixture.detectChanges();
  };
  const box = (label: string) =>
    loader.getHarness(MatCheckboxHarness.with({ label }));
  const sent = (): AdminProfile => {
    component.save();
    return update.mock.calls[0][1];
  };
  const said = () =>
    fixture.nativeElement
      .querySelector('[data-testid="admin-areas"]')
      .textContent.replace(/\s+/g, ' ');

  afterEach(() => jest.restoreAllMocks());

  it.each([
    ['of a role', ['apps', 'limits'], {}],
    ['of a role with all of them', AREAS, {}],
    ['of an admin without a role', undefined, {}],
    ['of the root admin', undefined, { isRootAdmin: 1 }],
  ])('are not sent when nobody touched them: %s', (_, areas, more) => {
    open(areas, more);
    component.userForm
      .get('profileDetailsGroup.lastName')
      ?.setValue('Granny Smith');
    const body = sent();
    expect(body.lastName).toBe('Granny Smith');
    expect(body).not.toHaveProperty('accessByTabs');
    expect(body).not.toHaveProperty('isRestrictedAdmin');
  });

  it('are sent when one of them was ticked', async () => {
    open(['apps', 'limits']);
    await (await box('Config')).check();
    expect(component.hasUnsavedChanges()).toBe(true);
    expect(sent()).toMatchObject({
      accessByTabs: ['apps', 'config', 'limits'],
      isRestrictedAdmin: true,
    });
  });

  it('are all sent with "All areas", and the form says what that means', async () => {
    open(['apps', 'limits']);
    expect(said()).toContain('Role 12');
    await (await box('All areas')).check();
    expect(component.hasUnsavedChanges()).toBe(true);
    expect(said()).toContain(LEAVES);
    expect(said()).not.toContain('Role 12');
    expect(sent()).toMatchObject({
      accessByTabs: AREAS,
      isRestrictedAdmin: false,
    });
  });

  it('name the role that has all of them', async () => {
    open(AREAS);
    expect(said()).toContain('11 of 11');
    component.areasOpen = true;
    fixture.detectChanges();
    expect(said()).toContain('Role 12');
    const all = await box('All areas');
    await all.uncheck();
    await all.check();
    expect(said()).not.toContain(LEAVES);
  });

  it('are all there without a role', () => {
    open();
    expect(said()).toContain('All areas');
    expect(said()).not.toContain('Role');
  });
});
