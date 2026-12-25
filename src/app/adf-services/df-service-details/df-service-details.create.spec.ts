import { Clipboard } from '@angular/cdk/clipboard';
import { WritableSignal, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import {
  ActivatedRoute,
  ParamMap,
  Router,
  convertToParamMap,
} from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { BehaviorSubject, of, throwError } from 'rxjs';
import {
  CACHE_SERVICE_TOKEN,
  SERVICES_SERVICE_TOKEN,
} from 'src/app/shared/constants/tokens';
import { DfAnalyticsService } from 'src/app/shared/services/df-analytics.service';
import { DfSystemConfigDataService } from 'src/app/shared/services/df-system-config-data.service';
import { DfSampleDataService } from 'src/app/shared/sample/df-sample-data.service';
import { DfSetupService } from 'src/app/shared/setup/df-setup.service';
import { ServiceType } from 'src/app/shared/types/service';
import { DfServiceDetailsComponent } from './df-service-details.component';

// df-array-field and df-dynamic-field import each other, which Jest's CommonJS
// modules cannot resolve; array fields are not under test here.
jest.mock(
  'src/app/shared/components/df-field-array/df-array-field.component',
  () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const core = require('@angular/core');
    class DfArrayFieldComponent {}
    core.Input()(DfArrayFieldComponent.prototype, 'schema');
    core.Component({
      selector: 'df-array-field',
      standalone: true,
      template: '',
    })(DfArrayFieldComponent);
    return { DfArrayFieldComponent };
  }
);

// eslint-disable-next-line @typescript-eslint/no-var-requires
const servicesEn = require('src/assets/i18n/services/en.json');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const rootEn = require('src/assets/i18n/en.json');

const databaseType = (name: string, label: string, port: string) =>
  ({
    name,
    label,
    group: 'Database',
    configSchema: [
      { name: 'host', label: 'Host', type: 'string' },
      {
        name: 'port',
        label: 'Port Number',
        type: 'integer',
        description: `Database host port, i.e. ${port}`,
      },
      { name: 'database', label: 'Database', type: 'string' },
      { name: 'password', label: 'Password', type: 'password' },
      { name: 'charset', label: 'Character Set', type: 'string' },
    ],
  }) as unknown as ServiceType;

