import { ComponentFixture, TestBed } from '@angular/core/testing';

import { DfRolesAccessComponent } from './df-roles-access.component';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { TranslocoService, provideTransloco } from '@ngneat/transloco';
import { TranslocoHttpLoader } from 'src/transloco-loader';
import { of } from 'rxjs';
import { ActivatedRoute } from '@angular/router';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import {
  FormArray,
  FormControl,
  FormGroup,
  FormGroupDirective,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { EventEmitter } from '@angular/core';
import { DfApiLookupService } from 'src/app/shared/components/df-scope-map/api-lookup.service';
import { accessGroup, filterGroup, maskToBits } from './access-row';
import { PathSearchPipe } from './path-search.pipe';

// The role details page owns the role form. It passes the serviceAccess
// FormArray, the row visibility flags and the form itself to this component
// as inputs. The row below has the shape the role details page builds for a
// saved access entry.
const buildRootForm = () =>
  new FormGroup({
    serviceAccess: new FormArray([
      new FormGroup({
        service: new FormControl<number | null>(5, [Validators.required]),
        component: new FormControl('_schema/'),
        access: new FormControl([1], [Validators.required]),
        requester: new FormControl([1]),
        advancedFilters: new FormArray([]),
        id: new FormControl(12),
      }),
    ]),
  });
let rootForm = buildRootForm();

const setInputs = (component: DfRolesAccessComponent) => {
  component.roleForm = rootForm;
  component.formArray = rootForm.controls.serviceAccess;
  component.visible = rootForm.controls.serviceAccess.controls.map(() => true);
};

const mockData = [
  {
    id: 11,
    roleId: 4,
    serviceId: 3,
    component: 'AddressBookForAngularJS/',
    verbMask: 31,
    requestorMask: 2,
    filters: [],
    filterOp: 'AND',
  },
  {
    id: 12,
    roleId: 4,
    serviceId: 5,
    component: '_schema/',
    verbIask: 1,
    requestorMask: 1,
    filters: [],
    filterOp: 'AND',
  },
];

class MockFormGroupDirective {
  get control() {
    return rootForm;
  }
  ngSubmit = new EventEmitter();
}

describe('DfRolesAccessComponent', () => {
  let component: DfRolesAccessComponent;
  let fixture: ComponentFixture<DfRolesAccessComponent>;
  let activatedRouteMock: any;

  beforeEach(() => {
    rootForm = buildRootForm();
    activatedRouteMock = [
      {
        id: 2,
        name: 'api_docs',
        label: 'Live API Docs',
        description: 'API documenting and testing service.',
        is_active: true,
        type: 'swagger',
        mutable: false,
        deletable: false,
        config: [],
      },
      {
        id: 5,
        name: 'db',
        label: 'Local SQL Database',
        description: 'Service for accessing local SQLite database.',
        is_active: true,
        type: 'sqlite',
        mutable: true,
        deletable: true,
        config: {
          service_id: 5,
          options: null,
          attributes: null,
          statements: null,
          database: 'db.sqlite',
          cache_enabled: false,
          cache_ttl: 0,
          allow_upsert: false,
          max_records: false,
        },
      },
      {
        id: 6,
        name: 'email',
        label: 'Local Email Service',
        description:
          'Email service used for sending user invites and/or password reset confirmation.',
        is_active: true,
        type: 'local_email',
        mutable: true,
        deletable: true,
        config: {
          parameters: [],
        },
      },
    ];

    TestBed.configureTestingModule({
      imports: [
        DfRolesAccessComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
        ReactiveFormsModule,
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
              data: {
                roleServiceAccessByRoleId: mockData,
              },
              services: { resource: activatedRouteMock },
            }),
          },
        },
        { provide: FormGroupDirective, useClass: MockFormGroupDirective },
      ],
    });
    fixture = TestBed.createComponent(DfRolesAccessComponent);
    component = fixture.componentInstance;
    setInputs(component);
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should add a new row', () => {
    expect(component.formArray.length).toBe(1);
    component.add();
    expect(component.formArray.length).toBe(2);
  });

  const pathsOf = (...paths: string[]) => {
    const read = jest
      .spyOn(TestBed.inject(DfApiLookupService), 'paths')
      .mockReturnValue(of(paths));
    read.mockClear();
    return read;
  };
  const choose = (row: (typeof component.rows)[number], service: number) => {
    row.form.get('service')?.setValue(service);
    component.onServiceChange(row);
  };

  it('does not ask the email service for paths', () => {
    const read = pathsOf('');
    const [row] = component.rows;
    choose(row, 6);
    expect(read).not.toHaveBeenCalled();
    expect(row.paths).toEqual(['*']);
  });

  it('asks for the paths of a service once, however many rows use it', () => {
    const read = pathsOf('', '*', '_table/loan/');
    component.add();
    choose(component.rows[1], 5);
    component.rows.forEach(row => component.listPaths(row));
    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith('db');
  });

  it('keeps showing a saved path the service does not list', () => {
    pathsOf('', '*');
    const [row] = component.rows;
    expect(row.paths).toEqual(['_schema/']);
    component.listPaths(row);
    expect(row.paths).toEqual(['_schema/', '', '*']);
  });

  it('shows the number of an API that is not in the list', () => {
    const read = pathsOf('', '*');
    component.visible.push(true);
    component.formArray.push(accessGroup({ serviceId: 77, component: '*' }));
    fixture.detectChanges();
    const row = component.rows[1];
    expect(row.services).toMatchObject([{ id: 77, name: '#77' }]);
    component.listServices(row);
    expect(row.services.map(({ id }) => id)).toContain(77);
    expect(component.rows[0].services.map(({ id }) => id)).not.toContain(77);
    // Its paths are not known, which is not "everything".
    component.listPaths(row);
    expect(read).not.toHaveBeenCalled();
    expect(component.failed.has(77)).toBe(true);
    // Another one can be chosen in its place.
    choose(row, 5);
    component.listServices(row);
    expect(row.services.map(({ id }) => id)).not.toContain(77);
  });

  it('starts a new row empty, reading only', () => {
    component.add();
    expect(component.rows[1].form.value).toMatchObject({
      service: null,
      component: null,
      access: [1],
      requester: [1],
    });
    expect(rootForm.valid).toBe(false);
  });

  it.each(['_schema/', '*'])(
    'asks for a path again when the service changes from %s',
    path => {
      pathsOf('', '*');
      const [row] = component.rows;
      row.form.get('component')?.setValue(path);
      choose(row, 2);
      expect(row.form.get('component')?.value).toBeNull();
    }
  );

  it('says when a wider row makes one pointless', () => {
    component.add();
    component.rows[0].form.get('component')?.setValue('_table/loan/*');
    component.rows[1].form.patchValue({ service: 5, component: '_table/*' });
    expect(component.rows.map(row => row.pointless)).toEqual([
      '_table/*',
      null,
    ]);
    component.rows[0].form.get('access')?.setValue([1, 2]);
    expect(component.rows[0].pointless).toBeNull();
  });

  it('shows rows that were added elsewhere', () => {
    component.visible.push(true);
    component.formArray.push(accessGroup({ serviceId: 2, component: '*' }));
    expect(component.rows).toHaveLength(2);
    expect(component.rows[1].paths).toEqual(['*']);
  });

  it('drops an unsaved row and hides a saved one', () => {
    component.add();
    component.remove(component.rows[1]);
    expect(component.formArray.length).toBe(1);
    expect(component.visible).toEqual([true]);

    component.remove(component.rows[0]);
    expect(component.rows).toEqual([]);
    expect(component.visible).toEqual([false]);
    // Still in the form, so that saving can name the removed record.
    expect(rootForm.getRawValue().serviceAccess[0].id).toBe(12);
    expect(rootForm.invalid).toBe(false);
  });

  it('moves on when the row with the focus is removed', async () => {
    document.body.appendChild(fixture.nativeElement);
    const settle = () => new Promise(done => setTimeout(done));
    component.add();
    fixture.detectChanges();
    const buttons = () =>
      fixture.nativeElement.querySelectorAll('td.remove button');
    component.remove(component.rows[1]);
    fixture.detectChanges();
    await settle();
    expect(document.activeElement).toBe(buttons()[0]);

    component.remove(component.rows[0]);
    fixture.detectChanges();
    await settle();
    expect(document.activeElement).toBe(
      fixture.nativeElement.querySelector('[data-testid="role-access-add"]')
    );
    fixture.nativeElement.remove();
  });

  it('joins every filter of a row the same way', () => {
    const [row] = component.rows;
    component.toggleFilters(row);
    component.addFilter(row);
    component.joinFilters(row, 'OR');
    component.addFilter(row);
    expect(component.filters(row).value.map((f: any) => f.filterOp)).toEqual([
      'OR',
      'OR',
      'OR',
    ]);
  });
});

