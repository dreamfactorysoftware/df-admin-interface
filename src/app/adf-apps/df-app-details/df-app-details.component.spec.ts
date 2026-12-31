import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DfAppDetailsComponent } from './df-app-details.component';
import { TranslocoService, provideTransloco } from '@ngneat/transloco';
import { TranslocoHttpLoader } from '../../../transloco-loader';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { Validators } from '@angular/forms';
import { DfBaseCrudService } from '../../shared/services/df-base-crud.service';
import { EDIT_DATA, ROLES } from './df-app-details.mock';
import { of } from 'rxjs';

describe('DfAppDetailsComponent - Create', () => {
  let component: DfAppDetailsComponent;
  let fixture: ComponentFixture<DfAppDetailsComponent>;
  // let loader: HarnessLoader;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        DfAppDetailsComponent,
        HttpClientTestingModule,
        MatSnackBarModule,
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
              roles: {
                resource: [...ROLES],
              },
            }),
          },
        },
      ],
    });
    fixture = TestBed.createComponent(DfAppDetailsComponent);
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

  it('should get error on invalid form', () => {
    const crudServiceSpy = jest.spyOn(DfBaseCrudService.prototype, 'create');
    component.appForm.controls['name'].setValue('');
    expect(component.appForm.valid).toBeFalsy();
    expect(crudServiceSpy).not.toHaveBeenCalled();
  });

  it('should return valid form', () => {
    component.appForm.controls['name'].setValue('test');
    expect(component.appForm.valid).toBeTruthy();
  });

  it('should update path control validity', () => {
    component.appForm.controls['appLocation'].setValue('3');

    expect(
      component.appForm.controls['path'].hasValidator(Validators.required)
    ).toEqual(true);
  });

  it('should update url control validity', () => {
    component.appForm.controls['appLocation'].setValue('2');

    expect(
      component.appForm.controls['url'].hasValidator(Validators.required)
    ).toEqual(true);
  });

  it('should successfully submit valid create form', () => {
    const crudServiceSpy = jest.spyOn(DfBaseCrudService.prototype, 'create');

    component.appForm.controls['name'].setValue('test');
    component.save();

    expect(component.appForm.valid).toBeTruthy();
    expect(crudServiceSpy).toHaveBeenCalled();
  });

  it('makes a key that works, without asking', () => {
    const create = jest.spyOn(DfBaseCrudService.prototype, 'create');
    expect(fixture.nativeElement.querySelector('mat-checkbox')).toBeNull();
    component.appForm.patchValue({ name: 'test' });
    component.save();
    expect(create.mock.calls[0][0]).toMatchObject({
      resource: [{ name: 'test', is_active: true }],
    });
  });

  it('says on the button that a key without a role reaches nothing yet', () => {
    const button = (): string =>
      fixture.nativeElement.querySelector('.save-btn').textContent.trim();
    // The texts have come, so a name stands for each of them.
    TestBed.inject(HttpTestingController)
      .match(({ url }) => url.includes('/i18n/'))
      .forEach(call => call.flush({}));
    fixture.detectChanges();
    expect(button()).toBe('apps.createApp.createBare');
    component.appForm.patchValue({ defaultRole: ROLES[0] });
    fixture.detectChanges();
    expect(button()).toBe('apps.createApp.create');
  });
});

describe('DfAppDetailsComponent - Edit', () => {
  let component: DfAppDetailsComponent;
  let fixture: ComponentFixture<DfAppDetailsComponent>;
  // let loader: HarnessLoader;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        DfAppDetailsComponent,
        HttpClientTestingModule,
        MatSnackBarModule,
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
              roles: {
                resource: [...ROLES],
              },
              appData: EDIT_DATA,
            }),
          },
        },
      ],
    });
    fixture = TestBed.createComponent(DfAppDetailsComponent);
    component = fixture.componentInstance;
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

  it('should successfully populate form with edit data', () => {
    const appFormPopulated = {
      name: EDIT_DATA.name,
      description: EDIT_DATA.description,
      defaultRole: EDIT_DATA.roleByRoleId,
      appLocation: EDIT_DATA.type.toString(),
      storageServiceId: EDIT_DATA.storageServiceId,
      storageContainer: EDIT_DATA.storageContainer,
      path: EDIT_DATA.path,
      url: EDIT_DATA.url,
    };

    expect(component.appForm.value).toEqual(appFormPopulated);
    expect(component.appForm.valid).toBeTruthy();
  });

  it('stays after saving and leaves the state of the key alone', () => {
    const update = jest
      .spyOn(DfBaseCrudService.prototype, 'update')
      .mockReturnValue(of({}));
    const navigate = jest.spyOn(TestBed.inject(Router), 'navigate');
    expect(component.hasUnsavedChanges()).toBe(false);
    const button = () =>
      fixture.nativeElement.querySelector('.df-actions .save-btn');
    expect(button()).toBeNull();
    // Enter in a field changes nothing by itself.
    component.save();
    expect(update).not.toHaveBeenCalled();
    component.appForm.patchValue({ name: 'renamed' });
    expect(component.hasUnsavedChanges()).toBe(true);
    fixture.detectChanges();
    expect(button()).not.toBeNull();
    component.save();
    expect(update.mock.calls[0][1]).toMatchObject({ name: 'renamed' });
    expect(update.mock.calls[0][1]).not.toHaveProperty('is_active');
    expect(component.hasUnsavedChanges()).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('shows the key and leaves out the role sections without a role', () => {
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-testid="api-key-panel"]')).not.toBeNull();
    expect(el.querySelector('#metering-reach')).toBeNull();
  });

  it('has the texts of a key by its saved role, and none without one', () => {
    const is = { rows: [], apis: [], given: new Map() };
    component.editApp = { ...EDIT_DATA, roleId: null } as never;
    fixture.detectChanges();
    expect(component.savedAccess).toBeNull();
    component.editApp = { ...EDIT_DATA, roleId: 7 } as never;
    component.selectedRoleId = 7;
    component.noteAccess(is);
    // Another one that is only chosen changes nothing yet.
    component.selectedRoleId = 8;
    component.noteAccess({ ...is });
    expect(component.savedAccess).toBe(is);
  });

  it('shows what the role of the key can reach', () => {
    component.appForm.patchValue({ defaultRole: ROLES[0] });
    component.reachSummary = { services: 152, entries: 152 };
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('#metering-reach')).not.toBeNull();
    expect(el.querySelector('#metering-reach ~ .paths')).not.toBeNull();
  });
});

