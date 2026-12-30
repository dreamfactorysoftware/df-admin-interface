import { ComponentFixture, TestBed } from '@angular/core/testing';

import { DfApiDocsComponent } from './df-api-docs.component';
import { absolutizeServers } from './spec-for-key';
import { createTestBedConfig } from 'src/app/shared/utilities/testbed-config';
import { mockApiDocsData } from './test-utilities/df-api-docs.mock';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ActivatedRoute } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';
import { DfServerAddressService } from 'src/app/shared/access/df-server-address.service';

const snackBarStub = {
  provide: MatSnackBar,
  useValue: {
    open: jest.fn(),
    openFromComponent: jest.fn(),
    dismiss: jest.fn(),
  },
};

describe('DfApiDocsComponent', () => {
  let component: DfApiDocsComponent;
  let fixture: ComponentFixture<DfApiDocsComponent>;
  let queryParams: BehaviorSubject<Record<string, string>>;

  beforeEach(() => {
    queryParams = new BehaviorSubject<Record<string, string>>({});
    TestBed.configureTestingModule({
      ...createTestBedConfig(
        DfApiDocsComponent,
        // The component injects MatSnackBar directly; without a provider every
        // test fails at createComponent with a NullInjectorError, before it
        // reaches its assertion.
        [
          snackBarStub,
          {
            provide: ActivatedRoute,
            useValue: {
              data: of({ data: mockApiDocsData }),
              queryParams,
              snapshot: { params: { name: 'db' } },
            },
          },
        ],
        {
          data: {
            ...mockApiDocsData,
          },
        },
        [],
        // ngOnInit reads the service name off the route snapshot; without it
        // the component throws before the fixture is usable.
        { name: 'db' }
      ),
      // The swagger-ui host this component renders into throws while jsdom
      // tears the fixture down, which fails otherwise-passing tests during
      // cleanup rather than in their own body.
      teardown: { destroyAfterEach: false },
    });

    fixture = TestBed.createComponent(DfApiDocsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  describe('path token pickers', () => {
    const tableToken = {
      token: 'table_name',
      kind: 'table' as const,
      labelKey: 'apiDocs.token.table',
    };
    const freeToken = {
      token: 'id',
      kind: 'text' as const,
      labelKey: null,
    };

    it('keeps the picker while the lookup is still in flight', () => {
      component.tokenOptions = {};

      expect(component.usePicker(tableToken)).toBe(true);
    });

    it('keeps the picker once options arrive', () => {
      component.tokenOptions = { table_name: ['customers', 'orders'] };

      expect(component.usePicker(tableToken)).toBe(true);
    });

    it('falls back to typing when nothing can be enumerated', () => {
      // Empty covers both an honestly empty list (a service with no stored
      // procedures) and a failed lookup, which the loaders swallow into [].
      component.tokenOptions = { table_name: [] };

      expect(component.usePicker(tableToken)).toBe(false);
    });

    it('never renders a picker for a free-text token', () => {
      component.tokenOptions = { id: ['1', '2'] };

      expect(component.usePicker(freeToken)).toBe(false);
    });
  });

  it('opens on the records of a table and prepares reads only', () => {
    component.apiDocJson = {
      info: { title: 't', group: 'Database' },
      paths: {
        '/': { get: {} },
        '/_table/{table_name}': {
          parameters: [{ name: 'table_name', in: 'path', required: true }],
          get: { parameters: [{ name: 'limit', in: 'query' }] },
          delete: {},
        },
      },
    } as unknown as typeof component.apiDocJson;
    component['buildOperations']();

    expect(component.selectedOp?.id).toBe('GET /_table/{table_name}');
    expect(component.selectedOp?.parameters.map(p => p.name)).toEqual([
      'table_name',
      'limit',
    ]);

    const token = component.pathTokens[0];
    component['setOptions'](token, ['order items', 'users']);
    expect(component.effectivePath).toBe('/_table/order%20items');

    // The table stays chosen, and so does what is known of it.
    const schema = jest.spyOn(component as never, 'loadTableSchema' as never);
    component.selectOperation(component.selectedOp as never);
    expect(schema).toHaveBeenCalledWith('order items');

    const remove = component.groups[0].operations.find(
      op => op.method === 'DELETE'
    );
    component.selectOperation(remove as NonNullable<typeof remove>);
    component['setOptions'](component.pathTokens[0], ['order items']);
    expect(component.effectivePath).toBe('/_table/{table_name}');
  });

  it('lists rows first, then procedures, the schema and the root', () => {
    const get = { get: {} };
    component.apiDocJson = {
      info: { title: 't', group: 'Database' },
      paths: {
        '/': get,
        '/_schema': get,
        '/_func': get,
        '/_table': get,
        '/_proc': get,
        '/other': get,
      },
    } as unknown as typeof component.apiDocJson;
    component['buildOperations']();
    expect(component.groups.map(group => group.tag)).toEqual([
      '_table',
      '_proc',
      '_func',
      '_schema',
      'other',
      '/',
    ]);
  });

  it('starts on a table that a key can read', () => {
    const rows = [
      {
        service: 'db',
        component: '_table/orders',
        verbMask: 1,
        requestorMask: 1,
      },
    ];
    const pick = (keys: unknown[]) =>
      component['keyedTable'](['customers', 'orders'], keys as never);
    expect(pick([{ rows }])).toBe('orders');
    expect(pick([])).toBeUndefined();
  });

  it('exposes an absolute service base url for the try-it console', () => {
    expect(component.serviceBaseUrl).toBe(
      `${window.location.origin}/api/v2/db`
    );
  });

  it('saves the file when the address asks for it', () => {
    jest.useFakeTimers();
    jest
      .spyOn(TestBed.inject(DfServerAddressService), 'load')
      .mockReturnValue(of(null));
    const save = jest
      .spyOn(component, 'downloadApiDoc')
      .mockImplementation(() => undefined);
    queryParams.next({ other: '1' });
    jest.runAllTimers();
    expect(save).not.toHaveBeenCalled();
    queryParams.next({ download: '1' });
    jest.runAllTimers();
    expect(save).toHaveBeenCalledTimes(1);
    jest.useRealTimers();
  });

  it('keeps two actions of a database in sight and the others in a menu', () => {
    const q = (id: string) =>
      document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    jest.spyOn(component, 'isDatabase', 'get').mockReturnValue(true);
    fixture.detectChanges();
    expect(q('docs-download')).toBeTruthy();
    expect(q('docs-rows')).toBeTruthy();
    expect(q('docs-raw-spec')).toBeNull();
    q('docs-more')!.click();
    fixture.detectChanges();
    const toggle = jest.spyOn(component, 'toggleAdvanced').mockReturnValue();
    q('docs-raw-spec')!.click();
    expect(toggle).toHaveBeenCalled();
  });

  it('should download the api doc when the download button is clicked', () => {
    global.URL.createObjectURL = jest.fn(blob => 'urltest');
    global.URL.revokeObjectURL = jest.fn(url => 'urltest');

    // Mock HTMLAnchorElement here as a spy object
    const spyObj = {
      click: jest.fn(),
    };

    const createAnchorElementSpy = jest
      .spyOn(document, 'createElement')
      .mockImplementation(() => {
        return spyObj as any;
      });

    jest
      .spyOn(TestBed.inject(DfServerAddressService), 'load')
      .mockReturnValue(of(null));
    component.downloadApiDoc();

    expect(createAnchorElementSpy).toHaveBeenCalledWith('a');
    expect(spyObj.click).toHaveBeenCalled();
  });
});

describe('absolutizeServers', () => {
  it('prefixes relative server urls with the page origin and leaves the rest', () => {
    const spec: any = {
      info: { title: 't', group: 'g' },
      paths: {},
      servers: [{ url: '/api/v2/db' }, { url: 'https://other.example/api' }],
    };
    const out = absolutizeServers(spec);
    expect(out['servers']).toEqual([
      { url: `${window.location.origin}/api/v2/db` },
      { url: 'https://other.example/api' },
    ]);
    // input spec (what gets downloaded) is untouched
    expect(spec.servers[0].url).toBe('/api/v2/db');
    expect(
      absolutizeServers({ info: {}, paths: {} } as any)['servers']
    ).toBeUndefined();
  });
});
