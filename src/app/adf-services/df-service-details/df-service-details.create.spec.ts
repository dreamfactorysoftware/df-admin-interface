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
import { networkIn } from 'src/app/adf-draft/line/read-network';
import { HandedOver } from 'src/app/shared/shell/doors';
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
  let data: BehaviorSubject<object>;

  let setup: WritableSignal<{ rows: object[] } | null>;

  beforeEach(() => {
    setup = signal(null);
    create = jest.fn(() => of({ resource: [{ id: 21 }] }));
    remove = jest.fn(() => of({}));
    query = new BehaviorSubject(convertToParamMap({}));
    data = new BehaviorSubject<object>({
      groups: ['Database'],
      serviceTypes: [
        databaseType('mysql', 'MySQL', '3306'),
        databaseType('pgsql', 'PostgreSQL', '5432'),
      ],
    });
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
            data,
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

  it('offers to save a saved one only after a change', () => {
    pick('mysql');
    expect(find('service-save')).not.toBeNull();
    page.edit = true;
    page.settings = true;
    fixture.detectChanges();
    expect(find('service-save')).toBeNull();
    page.serviceForm.markAsDirty();
    fixture.detectChanges();
    expect(find('service-save')).not.toBeNull();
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

  it('lets a typed name take the place of the pasted one', async () => {
    paste('service-type-search', 'postgresql://reader@db.example.com/claims');
    fixture.detectChanges();
    const name = (
      fixture.nativeElement as HTMLElement
    ).querySelector<HTMLInputElement>('[formControlName="name"]')!;
    const press = async () => {
      name.setSelectionRange(6, 6);
      name.click();
      await new Promise(done => setTimeout(done));
      return name.value.slice(name.selectionStart!, name.selectionEnd!);
    };
    expect(await press()).toBe('claims');
    // Whoever wants to change a part of it presses again.
    expect(await press()).toBe('');
  });

  describe('a connection in the field for the name', () => {
    const name = () => find('service-name') as HTMLInputElement;
    const values = () => page.serviceForm.getRawValue();

    it('goes into its fields, and a plain name is left', () => {
      pick('mysql');
      const event = paste(
        'service-name',
        'mysql://app:Winter-88@db.example.com:3307/claims'
      );
      expect(event.defaultPrevented).toBe(true);
      expect(values().name).toBe('claims');
      expect(name().value).toBe('claims');
      expect(values().config).toMatchObject({
        host: 'db.example.com',
        port: 3307,
        database: 'claims',
        password: 'Winter-88',
      });
      expect(find('service-name-connection')).toBeTruthy();
      expect(fixture.nativeElement.textContent).not.toContain('Winter-88');
      expect(page.apiPath).toMatch(/\/claims$/);
    });

    it('is read however it gets there, and keeps a name that was typed', () => {
      pick('mysql');
      page.getControl('name').setValue('Health');
      const text =
        'Health host=db.example.com password=Winter-88 dbname=claims';
      name().value = text;
      name().dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(values().name).toBe('Health');
      expect(values().config.password).toBe('Winter-88');
      expect(page.apiPath).not.toContain('inter');
    });

    it('leaves out a password that belongs to no connection', () => {
      pick('mysql');
      paste('service-name', 'password: Winter-88');
      expect(values().name).toBe('');
      expect(values().config.password).toBeFalsy();
      expect(find('service-name-secret')).toBeTruthy();
      // A plain name is a name.
      const event = paste('service-name', 'Password policies');
      expect(event.defaultPrevented).toBe(false);
    });

    it('is never sent as a name, also when it was typed letter by letter', () => {
      pick('mysql');
      const typed = 'password=Winter-88';
      for (let i = 1; i <= typed.length; i++) {
        name().value = typed.slice(0, i);
        name().dispatchEvent(new Event('input'));
      }
      page.serviceForm.patchValue({
        config: { host: 'db.example.com', database: 'claims' },
      });
      find('service-save')?.click();
      fixture.detectChanges();
      expect(create).not.toHaveBeenCalled();
      expect(values().name).toBe('');
      expect(find('service-name-secret')).toBeTruthy();
    });

    it('does not change the connection of an API that is there', () => {
      pick('mysql');
      page.edit = true;
      page.getControl('name').setValue('claims');
      page.getConfigControl('host').setValue('db.example.com');
      paste('service-name', 'mysql://app:Winter-88@other.example.com/x');
      expect(values().name).toBe('claims');
      expect(values().config.host).toBe('db.example.com');
      expect(find('service-name-secret')).toBeTruthy();
    });
  });

  it('asks for the type when the pasted text does not tell', () => {
    paste('service-type-search', 'host=db.example.com dbname=claims');
    expect(choosing()).toBe(true);
    pick('mysql');
    expect(page.getConfigControl('host').value).toBe('db.example.com');
  });

  it('begins with what another page understood of a text', () => {
    TestBed.inject(HandedOver).give('connection', {
      engine: 'pgsql',
      values: { host: 'claimsdb', database: 'claims', password: 's3cret' },
    });
    query.next(convertToParamMap({ type: 'pgsql' }));
    fixture.detectChanges();
    expect(choosing()).toBe(false);
    expect(page.type).toBe('pgsql');
    expect(page.serviceForm.getRawValue().config).toMatchObject({
      host: 'claimsdb',
      database: 'claims',
      password: 's3cret',
    });
    // Taken once: another form begins empty.
    expect(TestBed.inject(HandedOver).take('connection')).toBeNull();
  });

  describe('with another server from the line', () => {
    const field = (name: string) => ({ name, label: name, type: 'string' });
    const open = (text: string, type: string) => {
      query.next(convertToParamMap({ type }));
      TestBed.inject(HandedOver).give('network', networkIn(text)!);
      data.next({
        groups: ['Remote Service'],
        serviceTypes: [
          {
            name: 'rws',
            label: 'HTTP Service',
            group: 'Remote Service',
            configSchema: [field('base_url')],
          },
          {
            name: 'soap',
            label: 'SOAP Service',
            group: 'Remote Service',
            configSchema: [field('wsdl')],
          },
        ],
      });
      fixture.detectChanges();
      return page.serviceForm.getRawValue();
    };

    it.each([
      [
        'curl https://api.weather.example.com/v1/now',
        'rws',
        'weather',
        { baseUrl: 'https://api.weather.example.com/v1/now' },
      ],
      [
        'https://pets.example.com/v2/openapi.json',
        'rws',
        'pets',
        { baseUrl: 'https://pets.example.com/v2' },
      ],
      [
        'https://rates.example.com/r.asmx?wsdl',
        'soap',
        'rates',
        { wsdl: 'https://rates.example.com/r.asmx?wsdl' },
      ],
    ])('fills in %s', (text, type, name, config) => {
      expect(open(text, type)).toMatchObject({ name, config });
      expect(create).not.toHaveBeenCalled();
      expect(TestBed.inject(HandedOver).take('network')).toBeNull();
    });
  });

  it('covers a password in a pasted text that it cannot read', () => {
    pick('pgsql');
    find('connection-paste')?.click();
    fixture.detectChanges();
    const field = find('connection-paste-input') as HTMLInputElement;
    field.value = 'the password is s3cret';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(field.value).toBe('the password is ••••••••');
    field.value += ', host claimsdb, database claims';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(page.serviceForm.getRawValue().config).toMatchObject({
      host: 'claimsdb',
      password: 's3cret',
    });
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
    fixture.detectChanges();
    // It is read before it is copied.
    const text = find('ask-text')?.textContent ?? '';
    expect(copy).not.toHaveBeenCalled();
    find('ask-copy')?.click();
    expect(copy).toHaveBeenCalledWith(text);
    expect(text).toContain('MySQL');
    expect(text).toContain('- Database\n- Password (send it separately)');
    expect(text).not.toContain('- Host');
  });

  it('does not ask for a name before somebody typed or saved', () => {
    pick('mysql');
    const name = page.serviceForm.controls['name'];
    name.markAsTouched();
    fixture.detectChanges();
    const wrong = () =>
      (fixture.nativeElement as HTMLElement).querySelector(
        '.mat-form-field-invalid [formControlName="name"]'
      );
    expect(wrong()).toBeNull();
    name.markAsDirty();
    fixture.detectChanges();
    expect(wrong()).not.toBeNull();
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

  const fail = (message: string, status = 500) => {
    http.expectOne('/api/v2/claims/_table').flush(
      { error: { message } },
      {
        status,
        statusText: 'Error',
        headers: { 'X-DreamFactory-Trace-Id': 'abc-1' },
      }
    );
    fixture.detectChanges();
  };

  it('shows how to install a missing driver in place of the fields', () => {
    const lacks = {
      ...databaseType('pgsql', 'PostgreSQL', '5432'),
      driver: { loaded: false, needs: 'pdo_pgsql' },
    };
    data.next({ groups: ['Database'], serviceTypes: [lacks] });
    fixture.detectChanges();
    if (choosing()) pick('pgsql');
    expect(find('driver-missing')).not.toBeNull();
    expect(find('service-save')).toBeNull();
    page.onDriver({ loaded: true, needs: 'pdo_pgsql' });
    fixture.detectChanges();
    expect(find('driver-missing')).toBeNull();
    expect(find('service-save')).not.toBeNull();
  });

  it('takes a certificate as it is only when asked, for this one', () => {
    const type = databaseType('pgsql', 'PostgreSQL', '5432');
    type.configSchema = [
      ...type.configSchema,
      { name: 'sslmode', label: 'SSL mode', type: 'string' },
    ] as ServiceType['configSchema'];
    data.next({
      groups: ['Database'],
      serviceTypes: [type, databaseType('mysql', 'MySQL', '3306')],
    });
    fixture.detectChanges();
    if (choosing()) pick('pgsql');
    save('claims');
    expect(create.mock.calls[0][0].resource[0].config.sslmode).toBeFalsy();
    fail('root certificate file "/root/.postgresql/root.crt" does not exist');
    expect(remove).toHaveBeenCalledTimes(1);
    expect(find('trust-means')?.textContent).toContain('stays encrypted');
    find('trust-certificate')?.click();
    fixture.detectChanges();
    expect(create.mock.calls[1][0].resource[0].config.sslmode).toBe('require');
    http.expectOne('/api/v2/claims/_table').flush({ resource: [] });
    expectOpened();
  });

  it('brings the reason into view where no field is to blame', () => {
    jest.useFakeTimers();
    const seen = (Element.prototype.scrollIntoView = jest.fn());
    pick('mysql');
    save('claims');
    fail('SQLSTATE[HY000]: Odd answer');
    jest.runOnlyPendingTimers();
    expect(seen.mock.contexts[0]).toBe(find('service-save-failed'));
    http.match(() => true);
    jest.useRealTimers();
  });

  it('quotes the server where the cause is not a known one', () => {
    pick('mysql');
    save('claims');
    fail('SQLSTATE[HY000]: Odd answer\nand a second line');
    expect(find('connection-said')?.textContent).toContain('Odd answer');
    expect(find('connection-said')?.textContent).not.toContain('second line');
    const log = http.expectOne(r => r.params.get('view') === 'log');
    expect(log.request.params.get('trace_id')).toBe('abc-1');
  });
});
