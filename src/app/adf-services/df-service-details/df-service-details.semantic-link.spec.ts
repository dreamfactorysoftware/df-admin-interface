import { NO_ERRORS_SCHEMA, signal } from '@angular/core';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { BehaviorSubject, NEVER, of } from 'rxjs';
import { SemanticAvailabilityService } from 'src/app/adf-semantic-catalog/semantic-availability.service';
import { DfServiceHealthService } from 'src/app/adf-services/df-manage-services/df-service-health.service';
import { DfServiceProbeService } from 'src/app/adf-services/df-manage-services/df-service-probe.service';
import {
  APP_SERVICE_TOKEN,
  CACHE_SERVICE_TOKEN,
  LIMIT_SERVICE_TOKEN,
  SERVICES_SERVICE_TOKEN,
} from 'src/app/shared/constants/tokens';
import { DfAnalyticsService } from 'src/app/shared/services/df-analytics.service';
import { DfScopeService } from 'src/app/shared/services/df-scope.service';
import { DfSystemConfigDataService } from 'src/app/shared/services/df-system-config-data.service';
import { DfSetupService } from 'src/app/shared/setup/df-setup.service';
import { ServiceType } from 'src/app/shared/types/service';
import { mapSnakeToCamel } from 'src/app/shared/utilities/case';
import { DfLiveDataComponent } from 'src/app/shared/live/df-live-data.component';
import { DfApiHubComponent } from '../df-api-hub/df-api-hub.component';
import { DfServiceDetailsComponent } from './df-service-details.component';

// Same stand-in as df-service-details.backend-auth.spec.ts: df-array-field
// and df-dynamic-field import each other, which Jest's CommonJS loading
// cannot resolve.
jest.mock(
  'src/app/shared/components/df-field-array/df-array-field.component',
  () => {
    /* eslint-disable @typescript-eslint/no-var-requires */
    const core = require('@angular/core');
    const forms = require('@angular/forms');
    /* eslint-enable @typescript-eslint/no-var-requires */
    class DfArrayFieldComponent {
      schema: unknown;
      writeValue(): void {
        return;
      }
      registerOnChange(): void {
        return;
      }
      registerOnTouched(): void {
        return;
      }
    }
    core.Input()(DfArrayFieldComponent.prototype, 'schema');
    core.Component({
      selector: 'df-array-field',
      standalone: true,
      template: '',
      providers: [
        {
          provide: DfSetupService,
          useValue: { state: signal(null), hidden: signal(false) },
        },
        {
          provide: forms.NG_VALUE_ACCESSOR,
          useExisting: DfArrayFieldComponent,
          multi: true,
        },
      ],
    })(DfArrayFieldComponent);
    return { DfArrayFieldComponent };
  }
);

// eslint-disable-next-line @typescript-eslint/no-var-requires
const servicesEn = require('src/assets/i18n/services/en.json');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const rootEn = require('src/assets/i18n/en.json');

const MYSQL_TYPE = mapSnakeToCamel({
  name: 'mysql',
  label: 'MySQL',
  description: '',
  group: 'Database',
  // An empty schema would put up the paywall instead of the form.
  config_schema: [
    {
      name: 'host',
      label: 'Host',
      type: 'string',
      required: false,
      allow_null: false,
    },
  ],
}) as unknown as ServiceType;

const SERVICE = {
  id: 10,
  name: 'clinic',
  label: 'Clinic',
  description: '',
  isActive: true,
  type: 'mysql',
  mutable: true,
  deletable: true,
  config: {},
  serviceDocByServiceId: null,
};

/** The way from a database service to its semantic catalog. */
describe('DfServiceDetailsComponent semantic catalog link', () => {
  let fixture: ComponentFixture<DfServiceDetailsComponent>;
  let available$: BehaviorSubject<boolean>;

  beforeEach(() => {
    available$ = new BehaviorSubject(true);
  });

  async function create(group: string, saved: boolean): Promise<void> {
    const crud = { getAll: jest.fn(() => of({ resource: [] })) };
    await TestBed.configureTestingModule({
      imports: [
        DfServiceDetailsComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
        MatSnackBarModule,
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
            snapshot: {
              paramMap: convertToParamMap(
                saved ? { id: String(SERVICE.id) } : {}
              ),
              parent: null,
              data: {},
            },
            queryParamMap: of(convertToParamMap({})),
            data: of({
              groups: [group],
              serviceTypes: [MYSQL_TYPE],
              data: saved ? SERVICE : undefined,
            }),
          },
        },
        { provide: SemanticAvailabilityService, useValue: { available$ } },
        {
          provide: DfScopeService,
          useValue: { matrixForService: () => NEVER },
        },
        { provide: SERVICES_SERVICE_TOKEN, useValue: crud },
        { provide: LIMIT_SERVICE_TOKEN, useValue: { getAll: () => NEVER } },
        { provide: APP_SERVICE_TOKEN, useValue: crud },
        { provide: CACHE_SERVICE_TOKEN, useValue: { delete: jest.fn() } },
        {
          provide: DfSystemConfigDataService,
          useValue: { environment$: of({ platform: { license: 'GOLD' } }) },
        },
        {
          provide: DfAnalyticsService,
          useValue: { clearCache: jest.fn() },
        },
        {
          provide: DfServiceHealthService,
          useValue: { getContext: () => NEVER },
        },
        {
          provide: DfServiceProbeService,
          useValue: { probe: () => NEVER, refresh: jest.fn() },
        },
      ],
    })
      // Its rows are not under test.
      .overrideComponent(DfApiHubComponent, {
        remove: { imports: [DfLiveDataComponent] },
        add: { schemas: [NO_ERRORS_SCHEMA] },
      })
      .compileComponents();
    fixture = TestBed.createComponent(DfServiceDetailsComponent);
    fixture.detectChanges();
  }

  const link = () =>
    (fixture.nativeElement as HTMLElement).querySelector<HTMLAnchorElement>(
      'a[data-testid="semantic-jump"]'
    );

  it('leads from a saved database service to its catalog', async () => {
    await create('Database', true);
    expect(link()?.textContent?.trim()).toBe('Semantic catalog');
    expect(link()?.getAttribute('href')).toBe('/ai/semantic-catalog/clinic');
  });

  it('is not there when this user cannot open the catalog', async () => {
    available$.next(false);
    await create('Database', true);
    expect(link()).toBeNull();
  });

  it('is not there while a database service is being created', async () => {
    await create('Database', false);
    expect(link()).toBeNull();
  });

  it('is not there on other kinds of service', async () => {
    await create('File', true);
    expect(link()).toBeNull();
  });
});
