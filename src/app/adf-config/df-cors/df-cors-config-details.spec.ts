import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslocoService, provideTransloco } from '@ngneat/transloco';
import { TranslocoHttpLoader } from '../../../transloco-loader';
import { ActivatedRoute, Router } from '@angular/router';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { DfBaseCrudService } from '../../shared/services/df-base-crud.service';
import { DfCorsConfigDetailsComponent } from './df-cors-config-details.component';
import { RouterTestingModule } from '@angular/router/testing';
import { of } from 'rxjs';

const FORM_DATA = {
  path: 'test',
  description: 'test',
  origins: 'test',
  headers: 'test',
  exposedHeaders: 'test',
  maxAge: 2,
  methods: ['GET'],
  credentials: true,
  enabled: true,
};

const ROUTE_DATA = {
  path: 'test',
  description: 'test',
  origin: 'test',
  header: 'test',
  exposedHeader: 'test',
  maxAge: 2,
  method: ['GET'],
  supportsCredentials: true,
  enabled: true,
  id: 1,
};

const ACTIVATED_ROUTE_DATA = {
  data: ROUTE_DATA,
  type: 'edit',
};

describe('DfCorsConfigDetailsComponent - Create view', () => {
  let component: DfCorsConfigDetailsComponent;
  let fixture: ComponentFixture<DfCorsConfigDetailsComponent>;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        DfCorsConfigDetailsComponent,
        HttpClientTestingModule,
        MatSnackBarModule,
        NoopAnimationsModule,
        RouterTestingModule,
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
            data: of({}),
          },
        },
      ],
    });
    fixture = TestBed.createComponent(DfCorsConfigDetailsComponent);
    component = fixture.componentInstance;
    router = TestBed.inject(Router);
    fixture.detectChanges();
  });

  afterEach(() => {
    jest.clearAllMocks();
    component.corsForm.reset();
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should not submit invalid form', () => {
    const crudServiceSpy = jest.spyOn(DfBaseCrudService.prototype, 'create');

    component.onSubmit();

    expect(component.corsForm.valid).toBeFalsy();
    expect(crudServiceSpy).not.toHaveBeenCalled();
  });

  it('should submit with valid form', () => {
    const crudServiceSpy = jest.spyOn(DfBaseCrudService.prototype, 'create');

    component.corsForm.patchValue(FORM_DATA);
    component.onSubmit();

    expect(component.corsForm.valid).toBeTruthy();
    expect(crudServiceSpy).toHaveBeenCalled();
  });

  it('counts typed input as unsaved until it is saved', () => {
    jest.spyOn(router, 'navigate').mockResolvedValue(true);
    jest
      .spyOn(DfBaseCrudService.prototype, 'create')
      .mockReturnValueOnce(of({ resource: [{ id: 4 }] }));
    expect(component.hasUnsavedChanges()).toBe(false);
    component.corsForm.patchValue(FORM_DATA);
    component.corsForm.markAsDirty();
    expect(component.hasUnsavedChanges()).toBe(true);
    component.onSubmit();
    expect(component.hasUnsavedChanges()).toBe(false);
  });

  it('asks for nothing but the address', () => {
    component.corsForm.patchValue({ origins: 'app.example.com/orders' });
    expect(component.corsForm.valid).toBe(true);
    const create = jest.spyOn(DfBaseCrudService.prototype, 'create');
    component.corsForm.controls['origins'].markAsDirty();
    component.onSubmit();
    expect((create.mock.calls[0][0] as any).resource[0]).toMatchObject({
      origin: 'https://app.example.com',
      path: 'api/*',
      header: '*',
      method: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      enabled: true,
    });
  });

  it('adds the address to the entry that has the path already', () => {
    const entry = { ...ROUTE_DATA, path: 'api/*', origin: 'https://a.com' };
    jest
      .spyOn(DfBaseCrudService.prototype, 'getAll')
      .mockReturnValueOnce(of({ resource: [entry] }));
    component.ngOnInit();
    const create = jest.spyOn(DfBaseCrudService.prototype, 'create');
    const update = jest
      .spyOn(DfBaseCrudService.prototype, 'update')
      .mockReturnValueOnce(of({}));
    jest.spyOn(router, 'navigate').mockResolvedValue(true);
    component.corsForm.patchValue({ origins: 'https://b.com' });
    component.onSubmit();
    expect(create).not.toHaveBeenCalled();
    expect(component.existing).toBe(entry);
    component.addToExisting();
    expect(update.mock.calls[0].slice(0, 2)).toMatchObject([
      1,
      { origin: 'https://a.com,https://b.com', method: ['GET'] },
    ]);
  });

  it('should navigate to the expected route on cancel', () => {
    const navigateSpy = jest.spyOn(router, 'navigate');

    component.onCancel();

    expect(navigateSpy).toHaveBeenCalled();
  });
});

describe('DfCorsConfigDetailsComponent - Edit view', () => {
  let component: DfCorsConfigDetailsComponent;
  let fixture: ComponentFixture<DfCorsConfigDetailsComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        DfCorsConfigDetailsComponent,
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
            data: of(ACTIVATED_ROUTE_DATA),
          },
        },
      ],
    });
    fixture = TestBed.createComponent(DfCorsConfigDetailsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    jest.clearAllMocks();
    component.corsForm.reset();
    fixture.detectChanges();
  });

  it('should populate form with data', () => {
    expect(component.corsForm.value).toEqual(FORM_DATA);
    expect(component.corsForm.valid).toBeTruthy();
  });
});