describe('access row', () => {
  it('reads verb and requester masks', () => {
    expect(maskToBits(1)).toEqual([1]);
    expect(maskToBits(3)).toEqual([1, 2]);
    expect(maskToBits(31)).toEqual([1, 2, 4, 8, 16]);
    expect(maskToBits(0)).toEqual([]);
  });

  it('accepts the service root as a path', () => {
    expect(accessGroup({ serviceId: 5, component: '' }).valid).toBe(true);
    expect(accessGroup({ serviceId: 5 }).valid).toBe(false);
    // The server returns the empty path of a saved row as null.
    const saved = accessGroup({ id: 1, serviceId: 5, component: null });
    expect(saved.value.component).toBe('');
    expect(saved.valid).toBe(true);
  });

  it('needs a filter value only where the operator compares with one', () => {
    expect(filterGroup({ name: 'state', operator: '=' }).valid).toBe(false);
    expect(filterGroup({ name: 'state', operator: 'is null' }).valid).toBe(
      true
    );
  });

  it('reads the saved join word in any case', () => {
    const row = accessGroup({
      filters: [{ name: 'a', operator: '=', value: '1' }],
      filterOp: 'or',
    });
    expect(row.value.advancedFilters[0].filterOp).toBe('OR');
  });
});

describe('path search', () => {
  const paths = ['', '*', '_table/', '_table/*', '_table/loan/'];
  const search = (query: string, type = '') =>
    new PathSearchPipe().transform(paths, query, type, {
      '': 'the root only',
      '*': 'everything',
    });

  it('keeps the wildcards beside a match', () => {
    expect(search('')).toEqual(paths);
    expect(search('loan')).toEqual(['', '*', '_table/loan/']);
    expect(search('loan', '_table/')).toEqual(paths.slice(2));
  });

  it('puts the table with this very name first', () => {
    const found = new PathSearchPipe().transform(
      ['', '_table/loan_log/*', '_table/loan/*', '_schema/loan/'],
      'loan',
      '',
      {}
    );
    expect(found).toEqual([
      '',
      '_table/loan/*',
      '_schema/loan/',
      '_table/loan_log/*',
    ]);
  });

  it('finds the wildcards by the text they show', () => {
    expect(search('root')).toEqual(['', '*']);
    expect(search('EVERY')).toEqual(['', '*']);
  });

  it('offers nothing when nothing matches', () => {
    expect(search('zzzz')).toEqual([]);
    expect(search('zzzz', '_table/')).toEqual([]);
  });
});
