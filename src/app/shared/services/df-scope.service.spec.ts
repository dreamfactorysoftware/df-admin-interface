import { TestBed } from '@angular/core/testing';
import { Observable, of, throwError } from 'rxjs';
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
  const roleOf = (...rows: ReturnType<typeof grant>[]) =>
    list([{ id: 1, name: 'app', roleServiceAccessByRoleId: rows }]);
  const APIS = list([
    { id: 10, name: 'claims' },
    { id: 11, name: 'lending' },
  ]);

  function provide(
    roles: { getAll: () => Observable<unknown> },
    services: { getAll: () => Observable<unknown> } = APIS
  ) {
    TestBed.configureTestingModule({
      providers: [
        { provide: ROLE_SERVICE_TOKEN, useValue: roles },
        { provide: SERVICES_SERVICE_TOKEN, useValue: services },
        { provide: APP_SERVICE_TOKEN, useValue: list([]) },
      ],
    });
    return TestBed.inject(DfScopeService);
  }

  function setup(...rows: ReturnType<typeof grant>[]) {
    const service = provide(roleOf(...rows));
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

  it('keeps an API that is not in the list, with its number', () => {
    expect(setup(grant(12, '_table/a'), grant(10, '*')).reach).toEqual([
      '#12:_table/a',
      'claims:*',
    ]);
  });

  it('keeps a grant on all services as one entry when asked to', () => {
    const reach = (
      services: unknown[],
      ...rows: ReturnType<typeof grant>[]
    ) => {
      TestBed.resetTestingModule();
      let all: ReachEntry[] = [];
      provide(roleOf(...rows), list(services))
        .reachForRole(1, true)
        .subscribe(r => (all = r));
      return all.map(r => [r.serviceId, r.component, r.verbs.length]);
    };
    // Also where no service, or none that is left, is in the list.
    expect(reach([], grant(null, '*'))).toEqual([[null, '*', 1]]);
    expect(
      reach([{ id: 10, name: 'claims' }], grant(null, '*'), grant(10, '*', 0))
    ).toEqual([
      [null, '*', 1],
      [10, '*', 0],
    ]);
    expect(reach([], grant(null, '_table/a'))).toEqual([]);
  });

  it('has nothing only for a role that was read', () => {
    const service = provide(roleOf());
    let reach: ReachEntry[] | undefined;
    service.reachForRole(1).subscribe(r => (reach = r));
    expect(reach).toEqual([]);
    const error = jest.fn();
    service.reachForRole(2).subscribe({ error });
    expect(error).toHaveBeenCalled();
  });

  it('fails when a list could not be read, and asks again the next time', () => {
    let refuse = true;
    const getAll = jest.fn(() =>
      refuse ? throwError(() => new Error('403')) : roleOf().getAll()
    );
    const service = provide({ getAll });
    const error = jest.fn();
    service.reachForRole(1).subscribe({ error });
    service.matrixForService(10).subscribe({ error });
    expect(error).toHaveBeenCalledTimes(2);

    refuse = false;
    let reach: ReachEntry[] | undefined;
    service.reachForRole(1).subscribe(r => (reach = r));
    expect(reach).toEqual([]);
    // What was read stays read.
    const asked = getAll.mock.calls.length;
    service.reachForRole(1).subscribe();
    expect(getAll).toHaveBeenCalledTimes(asked);
  });
});
