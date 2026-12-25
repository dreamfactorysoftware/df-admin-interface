import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of, throwError } from 'rxjs';
import { Caller } from '../access/access.types';
import { DfAllowTableService } from 'src/app/shared/access/df-allow-table.service';
import { DfCallersService } from '../access/df-callers.service';
import { DfLiveDataComponent } from './df-live-data.component';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const en = require('src/assets/i18n/en.json');

function caller(keyId: number, name: string, component: string): Caller {
  return {
    keyId,
    name,
    apiKey: `key-${keyId}`,
    active: true,
    roleId: keyId + 100,
    roleName: `${name} role`,
    roleActive: true,
    rows: [{ service: 'shop', component, verbMask: 1, requestorMask: 1 }],
    calls: 0,
    lastUsedAt: null,
    lastDeniedAt: null,
    lastService: null,
    neverUsed: true,
    topServices: [],
  };
}

describe('DfLiveDataComponent', () => {
  const allowRead = jest.fn(() => of(true));
  let scanned: object[] = [];
  let fixture: ComponentFixture<DfLiveDataComponent>;
  let http: HttpTestingController;
  let forService: jest.Mock;
  const fetchMock = jest.fn();
  const realFetch = global.fetch;

  beforeEach(() => {
    forService = jest.fn(() => of([caller(4, 'Orders app', '_table/orders')]));
    fetchMock.mockReset();
    global.fetch = fetchMock;
    TestBed.configureTestingModule({
      imports: [
        DfLiveDataComponent,
        HttpClientTestingModule,
        TranslocoTestingModule.forRoot({
          langs: { en },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        provideRouter([]),
        { provide: DfAllowTableService, useValue: { allowRead } },
        { provide: DfCallersService, useValue: { forService } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(DfLiveDataComponent);
  });

  afterEach(() => {
    global.fetch = realFetch;
    http.match(r => r.url === '/api/v2/system/data_masking/column');
    http.verify();
  });

  const set = (inputs: Partial<DfLiveDataComponent>) => {
    Object.entries(inputs).forEach(([k, v]) =>
      fixture.componentRef.setInput(k, v)
    );
    fixture.detectChanges();
  };
  const tables = (...names: string[]) => {
    http
      .match(r => r.url === '/api/v2/system/data_masking/column')
      .filter(scan => !scan.cancelled)
      .forEach(scan => scan.flush({ resource: scanned }));
    http
      .expectOne(r => r.url === '/api/v2/shop/_table')
      .flush({ resource: names.map(name => ({ name })) });
    fixture.detectChanges();
  };
  const rows = (table: string, resource: object[]) => {
    http.expectOne(`/api/v2/shop/_table/${table}?limit=10`).flush({ resource });
    fixture.detectChanges();
  };
  const keyAnswers = (status: number, body: object) =>
    fetchMock.mockResolvedValueOnce({
      ok: status === 200,
      status,
      statusText: '',
      headers: { get: () => null },
      text: () => Promise.resolve(JSON.stringify(body)),
    });
  const settle = async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const text = () => fixture.nativeElement.textContent.replace(/\s+/g, ' ');
  const press = (label: string) => {
    const button = Array.from(
      fixture.nativeElement.querySelectorAll('button') as HTMLElement[]
    ).find(b => b.textContent!.includes(label))!;
    button.click();
    fixture.detectChanges();
  };

  it('opens by itself on the first table that has rows', () => {
    set({ serviceName: 'shop' });
    tables('carts', 'orders');
    rows('carts', []);
    rows('orders', [{ id: 7 }]);
    expect(fixture.componentInstance.table).toBe('orders');
    expect(text()).toContain('7');
  });

  it('asks as the key with only the key, and once', async () => {
    set({ serviceName: 'shop' });
    tables('customers', 'orders');
    rows('customers', [{ id: 1 }]);
    keyAnswers(200, { resource: [{ id: 9 }] });
    press('Orders app');
    await settle();
    // It cannot read customers, and nobody had picked that table.
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/v2/shop/_table/orders?limit=10');
    expect(init.credentials).toBe('omit');
    expect(init.headers).toEqual({
      Accept: 'application/json',
      'X-DreamFactory-API-Key': 'key-4',
    });
    const blocked = fixture.nativeElement.querySelectorAll('.is-blocked');
    expect(blocked).toHaveLength(1);
    expect(blocked[0].textContent).toContain('customers');
    press('You');
    rows('orders', [{ id: 9 }]);
    press('Orders app');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('says what a key may not read and offers access', async () => {
    set({ serviceName: 'shop' });
    tables('customers', 'orders');
    rows('customers', [{ id: 1 }]);
    press('customers');
    keyAnswers(401, { error: { code: 401, message: 'Unauthorized.' } });
    press('Orders app');
    await settle();
    expect(text()).toContain('Orders app may not read customers.');
    expect(text()).not.toContain('Unauthorized');
    press('Let Orders app read customers');
    expect(allowRead).toHaveBeenCalledWith(
      expect.objectContaining({ keyId: 4 }),
      'shop',
      'customers'
    );
    // The keys are read again, and the table with them.
    expect(forService).toHaveBeenLastCalledWith('shop', true);
  });

  it('covers personal values until someone asks for them', () => {
    sessionStorage.clear();
    scanned = [
      { table: 'members', column: 'treatment', verdict: 'masked' },
      { table: 'members', column: 'plan', verdict: 'clear' },
    ];
    set({ serviceName: 'shop' });
    tables('members');
    scanned = [];
    rows('members', [{ plan: 'Gold', treatment: 'Dialysis' }]);
    expect(text()).toContain('Gold');
    expect(text()).not.toContain('Dialysis');
    press('Show values');
    expect(text()).toContain('Dialysis');
  });

  it('opens as the key it is given', async () => {
    keyAnswers(200, { resource: [{ id: 3 }] });
    set({ serviceName: 'shop', keyId: 4 });
    tables('customers', 'orders');
    await settle();
    expect(fixture.componentInstance.viewer).toBe(4);
    expect(fetchMock.mock.calls[0][0]).toContain('/orders?');
  });

  it('looks once more for a key that is newer than the list', () => {
    forService.mockReturnValueOnce(of([]));
    keyAnswers(200, { resource: [] });
    set({ serviceName: 'shop', keyId: 4 });
    expect(forService).toHaveBeenLastCalledWith('shop', true);
    tables('orders');
    expect(fixture.componentInstance.viewer).toBe(4);
  });

  it('reads again when the version is raised', () => {
    set({ serviceName: 'shop', version: 0 });
    tables('orders');
    rows('orders', [{ id: 1 }]);
    set({ version: 1 });
    expect(forService).toHaveBeenLastCalledWith('shop', true);
    rows('orders', [{ id: 1 }, { id: 2 }]);
    tables('orders');
    expect(fixture.componentInstance.answer?.rows).toHaveLength(2);
  });

  it('says that a database has no tables', () => {
    set({ serviceName: 'shop' });
    tables();
    expect(text()).toContain('This database has no tables yet.');
  });

  it('explains an unreachable database and leads to its settings', () => {
    set({ serviceName: 'shop' });
    http
      .expectOne(r => r.url === '/api/v2/shop/_table')
      .flush(
        {
          error: {
            code: 500,
            message: 'SQLSTATE[HY000] [2002] Connection refused',
          },
        },
        { status: 500, statusText: 'x' }
      );
    http
      .expectOne(r => r.url === '/api/v2/system/service')
      .flush({ resource: [{ id: 12 }] });
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('p')!.textContent).toContain(
      en.errors.dbUnreachable
    );
    expect(root.querySelector('a')!.getAttribute('href')).toContain(
      '/database/12'
    );
  });

  it('does not take unread keys for no keys', () => {
    forService.mockReturnValue(throwError(() => new Error('no')));
    set({ serviceName: 'shop' });
    tables('orders');
    rows('orders', [{ id: 1 }]);
    expect(text()).toContain('Keys could not be read.');
  });
});
