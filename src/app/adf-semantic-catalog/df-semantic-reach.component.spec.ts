import { HttpClientTestingModule } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { TableReadersService } from 'src/app/adf-data-explorer/services/table-readers.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { DfSemanticReachComponent } from './df-semantic-reach.component';
import { SemanticEntry, SemanticMcpServer } from './semantic-catalog';
import { SemanticCatalogApiService } from './semantic-catalog-api.service';
import { translocoEn } from './semantic-i18n.testing';

const role = (id: number, component = '_table/*') => ({
  id,
  name: `role ${id}`,
  active: true,
  rows: [
    {
      service: 'crm',
      component,
      verbMask: 1,
      requestorMask: 3,
      filtered: false,
    },
  ],
});
const key = (id: number, name: string, roleId: number) => ({
  id,
  name,
  roleId,
  active: true,
});

function show(
  keys: object[],
  entry: object = { kind: 'note', definition: { service_wide: true } }
) {
  const api = { allowSpec: jest.fn(() => of(null)) };
  const sources = {
    roles: [role(7), role(8), role(9, '_table/branch/*')],
    keys,
    people: [],
    servers: [
      {
        id: 1,
        name: 'mcp',
        label: 'Agent',
        exposes: null,
        asksRole: false,
        takesKeys: true,
      },
    ],
  };
  TestBed.configureTestingModule({
    imports: [
      DfSemanticReachComponent,
      HttpClientTestingModule,
      TranslocoTestingModule.forRoot(translocoEn),
    ],
    providers: [
      { provide: SemanticCatalogApiService, useValue: api },
      {
        provide: TableReadersService,
        useValue: { sources: () => of(sources) },
      },
      { provide: DfSnackbarService, useValue: {} },
    ],
  });
  const fixture = TestBed.createComponent(DfSemanticReachComponent);
  fixture.componentRef.setInput('service', 'crm');
  fixture.componentRef.setInput('servers', [
    { id: 1, label: 'Agent', semanticCatalog: true } as SemanticMcpServer,
  ]);
  fixture.componentRef.setInput('entries', [entry as SemanticEntry]);
  fixture.detectChanges();
  const el: HTMLElement = fixture.nativeElement;
  return { api, el, press: () => el.querySelector('button')!.click() };
}

describe('DfSemanticReachComponent', () => {
  it('says whose role misses the right, and gives it', () => {
    const { api, el, press } = show([key(1, 'Portal', 7)]);
    expect(el.textContent).toContain(
      'Agent, key Portal: nothing. The role may not read'
    );
    press();
    expect(api.allowSpec).toHaveBeenCalledWith('crm', [7]);
  });

  it('offers no right to a role that reads none of these tables', () => {
    const { el } = show([key(1, 'Portal', 9)], {
      kind: 'term',
      definition: { maps_to: { table: 'loan', field: 'state' } },
    });
    expect(el.textContent).toContain('The role reads none of their tables.');
    expect(el.querySelector('button')).toBeNull();
  });

  it('speaks of the roles where one press changes more than one', () => {
    const { api, el, press } = show([key(1, 'Portal', 7), key(2, 'Export', 8)]);
    expect(el.textContent).toContain('nothing. Their roles may not read');
    expect(el.querySelector('button')!.getAttribute('aria-label')).toBe(
      'Allow the roles to read the description of this API'
    );
    press();
    expect(api.allowSpec).toHaveBeenCalledWith('crm', [8, 7]);
  });
});
