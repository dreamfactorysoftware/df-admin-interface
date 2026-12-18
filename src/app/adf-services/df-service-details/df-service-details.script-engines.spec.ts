/**
 * Scripted services and the engines the instance runs (system/script_type,
 * which leaves out engines turned off with DF_SCRIPTING_DISABLE): creating
 * offers only available engines; a service of a turned-off engine shows its
 * script read only and can still be switched off.
 */
import { HttpErrorResponse } from '@angular/common/http';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { NEVER, Observable, of, throwError } from 'rxjs';
import { DfServiceHealthService } from 'src/app/adf-services/df-manage-services/df-service-health.service';
import { DfServiceProbeService } from 'src/app/adf-services/df-manage-services/df-service-probe.service';
import {
  APP_SERVICE_TOKEN,
  CACHE_SERVICE_TOKEN,
  LIMIT_SERVICE_TOKEN,
  SERVICES_SERVICE_TOKEN,
} from 'src/app/shared/constants/tokens';
import { DfAnalyticsService } from 'src/app/shared/services/df-analytics.service';
import { DfArtifactResolverService } from 'src/app/shared/services/df-artifact-resolver.service';
import { DfScopeService } from 'src/app/shared/services/df-scope.service';
import { DfScriptEnginesService } from 'src/app/shared/services/df-script-engines.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { DfSystemConfigDataService } from 'src/app/shared/services/df-system-config-data.service';
import { ServiceType } from 'src/app/shared/types/service';
import { mapSnakeToCamel } from 'src/app/shared/utilities/case';
import { DfServiceDetailsComponent } from './df-service-details.component';

// df-array-field and df-dynamic-field import each other, which Jest's
// CommonJS loading cannot resolve (see the other df-service-details specs).
jest.mock(
  'src/app/shared/components/df-field-array/df-array-field.component',
  () => {
    /* eslint-disable @typescript-eslint/no-var-requires */
    const core = require('@angular/core');
    const forms = require('@angular/forms');
    /* eslint-enable @typescript-eslint/no-var-requires */
    class DfArrayFieldComponent {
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
          provide: forms.NG_VALUE_ACCESSOR,
          useExisting: DfArrayFieldComponent,
          multi: true,
        },
      ],
    })(DfArrayFieldComponent);
    return { DfArrayFieldComponent };
  }
);

// Editors stand in as markers: ace needs a real browser.
jest.mock(
  'src/app/shared/components/df-ace-editor/df-ace-editor.component',
  () => {
    /* eslint-disable @typescript-eslint/no-var-requires */
    const core = require('@angular/core');
    const forms = require('@angular/forms');
    /* eslint-enable @typescript-eslint/no-var-requires */
    class DfAceEditorComponent {
      readonly = false;
      value = '';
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
    ['mode', 'readonly', 'value'].forEach(name =>
      core.Input()(DfAceEditorComponent.prototype, name)
    );
    core.Component({
      selector: 'df-ace-editor',
      standalone: true,
      template:
        '<pre class="ace-stub" [attr.data-readonly]="readonly">{{ value }}</pre>',
      providers: [
        {
          provide: forms.NG_VALUE_ACCESSOR,
          useExisting: DfAceEditorComponent,
          multi: true,
        },
      ],
    })(DfAceEditorComponent);
    return { DfAceEditorComponent };
  }
);
jest.mock(
  'src/app/shared/components/df-script-editor/df-script-editor.component',
  () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const core = require('@angular/core');
    class DfScriptEditorComponent {}
    [
      'isScript',
      'cache',
      'hideScmActions',
      'scmRepository',
      'scmReference',
      'type',
      'storageServiceId',
      'storagePath',
      'content',
    ].forEach(name => core.Input()(DfScriptEditorComponent.prototype, name));
    core.Component({
      selector: 'df-script-editor',
      standalone: true,
      template: '<div class="script-editor-stub"></div>',
    })(DfScriptEditorComponent);
    return { DfScriptEditorComponent };
  }
);
jest.mock(
  'src/app/shared/components/df-link-service/df-link-service.component',
  () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const core = require('@angular/core');
    class DfLinkServiceComponent {}
    [
      'cache',
      'cacheScope',
      'storageServiceId',
      'storagePath',
      'content',
      'storageServiceIdControl',
      'scmRepositoryControl',
      'scmReferenceControl',
    ].forEach(name => core.Input()(DfLinkServiceComponent.prototype, name));
    core.Component({
      selector: 'df-link-service',
      standalone: true,
      template: '',
    })(DfLinkServiceComponent);
    return { DfLinkServiceComponent };
  }
);

