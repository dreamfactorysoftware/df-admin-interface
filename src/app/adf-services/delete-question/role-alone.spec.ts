import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { RoleAlone, RoleAloneService, namesRole } from './role-alone.service';

describe('a role that only one key uses', () => {
  let http: HttpTestingController;
  let found: Map<number, RoleAlone> | undefined;

  beforeEach(() => {
    found = undefined;
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        {
          provide: DfCallersService,
          useValue: {
            all: () =>
              of([
                { keyId: 1, roleId: 11, roleName: 'Portal' },
                { keyId: 2, roleId: 12, roleName: 'Shared' },
                { keyId: 3, roleId: 12, roleName: 'Shared' },
              ]),
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  const ask = (
    keys: number[],
    {
      people = [] as Array<{ appId: number | null }>,
      config = {} as unknown,
      agents = [] as unknown[] | null,
    } = {}
  ) => {
    TestBed.inject(RoleAloneService)
      .of(keys)
      .subscribe(roles => (found = roles));
    const answer = (end: string, resource: unknown[]) =>
      http.expectOne(r => r.url.endsWith(end)).flush({ resource });
    answer(
      '/system/role',
      [11, 12].map(id => ({ id, userToAppToRoleByRoleId: people }))
    );
    answer('/system/service', [{ config }]);
    answer('/system/limit', [{ name: '60 a minute', roleId: 11 }]);
    const list = http.expectOne(r => r.url.endsWith('/agents/agents'));
    if (agents) list.flush({ resource: agents });
    else list.flush({}, { status: 404, statusText: 'x' });
    return [...(found ?? [])].map(([key, { name, limits }]) => [
      key,
      name,
      limits,
    ]);
  };

  it('is named with its limits, also without the list of agents', () => {
    expect(ask([1], { agents: null })).toEqual([
      [1, 'Portal', ['60 a minute']],
    ]);
  });

  it('is kept while another key has it, and goes with both', () => {
    expect(ask([2])).toEqual([]);
    expect(ask([2, 3]).map(([key]) => key)).toEqual([2, 3]);
  });

  it('is kept for a person, an agent and a service', () => {
    expect(ask([1], { people: [{ appId: 9 }] })).toEqual([]);
    expect(ask([1], { people: [{ appId: 1 }] })).toHaveLength(1);
    expect(ask([1], { agents: [{ roleId: 11 }] })).toEqual([]);
    expect(ask([1], { config: { defaultRole: 11 } })).toEqual([]);
  });

  it('is found in a setting only where that is about roles', () => {
    expect(namesRole({ port: 11 }, 11)).toBe(false);
    expect(namesRole({ appRoleMap: [{ appId: 3, id: 11 }] }, 11)).toBe(true);
    expect(namesRole({ allowedRoles: '4, 11' }, 11)).toBe(true);
  });
});
