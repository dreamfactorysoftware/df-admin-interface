import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Observable, of, throwError } from 'rxjs';
import { ApiRecord, DfApiLookupService } from './api-lookup.service';
import { DfRoleAccessService, RoleAccess } from './role-access.service';

const TABLES = ['a', 'b', 'c', 'd'].map(table => `_table/${table}/*`);

describe('DfRoleAccessService', () => {
  const read = (
    paths: () => Observable<string[]>,
    granted: string[],
    serviceId = 10
  ) => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        {
          provide: DfApiLookupService,
          useValue: {
            apis: () =>
              of([
                { id: 10, name: 'claims', label: 'Claims', type: 'pgsql' },
              ] as ApiRecord[]),
            paths,
          },
        },
      ],
    });
    let access: RoleAccess | undefined;
    TestBed.inject(DfRoleAccessService)
      .read(1)
      .subscribe(role => (access = role.access));
    TestBed.inject(HttpTestingController)
      .expectOne(({ url }) => url.endsWith('/role/1'))
      .flush({
        name: 'Reader',
        roleServiceAccessByRoleId: granted.map(component => ({
          serviceId,
          component,
          verbMask: 1,
          requestorMask: 3,
        })),
      });
    return access as RoleAccess;
  };
  const words = (paths: () => Observable<string[]>, granted: string[]) =>
    read(paths, granted).apis[0].words;
  const refused = () => throwError(() => new Error('403'));

  it('counts the tables of an API that says what it has', () => {
    expect(words(() => of(TABLES), TABLES.slice(0, 3)).params).toMatchObject({
      total: 4,
    });
    expect(words(() => of(TABLES), TABLES)).toEqual(
      words(() => of(TABLES), ['_table/*'])
    );
  });

  it('takes the tables that the role names for no count of all', () => {
    expect(words(refused, TABLES)).not.toEqual(words(() => of(TABLES), TABLES));
    expect(words(refused, TABLES).params?.['total']).toBeUndefined();
    // One table by its name is true either way.
    expect(words(refused, TABLES.slice(0, 1))).toEqual(
      words(() => of(TABLES), TABLES.slice(0, 1))
    );
  });

  it('names no table where the role may use all of them', () => {
    const named = words(refused, TABLES.slice(0, 1));
    expect(named.params).toMatchObject({ first: 'a' });
    expect(words(refused, ['_table/*', '_table/a/*'])).toEqual(
      words(refused, ['_table/*'])
    );
  });

  it('keeps the rows of an API that is not in the list', () => {
    const access = read(() => of(TABLES), ['*'], 7);
    expect(access.apis).toEqual([]);
    expect(access.rows.map(({ service }) => service)).toEqual(['#7']);
  });
});
