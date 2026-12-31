import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { DfPersonalColumnsService } from 'src/app/shared/access/df-personal-columns.service';
import { DfKeyTextService, KeyFacts } from './key-text.service';

describe('DfKeyTextService', () => {
  const row = { requestorMask: 3 };
  const read = (
    without: string[],
    given = of(new Map()),
    limits?: Array<{ rate: number; period: string }>
  ) => {
    TestBed.configureTestingModule({
      imports: [
        HttpClientTestingModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        {
          provide: DfCallersService,
          useValue: {
            all: () =>
              of([
                {
                  keyId: 7,
                  name: 'Portal',
                  apiKey: 'k',
                  active: true,
                  roleId: 2,
                  limits,
                },
              ]),
          },
        },
        {
          provide: DfPersonalColumnsService,
          useValue: { given: () => given },
        },
      ],
    });
    const service = TestBed.inject(DfKeyTextService);
    const http = TestBed.inject(HttpTestingController);
    let facts: KeyFacts | null | undefined;
    service.read(7, new Set(without)).subscribe(all => (facts = all));
    http
      .expectOne(req => req.url.endsWith('/role/2'))
      .flush({
        name: 'Portal',
        roleServiceAccessByRoleId: [
          { ...row, serviceId: 1, component: '_table/prices/*', verbMask: 1 },
          { ...row, serviceId: 1, component: '_table/orders/*', verbMask: 11 },
        ],
      });
    http
      .expectOne(req => req.url.endsWith('/system/service'))
      .flush({
        resource: [
          { id: 1, name: 'shop', label: 'Shop', type: 'mysql', isActive: true },
        ],
      });
    return { service, http, facts: () => facts };
  };
  const paths = { resource: ['_table/orders/*', '_table/prices/*'] };

  it('names the methods for each table, and a call that works', () => {
    const { service, http, facts } = read([]);
    http.expectOne(req => req.url.endsWith('/shop')).flush(paths);
    const lines = service.textOf(facts()!).split('\n');
    expect(lines[0]).toBe('Portal');
    expect(lines).toContain(
      'en.giveAccess.developer.tables.read (GET): prices'
    );
    expect(lines).toContain(
      'en.giveAccess.developer.tables.change (GET, POST, PATCH): orders'
    );
    expect(lines.join('\n')).toContain('/api/v2/shop/_table/prices?limit=5');
  });

  it('says so when the rate limits could not be read', () => {
    const says = (limits?: Array<{ rate: number; period: string }>) => {
      TestBed.resetTestingModule();
      const { service, http, facts } = read([], of(new Map()), limits);
      http.expectOne(req => req.url.endsWith('/shop')).flush(paths);
      return service.textOf(facts()!).includes('scopeMap.limitsFailed');
    };
    expect(says()).toBe(true);
    expect(says([])).toBe(false);
    expect(says([{ rate: 50, period: 'day' }])).toBe(false);
  });

  it('asks no API for its tables that can cost money', () => {
    const { service, http, facts } = read(['shop']);
    http.expectNone(req => req.url.endsWith('/shop'));
    expect(service.textOf(facts()!)).toContain('(GET): prices');
  });
});