// eslint-disable-next-line @typescript-eslint/no-var-requires
const servicesEn = require('src/assets/i18n/services/en.json');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const scriptsEn = require('src/assets/i18n/scripts/en.json');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const rootEn = require('src/assets/i18n/en.json');

// The config schema df-script serves for its service types.
const scriptType = (name: string, label: string) =>
  mapSnakeToCamel({
    name,
    label,
    description: '',
    group: 'Script',
    config_schema: [
      { name: 'queued', label: 'Queued', type: 'boolean', default: false },
      { name: 'content', label: 'Content', type: 'text' },
      { name: 'storage_service_id', label: 'Storage', type: 'integer' },
      { name: 'storage_path', label: 'Path', type: 'string' },
      { name: 'scm_repository', label: 'Repository', type: 'string' },
      { name: 'scm_reference', label: 'Reference', type: 'string' },
      { name: 'cache_enabled', label: 'Cache', type: 'boolean' },
      { name: 'cache_ttl', label: 'TTL', type: 'integer', default: 0 },
    ],
  }) as unknown as ServiceType;

const SCRIPT_TYPES = [
  scriptType('nodejs', 'Node.js'),
  scriptType('php', 'PHP'),
  scriptType('python3', 'Python3'),
];

const PHP_SERVICE = {
  id: 10,
  name: 's_php',
  label: 'Marker',
  description: '',
  isActive: true,
  type: 'php',
  mutable: true,
  deletable: true,
  config: {
    serviceId: 10,
    queued: false,
    content: "echo 'marker';",
    storageServiceId: null,
    storagePath: null,
    scmRepository: null,
    scmReference: null,
    cacheEnabled: false,
    cacheTtl: 0,
  },
  serviceDocByServiceId: null,
};

const refusal = (message: string) =>
  new HttpErrorResponse({
    status: 503,
    error: { error: { code: 503, context: null, message } },
  });

// As the server answers a create (POST system/service {"resource": [...]}).
const createRefusal = (message: string) =>
  new HttpErrorResponse({
    status: 400,
    error: {
      error: {
        code: 1000,
        context: {
          error: [0],
          resource: [{ code: 503, context: null, message, status_code: 503 }],
        },
        message: 'Batch Error: Not all requested records could be created.',
        status_code: 400,
      },
    },
  });