/** Creating a database API: type, connection, and on its page. */
describe('DfServiceDetailsComponent create', () => {
  let fixture: ComponentFixture<DfServiceDetailsComponent>;
  let page: DfServiceDetailsComponent;
  let http: HttpTestingController;
  let create: jest.Mock;
  let remove: jest.Mock;
  let navigate: jest.SpyInstance;
  let query: BehaviorSubject<ParamMap>;

  let setup: WritableSignal<{ rows: object[] } | null>;

  beforeEach(() => {
    setup = signal(null);
    create = jest.fn(() => of({ resource: [{ id: 21 }] }));
    remove = jest.fn(() => of({}));
    query = new BehaviorSubject(convertToParamMap({}));
    TestBed.configureTestingModule({
      imports: [
        DfServiceDetailsComponent,
        HttpClientTestingModule,
        MatSnackBarModule,
        NoopAnimationsModule,
        RouterTestingModule,
        TranslocoTestingModule.forRoot({
          langs: { en: { ...rootEn, services: servicesEn } },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { paramMap: convertToParamMap({}), parent: null },
            queryParamMap: query,
            data: of({
              groups: ['Database'],
              serviceTypes: [
                databaseType('mysql', 'MySQL', '3306'),
                databaseType('pgsql', 'PostgreSQL', '5432'),
              ],
            }),
          },
        },
        {
          provide: DfSetupService,
          useValue: { state: setup, hidden: signal(false) },
        },
        {
          provide: SERVICES_SERVICE_TOKEN,
          useValue: { create, delete: remove },
        },
        { provide: CACHE_SERVICE_TOKEN, useValue: {} },
        {
          provide: DfSystemConfigDataService,
          useValue: { environment$: of({ platform: { license: 'GOLD' } }) },
        },
        {
          provide: DfSampleDataService,
          useValue: { step: signal(null), create: () => of({ id: 21 }) },
        },
        { provide: DfAnalyticsService, useValue: { clearCache: jest.fn() } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    navigate = jest
      .spyOn(TestBed.inject(Router), 'navigate')
      .mockImplementation((path, extras) => {
        // The steps of this page are in its own address.
        if (!path.length) {
          query.next(convertToParamMap(extras?.queryParams ?? {}));
        }
        return Promise.resolve(true);
      });
    fixture = TestBed.createComponent(DfServiceDetailsComponent);
    page = fixture.componentInstance;
    fixture.detectChanges();
  });

  const find = (testId: string) =>
    (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      `[data-testid="${testId}"]`
    );
  const choosing = () => !!find('service-type-search');
  /** On its own page; Back does not offer the form again. */
  const expectOpened = () =>
    expect(navigate).toHaveBeenLastCalledWith(
      ['../', 21],
      expect.objectContaining({ replaceUrl: true })
    );
  const paste = (testId: string, text: string) => {
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.assign(event, { clipboardData: { getData: () => text } });
    find(testId)?.dispatchEvent(event);
    fixture.detectChanges();
    return event;
  };
  const pick = (type: string) => {
    find(`service-type-${type}`)?.click();
    fixture.detectChanges();
  };
  const save = (name: string) => {
    page.serviceForm.patchValue({
      name,
      config: { host: 'db.example.com', database: 'claims' },
    });
    fixture.detectChanges();
    find('service-save')?.click();
    fixture.detectChanges();
  };

  it('starts with the type, then asks only for the connection', () => {
    expect(choosing()).toBe(true);
    expect(find('service-save')).toBeNull();
    pick('mysql');
    expect(choosing()).toBe(false);
    expect(page.basicFields.map(f => f.name)).toEqual([
      'host',
      'port',
      'database',
      'password',
    ]);
    expect(page.getConfigControl('port').value).toBe(3306);
  });

  it('keeps what was typed when the type changes, but not the usual port', () => {
    pick('mysql');
    page.getConfigControl('host').setValue('db.example.com');
    page.getConfigControl('host').markAsDirty();
    find('service-type-change')?.click();
    fixture.detectChanges();
    pick('pgsql');
    expect(page.getConfigControl('host').value).toBe('db.example.com');
    expect(page.getConfigControl('port').value).toBe(5432);
  });

  it('sends a name that fits a URL and keeps the typed one as the label', () => {
    pick('mysql');
    save('Health Claims');
    expect(create.mock.calls[0][0].resource[0]).toMatchObject({
      name: 'health_claims',
      label: 'Health Claims',
      type: 'mysql',
    });
    http.expectOne('/api/v2/health_claims/_table').flush({ resource: [] });
    fixture.detectChanges();
    expectOpened();
    expect(page.hasUnsavedChanges()).toBe(false);
  });

  it('lets one see a password while it is typed', () => {
    pick('mysql');
    const input = () =>
      (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
        'input[autocomplete="current-password"]'
      )!;
    expect(input().type).toBe('password');
    find('config-secret-eye')?.click();
    fixture.detectChanges();
    expect(input().type).toBe('text');

    // A saved password arrives masked: there is nothing to see.
    page.getConfigControl('password').setValue('**********');
    fixture.detectChanges();
    expect(input().type).toBe('password');
    expect(find('config-secret-eye')).toBeNull();
  });

  it('goes one step back with the Back button', () => {
    pick('mysql');
    expect(choosing()).toBe(false);
    query.next(convertToParamMap({}));
    fixture.detectChanges();
    expect(choosing()).toBe(true);
    query.next(convertToParamMap({ type: 'pgsql' }));
    fixture.detectChanges();
    expect(page.type).toBe('pgsql');
    expect(choosing()).toBe(false);
  });

  it('writes the labels of the server in one style', () => {
    pick('mysql');
    expect(page.basicFields.map(f => f.label)).toContain('Port number');
  });

  it('counts typed input as unsaved, a loaded form not', () => {
    pick('mysql');
    expect(page.hasUnsavedChanges()).toBe(false);
    page.serviceForm.controls['name'].markAsDirty();
    expect(page.hasUnsavedChanges()).toBe(true);
  });

  it('says what to check, and keeps nothing, when the database is silent', () => {
    pick('mysql');
    save('claims');
    http
      .expectOne('/api/v2/claims/_table')
      .flush({}, { status: 500, statusText: 'Error' });
    fixture.detectChanges();
    expect(remove).toHaveBeenCalledWith(21, expect.anything());
    expect(find('service-save-failed')?.textContent).toContain(
      'Check host, port, user name, password and database name.'
    );
    expect(page.serviceForm.getRawValue().name).toBe('claims');

    find('service-create-anyway')?.click();
    fixture.detectChanges();
    http.expectNone('/api/v2/claims/_table');
    expectOpened();
  });

  it('puts a name that is taken at the name', () => {
    create.mockReturnValue(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 400,
            error: {
              error: {
                message:
                  "Duplicate entry 'claims' for key 'service_name_unique'",
              },
            },
          })
      )
    );
    pick('mysql');
    save('claims');
    expect(page.serviceForm.controls['name'].hasError('taken')).toBe(true);
    expect(find('service-save-failed')).toBeNull();
  });

  it('asks for the host and database before it sends anything', () => {
    pick('mysql');
    page.serviceForm.patchValue({ name: 'claims' });
    find('service-save')?.click();
    fixture.detectChanges();
    expect(create).not.toHaveBeenCalled();
    const errors = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('mat-error')
    ).map(error => error.textContent?.trim());
    expect(errors).toEqual(['Enter the host', 'Enter the database']);
  });

  it('takes a connection string in place of a type', () => {
    const event = paste(
      'service-type-search',
      'postgresql://reader:s3cret@db.example.com:6432/claims'
    );
    expect(event.defaultPrevented).toBe(true);
    expect(page.type).toBe('pgsql');
    expect(page.serviceForm.getRawValue()).toMatchObject({
      name: 'claims',
      config: {
        host: 'db.example.com',
        port: 6432,
        database: 'claims',
        password: 's3cret',
      },
    });
    expect(find('connection-pasted')?.textContent?.trim()).toBe(
      'Filled in: Host, Port number, Database, Password'
    );
    expect(navigate).toHaveBeenLastCalledWith(
      [],
      expect.objectContaining({ queryParams: { type: 'pgsql' } })
    );
  });

  it('asks for the type when the pasted text does not tell', () => {
    paste('service-type-search', 'host=db.example.com dbname=claims');
    expect(choosing()).toBe(true);
    pick('mysql');
    expect(page.getConfigControl('host').value).toBe('db.example.com');
  });

  it('says which field is wrong, until it is changed', () => {
    pick('mysql');
    save('claims');
    http.expectOne('/api/v2/claims/_table').flush(
      {
        error: {
          message: "SQLSTATE[HY000] [1049] Unknown database 'claims'",
        },
      },
      { status: 500, statusText: 'Error' }
    );
    fixture.detectChanges();
    const wrong = 'The server has no database with this name.';
    expect(find('service-save-failed')?.textContent).toContain(wrong);
    const hint = () =>
      (fixture.nativeElement as HTMLElement).querySelector(
        '[data-field="database"] mat-hint'
      )?.textContent;
    expect(hint()).toContain(wrong);
    page.getConfigControl('database').setValue('claims2');
    fixture.detectChanges();
    expect(hint()).toBeUndefined();
  });

  it('writes a request that names what is missing, and no password', () => {
    const copy = jest
      .spyOn(TestBed.inject(Clipboard), 'copy')
      .mockReturnValue(true);
    pick('mysql');
    page.serviceForm.patchValue({ config: { host: 'db.example.com' } });
    fixture.detectChanges();
    find('ask-someone-else')?.click();
    const text = copy.mock.calls[0][0];
    expect(text).toContain('MySQL');
    expect(text).toContain('- Database\n- Password (send it separately)');
    expect(text).not.toContain('- Host');
  });

  it('offers sample data only while there is no API', () => {
    expect(find('use-sample-data')).toBeNull();
    setup.set({ rows: [] });
    fixture.detectChanges();
    find('use-sample-data')?.click();
    expect(navigate).toHaveBeenLastCalledWith(
      ['../', 21],
      expect.objectContaining({ replaceUrl: true })
    );
  });
});
