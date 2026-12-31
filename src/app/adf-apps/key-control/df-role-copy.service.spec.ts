import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import type {
  ColumnException,
  RealValues,
} from 'src/app/shared/access/real-values';
import {
  provideRealValues,
  realValues,
  valuesCaller,
} from 'src/app/shared/access/real-values.fixture';
import { DfRoleCopyService, RoleSource } from './df-role-copy.service';

const API = '/api/v2/system';

describe('DfRoleCopyService', () => {
  let service: DfRoleCopyService;
  let http: HttpTestingController;
  let values: RealValues;
  const maskRole = jest.fn(() => of(null));
  const set = jest.fn(() => of(null));
  beforeEach(() => {
    maskRole.mockClear();
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        provideRealValues(null, { read: () => of(values), maskRole, set }),
      ],
    });
    service = TestBed.inject(DfRoleCopyService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  const next = (path: string, method = 'GET') =>
    http.expectOne(
      req => req.url === `${API}/${path}` && req.method === method
    );
  const role = {
    name: 'Reader',
    description: null,
    isActive: true,
    roleServiceAccessByRoleId: [
      {
        serviceId: 3,
        component: '_table/claims/*',
        verbMask: 1,
        requestorMask: 1,
        filters: [{ name: 'region', operator: '=', value: 'north' }],
        filterOp: 'AND',
      },
    ],
    lookupByRoleId: [
      { name: 'region', value: 'north', private: false, description: null },
      { name: 'token', value: '***', private: true, description: null },
    ],
  };
  const limit = { name: 'Reader a minute', type: 'instance.role', rate: 60 };

  function read(
    masked = true,
    exceptions: Array<Record<string, string>> = []
  ): RoleSource | null | undefined {
    values = realValues([
      valuesCaller('key', 1, {
        roleId: 2,
        values: masked ? 'masked' : 'real',
        exceptions: exceptions as unknown as ColumnException[],
      }),
    ]);
    let source: RoleSource | null | undefined;
    service.read(2).subscribe(found => (source = found));
    next('role/2').flush(role);
    next('role').flush({ resource: [{ name: 'Reader' }, { name: 'Copy' }] });
    next('limit').flush({
      resource: [
        { ...limit, roleId: 2 },
        { ...limit, roleId: 5 },
      ],
    });
    next('service').flush({ resource: [{ id: 9 }] });
    return source;
  }

  it('takes over access, filters, limits and masking', () => {
    const source = read()!;
    expect(source.privateLookups).toEqual(['token']);
    const done = jest.fn();
    service.create(source, 'Copy').subscribe(done);
    const made = next('role', 'POST');
    const [body] = made.request.body.resource;
    expect(body.name).toBe('Copy 2');
    expect(body.role_service_access_by_role_id).toEqual([
      {
        service_id: 3,
        component: '_table/claims/*',
        verb_mask: 1,
        requestor_mask: 1,
        filters: role.roleServiceAccessByRoleId[0].filters,
        filter_op: 'AND',
      },
    ]);
    expect(body.lookup_by_role_id.map((l: any) => l.name)).toEqual(['region']);
    made.flush({ resource: [{ id: 8 }] });
    expect(maskRole).toHaveBeenCalledWith(8);
    const limited = next('limit', 'POST');
    expect(limited.request.body.resource[0]).toMatchObject({
      role_id: 8,
      rate: '60',
    });
    expect(done).not.toHaveBeenCalled();
    limited.flush({ resource: [{ id: 1 }] });
    expect(done).toHaveBeenCalledWith(8);
  });

  it('copies nothing when it is not known which APIs are tools', () => {
    const answer = (status: number) => {
      let source: RoleSource | null | undefined;
      values = realValues([]);
      service.read(2).subscribe(found => (source = found));
      next('role/2').flush(role);
      next('role').flush({ resource: [] });
      next('limit').flush({ resource: [] });
      next('service').flush(null, { status, statusText: 'Refused' });
      return source;
    };
    expect(answer(403)).toBeNull();
    // Not installed.
    expect(answer(404)?.tools).toEqual([]);
  });

  it('counts the right to the tools of an MCP server as no right to delete', () => {
    const [row] = role.roleServiceAccessByRoleId;
    role.roleServiceAccessByRoleId.push({
      ...row,
      serviceId: 9,
      component: '*',
      verbMask: 31,
    });
    const source = read(false)!;
    role.roleServiceAccessByRoleId.pop();
    expect(source.weight).toBeNull();
    source.role = {
      ...role,
      roleServiceAccessByRoleId: [
        { ...row, serviceId: 9, component: '*', verbMask: 31 },
      ],
    };
    service.create(source, 'Copy', { readOnly: true }).subscribe();
    // Without it the copy could not call a single tool.
    expect(
      next('role', 'POST').request.body.resource[0]
        .role_service_access_by_role_id[0].verb_mask
    ).toBe(31);
  });

  it('masks for the copy the single columns that come masked', () => {
    const source = read(false, [
      { service: 'claims', table: 'members', column: 'ssn', values: 'masked' },
    ])!;
    service.maskColumns(source, 12).subscribe();
    expect(set).toHaveBeenCalledWith([
      {
        kind: 'key',
        id: '12',
        columns: [
          {
            service: 'claims',
            table: 'members',
            column: 'ssn',
            values: 'masked',
          },
        ],
      },
    ]);
    expect(source.realValues).toBe(false);
  });

  it('lets a copy do less than the first role', () => {
    const source = read(false)!;
    const [row] = role.roleServiceAccessByRoleId;
    source.role = {
      ...role,
      roleServiceAccessByRoleId: [
        { ...row, verbMask: 31 },
        // Takes away what a wider row gives, so it stays.
        { ...row, component: '_table/notes/*', verbMask: 0 },
      ],
    };
    service
      .create(source, 'Copy', { readOnly: true, masked: true })
      .subscribe();
    const made = next('role', 'POST');
    expect(
      made.request.body.resource[0].role_service_access_by_role_id.map(
        (access: any) => access.verb_mask
      )
    ).toEqual([1, 0]);
    made.flush({ resource: [{ id: 8 }] });
    expect(maskRole).toHaveBeenCalledWith(8);
    next('limit', 'POST').flush({ resource: [{ id: 1 }] });
  });

  it('removes the copy when a limit could not be made', () => {
    const failed = jest.fn();
    service.create(read(false)!, 'Copy').subscribe({ error: failed });
    // Its callers get real values, so nothing is covered.
    expect(maskRole).not.toHaveBeenCalled();
    next('role', 'POST').flush({ resource: [{ id: 8 }] });
    next('limit', 'POST').flush({}, { status: 500, statusText: 'x' });
    next('role/8', 'DELETE').flush({});
    expect(failed).toHaveBeenCalledTimes(1);
  });

  it('offers no copy of a role it cannot read in full', () => {
    let source: RoleSource | null | undefined;
    service.read(2).subscribe(found => (source = found));
    next('role').flush({ resource: [] });
    next('limit').flush({}, { status: 500, statusText: 'x' });
    http.match(() => true);
    expect(source).toBeNull();
  });
});
