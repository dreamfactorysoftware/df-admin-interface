import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import {
  APP_SERVICE_TOKEN,
  ROLE_SERVICE_TOKEN,
  SERVICES_SERVICE_TOKEN,
} from 'src/app/shared/constants/tokens';
import { DfScopeService, ReachEntry, ScopeMatrix } from './df-scope.service';

const grant = (serviceId: number | null, component: string, verbMask = 1) => ({
  serviceId,
  component,
  verbMask,
});
const list = (resource: unknown[]) => ({
  getAll: () => of({ resource }),
});

/** The same answers as Session::getServicePermissions in df-core. */
describe('DfScopeService', () => {
  function setup(...rows: ReturnType<typeof grant>[]) {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: ROLE_SERVICE_TOKEN,
          useValue: list([
            { id: 1, name: 'app', roleServiceAccessByRoleId: rows },
          ]),
        },
        {
          provide: SERVICES_SERVICE_TOKEN,
          useValue: list([
            { id: 10, name: 'claims' },
            { id: 11, name: 'lending' },
          ]),
        },
        { provide: APP_SERVICE_TOKEN, useValue: list([]) },
      ],
    });
    const service = TestBed.inject(DfScopeService);
    let matrix!: ScopeMatrix;
    let reach!: ReachEntry[];
    service.matrixForService(10).subscribe(m => (matrix = m));
    service.reachForRole(1).subscribe(r => (reach = r));
    return {
      get: matrix.roles[0].verbs.GET,
      reach: reach.map(r => `${r.serviceName}:${r.component}`),
    };
  }

  it('reads an empty path as the service root, not the whole service', () => {
    expect(setup(grant(10, ''))).toEqual({
      get: 'filtered',
      reach: ['claims:'],
    });
  });

  it('reads * and _table/* as the whole service', () => {
    expect(setup(grant(10, '*')).get).toBe('full');
    TestBed.resetTestingModule();
    expect(setup(grant(10, '_table/*')).get).toBe('full');
  });

  it('gives nothing for a table path on all services', () => {
    expect(setup(grant(null, '_table/*'))).toEqual({ get: 'none', reach: [] });
  });

  it('adds a grant on all services to a narrower one on this service', () => {
    expect(setup(grant(null, '*'), grant(10, '_table/a')).reach).toEqual([
      'claims:_table/a',
      'claims:*',
      'lending:*',
    ]);
    TestBed.resetTestingModule();
    expect(setup(grant(null, '*'), grant(10, '*', 0))).toEqual({
      get: 'none',
      reach: ['claims:*', 'lending:*'],
    });
  });
});