describe('DfServiceDetailsComponent script engines', () => {
  let fixture: ComponentFixture<DfServiceDetailsComponent>;
  let component: DfServiceDetailsComponent;
  let available: jest.Mock<Observable<string[] | null>>;
  let services: {
    getAll: jest.Mock;
    update: jest.Mock;
    create: jest.Mock;
  };
  let log: jest.SpyInstance;

  beforeAll(() => {
    // The form logs on every render.
    log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterAll(() => log.mockRestore());
  afterEach(() => TestBed.resetTestingModule());

  function setup(edit: boolean, engines: string[] | null): void {
    available = jest.fn(() => of(engines));
    services = {
      getAll: jest.fn(() => of({ resource: [] })),
      update: jest.fn(() => of({})),
      create: jest.fn(() => of({ resource: [{ id: 11 }] })),
    };
    TestBed.configureTestingModule({
      imports: [
        DfServiceDetailsComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
        MatSnackBarModule,
        TranslocoTestingModule.forRoot({
          langs: {
            en: rootEn,
            'services/en': servicesEn,
            'scripts/en': scriptsEn,
          },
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
                edit ? { id: String(PHP_SERVICE.id) } : {}
              ),
              parent: null,
              data: {},
            },
            data: of({
              groups: ['Script'],
              serviceTypes: SCRIPT_TYPES,
              data: edit
                ? { ...PHP_SERVICE, config: { ...PHP_SERVICE.config } }
                : undefined,
            }),
          },
        },
        {
          provide: Router,
          useValue: {
            url: '/api-connections/api-types/scripting/10',
            navigate: jest.fn(),
          },
        },
        { provide: DfScriptEnginesService, useValue: { available } },
        {
          provide: DfScopeService,
          useValue: { matrixForService: () => NEVER },
        },
        { provide: SERVICES_SERVICE_TOKEN, useValue: services },
        { provide: LIMIT_SERVICE_TOKEN, useValue: { getAll: () => NEVER } },
        { provide: APP_SERVICE_TOKEN, useValue: { getAll: () => NEVER } },
        { provide: CACHE_SERVICE_TOKEN, useValue: { delete: jest.fn() } },
        {
          provide: DfSystemConfigDataService,
          useValue: { environment$: of({ platform: { license: 'GOLD' } }) },
        },
        {
          provide: DfAnalyticsService,
          useValue: {
            getDashboardStats: () => of({ services: { total: 3 } }),
            clearCache: jest.fn(),
          },
        },
        {
          provide: DfSnackbarService,
          useValue: {
            openSnackBar: jest.fn(),
            setSnackbarLastEle: jest.fn(),
            setPageLabel: jest.fn(),
          },
        },
        {
          provide: DfServiceHealthService,
          useValue: { getContext: () => NEVER },
        },
        { provide: DfServiceProbeService, useValue: { probe: () => NEVER } },
        {
          provide: DfArtifactResolverService,
          useValue: {
            resolveWorkingKeyAndTable: () =>
              Promise.resolve({ keys: [], sampleTable: null }),
          },
        },
      ],
    });
    fixture = TestBed.createComponent(DfServiceDetailsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const text = (testId: string): string | null =>
    el()
      .querySelector(`[data-testid="${testId}"]`)
      ?.textContent?.replace(/\s+/g, ' ')
      .trim() || null;

  describe('creating', () => {
    it('offers only the scripted service types whose engine is available', () => {
      setup(false, ['nodejs', 'python3']);
      expect(component.serviceTypes.map(t => t.name)).toEqual([
        'nodejs',
        'python3',
      ]);
      expect(text('service-engines-left-out')).toBe(
        'Script types whose engine is turned off on this instance (DF_SCRIPTING_DISABLE) are not listed.'
      );
      expect(text('service-engine-off')).toBeNull();
    });

    it('says scripted services cannot be created while scripting is off', () => {
      setup(false, []);
      expect(component.serviceTypes).toEqual([]);
      expect(text('service-engine-off')).toBe(
        'Scripting is turned off on this instance (DF_SCRIPTING_DISABLE), so scripted services cannot be created.'
      );
      expect(text('service-engines-left-out')).toBeNull();
    });

    it('offers every type when the list of engines cannot be read', () => {
      setup(false, null);
      expect(component.serviceTypes.map(t => t.name)).toEqual([
        'nodejs',
        'php',
        'python3',
      ]);
      expect(text('service-engines-left-out')).toBeNull();
      expect(text('service-engine-off')).toBeNull();
    });

    it('offers engines turned back on when the engines are read again', () => {
      setup(false, ['nodejs']);
      expect(component.serviceTypes.map(t => t.name)).toEqual(['nodejs']);
      available.mockReturnValue(of(['nodejs', 'php', 'python3']));
      component.loadScriptEngines();
      fixture.detectChanges();
      expect(component.serviceTypes.map(t => t.name)).toEqual([
        'nodejs',
        'php',
        'python3',
      ]);
      expect(component.scriptTypesLeftOut).toBe(false);
      expect(text('service-engines-left-out')).toBeNull();
    });

    it('offers the engines turned on after every engine was off', () => {
      setup(false, []);
      available.mockReturnValue(of(['php']));
      component.loadScriptEngines();
      fixture.detectChanges();
      expect(component.serviceTypes.map(t => t.name)).toEqual(['php']);
      expect(text('service-engine-off')).toBeNull();
      expect(text('service-engines-left-out')).toBe(
        'Script types whose engine is turned off on this instance (DF_SCRIPTING_DISABLE) are not listed.'
      );
    });

    it('names the engine of a refused create by its label when it is not offered', () => {
      setup(false, null);
      services.create.mockReturnValue(
        throwError(() =>
          createRefusal('Scripting with php is disabled for this instance.')
        )
      );
      available.mockReturnValue(of(['nodejs']));
      component.serviceForm.patchValue({ type: 'php', name: 'marker' });
      component.save(false, false);
      fixture.detectChanges();
      expect(component.serviceTypes.map(t => t.name)).toEqual(['nodejs']);
      expect(text('service-save-refused')).toContain(
        'Not saved: the PHP script engine is turned off'
      );
    });

    it('explains a create the server refuses', () => {
      setup(false, null);
      services.create.mockReturnValue(
        throwError(() =>
          createRefusal('Scripting with php is disabled for this instance.')
        )
      );
      component.serviceForm.patchValue({ type: 'php', name: 'marker' });
      component.save(false, false);
      fixture.detectChanges();
      expect(text('service-save-refused')).toContain(
        'Not saved: the PHP script engine is turned off on this instance (DF_SCRIPTING_DISABLE).'
      );
      expect(available).toHaveBeenCalledTimes(2);
    });
  });

  describe('editing a service whose engine is turned off', () => {
    beforeEach(() => setup(true, ['nodejs', 'python3']));

    it('says calls answer 503 and what can still be done', () => {
      expect(text('service-engine-off')).toBe(
        'The PHP script engine is turned off on this instance (DF_SCRIPTING_DISABLE), so calls to this service answer 503. Its script is shown read only and is kept as it is. You can still switch the service off, change its label and description, or delete it.'
      );
    });

    it('shows the script read only, without the script editor', () => {
      const readOnly = el().querySelector(
        '[data-testid="service-script-read-only"] .ace-stub'
      );
      expect(readOnly?.getAttribute('data-readonly')).toBe('true');
      expect(readOnly?.textContent).toBe("echo 'marker';");
      expect(el().querySelector('.script-editor-stub')).toBeNull();
    });

    it('keeps the service type shown', () => {
      expect(component.serviceForm.getRawValue().type).toBe('php');
      expect(component.serviceTypes.map(t => t.name)).toContain('php');
    });

    it('saves the service switched off without its script settings', () => {
      component.serviceForm.patchValue({ isActive: false });
      component.save(false, false);
      expect(services.update).toHaveBeenCalledTimes(1);
      const payload = services.update.mock.calls[0][1];
      expect(payload).toEqual(
        expect.objectContaining({ id: 10, type: 'php', isActive: false })
      );
      expect(payload).not.toHaveProperty('config');
      expect(payload).not.toHaveProperty('service_doc_by_service_id');
      expect(payload).not.toHaveProperty('serviceDocByServiceId');
    });
  });

  describe('editing a service whose engine is available', () => {
    beforeEach(() => setup(true, ['php']));

    it('shows the script editor and no notice', () => {
      expect(el().querySelector('.script-editor-stub')).not.toBeNull();
      expect(
        el().querySelector('[data-testid="service-script-read-only"]')
      ).toBeNull();
      expect(text('service-engine-off')).toBeNull();
    });

    it('saves the script settings', () => {
      component.save(false, false);
      const payload = services.update.mock.calls[0][1];
      expect(payload.config).toEqual(
        expect.objectContaining({ content: "echo 'marker';" })
      );
    });

    it('explains a save refused after the engine was turned off', () => {
      services.update.mockReturnValue(
        throwError(() =>
          refusal('Scripting with php is disabled for this instance.')
        )
      );
      available.mockReturnValue(of(['nodejs']));
      component.save(false, false);
      fixture.detectChanges();
      expect(text('service-save-refused')).toContain(
        'Not saved: the PHP script engine is turned off on this instance (DF_SCRIPTING_DISABLE).'
      );
      // Asked again: the page now offers the switched-off save.
      expect(available).toHaveBeenCalledTimes(2);
      expect(component.scriptEngineOff).toBe(true);
      expect(text('service-engine-off')).toContain(
        'calls to this service answer 503'
      );
    });
  });
});
