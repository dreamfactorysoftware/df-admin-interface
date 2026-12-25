import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DfAppDetailsComponent } from './df-app-details.component';
import { TranslocoService, provideTransloco } from '@ngneat/transloco';
import { TranslocoHttpLoader } from '../../../transloco-loader';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { HttpClientTestingModule } from '@angular/common/http/testing';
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
      active: EDIT_DATA.isActive,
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
    component.appForm.patchValue({ name: 'renamed' });
    expect(component.hasUnsavedChanges()).toBe(true);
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

  it('shows what the role of the key can reach', () => {
    component.appForm.patchValue({ defaultRole: ROLES[0] });
    component.reachSummary = { services: 152, entries: 152 };
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('#metering-reach')).not.toBeNull();
    expect(el.querySelector('#metering-reach .paths')).not.toBeNull();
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
    expect(value.active).toBe(true);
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
  });
});