describe('DfAppDetailsComponent - what was read', () => {
  const open = (
    limits: number | object[],
    roles: object = { resource: [...ROLES] }
  ) => {
    TestBed.configureTestingModule({
      imports: [
        DfAppDetailsComponent,
        HttpClientTestingModule,
        MatSnackBarModule,
        NoopAnimationsModule,
      ],
      providers: [
        provideTransloco({
          config: { defaultLang: 'en', availableLangs: ['en'] },
          loader: TranslocoHttpLoader,
        }),
        {
          provide: ActivatedRoute,
          useValue: {
            data: of({
              roles,
              appData: { ...EDIT_DATA, roleId: 1, roleByRoleId: ROLES[0] },
            }),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(DfAppDetailsComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http
      .match(({ url }) => url.includes('/i18n/'))
      .forEach(call => call.flush({}));
    const el: HTMLElement = fixture.nativeElement;
    const none = () =>
      el.querySelector('[data-testid="key-no-limits"]')?.textContent?.trim();
    const set = () => el.querySelector('a[href*="rate-limiting/create"]');
    fixture.detectChanges();
    expect(none()).toBeUndefined();
    http
      .match(({ url }) => url.endsWith('/system/limit'))
      .forEach(call =>
        typeof limits === 'number'
          ? call.flush(null, { status: limits, statusText: 'Refused' })
          : call.flush({ resource: limits })
      );
    fixture.detectChanges();
    return { el, none: none(), set: !!set(), fixture };
  };

  it('says "no limit" and offers to set one when there is none', () => {
    expect(open([])).toMatchObject({
      none: 'apps.metering.limitsEmpty',
      set: true,
    });
  });

  it('takes a server without rate limits for none', () => {
    expect(open(404).none).toBe('apps.metering.limitsEmpty');
  });

  it('says that they could not be read, and offers to set none', () => {
    expect(open(403)).toMatchObject({
      none: 'apps.metering.limitsFailed',
      set: false,
    });
  });

  it('offers to create a role only when there really is none', () => {
    const hint = (roles: object) => {
      TestBed.resetTestingModule();
      const { el } = open([], roles);
      return el.textContent ?? '';
    };
    expect(hint({ resource: [] })).toContain('apps.createApp.defaultRole.none');
    const refused = hint({ resource: [], __error: { status: 403 } });
    expect(refused).toContain('scopeMap.rolesFailed');
    expect(refused).not.toContain('apps.createApp.defaultRole.none');
  });
});

describe('DfAppDetailsComponent - setup links', () => {
  const open = (role: string) => {
    TestBed.configureTestingModule({
      imports: [
        DfAppDetailsComponent,
        HttpClientTestingModule,
        MatSnackBarModule,
        NoopAnimationsModule,
      ],
      providers: [
        provideTransloco({
          config: { defaultLang: 'en', availableLangs: ['en'] },
          loader: TranslocoHttpLoader,
        }),
        {
          provide: ActivatedRoute,
          useValue: {
            data: of({ roles: { resource: ROLES } }),
            snapshot: { queryParamMap: convertToParamMap({ role }) },
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(DfAppDetailsComponent);
    fixture.detectChanges();
    return fixture.componentInstance;
  };

  it('?role= selects the role for a key without hosting', () => {
    const { value } = open('2').appForm;
    expect(value.defaultRole).toEqual(ROLES[1]);
    expect(value.appLocation).toBe('0');
  });

  it.each(['999', 'abc', ''])('ignores ?role=%s', role => {
    const { value } = open(role).appForm;
    expect(value.defaultRole).toBeFalsy();
    expect(value.appLocation).toBe('0');
  });

  it('opens the created key', () => {
    const component = open('2');
    jest
      .spyOn(DfBaseCrudService.prototype, 'create')
      .mockReturnValue(of({ resource: [{ id: 7 }] }));
    const navigate = jest
      .spyOn(TestBed.inject(Router), 'navigate')
      .mockResolvedValue(true);
    component.appForm.patchValue({ name: 'dashboard' });
    component.save();
    expect(navigate.mock.calls[0][0].join('')).toBe('../7');
    expect(navigate.mock.calls[0][1]?.state).toEqual({ fresh: true });
  });
});
