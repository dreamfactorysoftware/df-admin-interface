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
import { DfUserDataService } from '../services/df-user-data.service';
import { UserSession } from '../types/user';
import { DfCallersService } from '../access/df-callers.service';
import { showFirstRows, takeFirstRows } from './first-rows';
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
    localStorage.clear();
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
  const list = (...names: string[]) => {
    http
      .match(r => r.url === '/api/v2/system/data_masking/column')
      .filter(scan => !scan.cancelled)
      .forEach(scan => scan.flush({ resource: scanned }));
    http
      .expectOne(r => r.url.startsWith('/api/v2/shop/_table?'))
      .flush({ resource: names.map(name => ({ name })) });
    fixture.detectChanges();
  };
  const readRows = () =>
    fixture.nativeElement.querySelector('[data-testid="live-read"]');
  /** The list of tables, and the press that reads rows where one is needed. */
  const tables = (...names: string[]) => {
    list(...names);
    readRows()?.click();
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

  it('shows the first rows of a database that was connected just now', () => {
    showFirstRows('shop');
    set({ serviceName: 'shop' });
    list('orders');
    rows('orders', [{ id: 1 }]);
    expect(readRows()).toBeNull();
    // The next visit asks again.
    expect(takeFirstRows('shop')).toBe(false);
  });

  it('reads no rows until somebody presses', () => {
    set({ serviceName: 'shop' });
    list('carts', 'orders');
    http.expectNone(r => r.url.includes('/_table/'));
    expect(fixture.nativeElement.querySelector('.live__bars')).toBeNull();
    set({ version: 1 });
    list('carts', 'orders');
    http.expectNone(r => r.url.includes('/_table/'));
    readRows().click();
    fixture.detectChanges();
    rows('carts', [{ id: 7 }]);
    expect(readRows()).toBeNull();
    expect(text()).toContain('7');
    // From then on a table is a press of its own.
    press('orders');
    rows('orders', [{ id: 9 }]);
  });

  it('counts what is to check as the other pages do', () => {
    sessionStorage.clear();
    scanned = [
      { table: 'members', column: 'full_name', verdict: 'masked' },
      {
        table: 'members',
        column: 'member_id',
        verdict: 'clear',
        stands: 'decide',
        suggestions: [{ code: 'linked', text: '' }],
      },
      { table: 'members', column: 'id', verdict: 'clear', stands: 'decide' },
    ];
    set({ serviceName: 'shop' });
    tables('members');
    scanned = [];
    rows('members', [{ id: 1, full_name: 'Ada', member_id: 5 }]);
    expect(
      fixture.nativeElement
        .querySelector('[data-testid="live-to-check"]')
        .textContent.trim()
    ).toBe('1 to check');
  });

  it('opens on the first table that has rows', () => {
    set({ serviceName: 'shop' });
    tables('carts', 'orders');
    rows('carts', []);
    rows('orders', [{ id: 7 }]);
    expect(fixture.componentInstance.table).toBe('orders');
    expect(text()).toContain('7');
  });

  it('opens where this person was, as long as it is there', async () => {
    TestBed.inject(DfUserDataService).userData = { id: 1 } as UserSession;
    http.match(() => true);
    set({ serviceName: 'shop' });
    tables('customers', 'orders');
    rows('customers', [{ id: 1 }]);
    press('orders');
    rows('orders', [{ id: 9 }]);
    keyAnswers(200, { resource: [{ id: 9 }] });
    press('Orders app');
    await settle();

    const again = (...names: string[]) => {
      fixture = TestBed.createComponent(DfLiveDataComponent);
      set({ serviceName: 'shop' });
      tables(...names);
    };
    keyAnswers(200, { resource: [{ id: 9 }] });
    again('customers', 'orders');
    expect(fixture.componentInstance.table).toBe('orders');
    expect(fixture.componentInstance.viewer).toBe(4);
    forService.mockReturnValue(of([]));
    again('customers');
    expect(fixture.componentInstance.table).toBe('customers');
    expect(fixture.componentInstance.viewer).toBe('you');
    rows('customers', [{ id: 1 }]);
  });

  it('opens on a table before a view', () => {
    set({ serviceName: 'shop' });
    http
      .expectOne(r => r.url.startsWith('/api/v2/shop/_table?'))
      .flush({
        resource: [{ name: 'active', isView: true }, { name: 'orders' }],
      });
    fixture.detectChanges();
    readRows().click();
    rows('orders', [{ id: 1 }]);
    expect(fixture.componentInstance.table).toBe('orders');
  });

  it('shows the JSON of a refusal, too', async () => {
    set({ serviceName: 'shop' });
    tables('orders');
    rows('orders', [{ id: 1 }]);
    const error = { code: 400, message: 'No API Key detected' };
    keyAnswers(400, { error });
    press('No key');
    await settle();
    press('JSON');
    expect(
      JSON.parse(
        fixture.nativeElement.querySelector('[data-testid="live-json-text"]')
          .textContent
      )
    ).toEqual({ error });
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
      'X-DreamFactory-Console': '1',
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

  it('shows what a wrong key gets, and does not open on it again', async () => {
    set({ serviceName: 'shop' });
    tables('orders');
    rows('orders', [{ id: 1 }]);
    keyAnswers(400, { error: { message: 'Invalid API Key' } });
    press('Wrong key');
    await settle();
    expect(fetchMock.mock.calls[0][1].headers).toMatchObject({
      'X-DreamFactory-API-Key': 'not-a-key-of-this-server',
    });
    expect(fixture.nativeElement.textContent).toContain('does not know');
    fixture.destroy();
    fixture = TestBed.createComponent(DfLiveDataComponent);
    set({ serviceName: 'shop' });
    tables('orders');
    rows('orders', [{ id: 1 }]);
    expect(
      fixture.nativeElement.querySelector('.live__viewer[aria-pressed=true]')
        .textContent
    ).toContain('You');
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

  it('says beside a refusal why it has this number here', async () => {
    set({ serviceName: 'shop' });
    tables('customers');
    rows('customers', [{ id: 1 }]);
    keyAnswers(401, { error: { code: 401, message: 'Unauthorized.' } });
    press('Orders app');
    await settle();
    expect(text()).toContain('401: the key is good');
    keyAnswers(400, { error: { code: 400, message: 'No key' } });
    press('No key');
    await settle();
    expect(text()).toContain('400: no key was sent');
  });

  it('goes from a key to a table that it has to be refused', async () => {
    set({ serviceName: 'shop' });
    tables('customers');
    rows('customers', [{ id: 1 }]);
    keyAnswers(401, { error: { code: 401, message: 'Unauthorized.' } });
    const component = fixture.componentInstance;
    // Nothing is refused to the person who looks.
    expect(component.forbidden).toBeNull();
    component.viewer = 4;
    component.table = 'customers';
    component.rows = [
      { name: 'customers', blocked: false },
      { name: 'areas', blocked: true },
    ];
    expect(component.forbidden).toBe('areas');
    component.table = 'areas';
    expect(component.forbidden).toBeNull();
    http.match(() => true);
  });

  it('opens the sample on what others get', async () => {
    const compares = jest
      .spyOn(DfLiveDataComponent.prototype, 'openComparison')
      .mockResolvedValue(undefined);
    set({ serviceName: 'sample_claims' });
    expect(compares).toHaveBeenCalledTimes(1);
    expect(fixture.componentInstance.table).toBe('members');
    http.match(() => true);
    fixture = TestBed.createComponent(DfLiveDataComponent);
    set({ serviceName: 'shop' });
    expect(compares).toHaveBeenCalledTimes(1);
    http.match(() => true);
    compares.mockRestore();
  });

  it('has no green mark for a key while the table does not answer', async () => {
    set({ serviceName: 'shop' });
    tables('orders');
    rows('orders', [{ id: 1 }]);
    keyAnswers(500, { error: { code: 500, message: 'x' } });
    press('Orders app');
    await settle();
    const tab: HTMLElement = fixture.nativeElement.querySelector(
      '.live__viewer[aria-pressed="true"]'
    );
    expect(tab.textContent).toContain('Orders app');
    expect(fixture.nativeElement.querySelector('.on')).toBeNull();
    expect(
      fixture.nativeElement.querySelector('.live__result .no')
    ).not.toBeNull();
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

  it('calls no column real that waits for a decision, and leads to it', () => {
    sessionStorage.clear();
    scanned = [
      { table: 'members', column: 'ssn', verdict: 'masked' },
      { table: 'members', column: 'joined', verdict: 'review' },
      { table: 'visits', column: 'seen_on', verdict: 'review' },
    ];
    set({ serviceName: 'shop' });
    tables('members', 'visits');
    scanned = [];
    rows('members', [{ ssn: '123-45-6789', joined: '2020-01-02' }]);
    const note = () =>
      fixture.nativeElement.querySelector('.live__note--personal span');
    expect(fixture.componentInstance.personal).toBe('ssn');
    expect(fixture.componentInstance.covered.has('joined')).toBe(true);
    const link = note().querySelector('[data-testid="live-to-check"]');
    expect(link.textContent.trim()).toBe('1 to check');
    expect(link.getAttribute('href')).toContain('table=members');
    expect(fixture.nativeElement.querySelector('.df-real').textContent).toBe(
      'real'
    );
    press('visits');
    rows('visits', [{ seen_on: '2025-03-04' }]);
    expect(fixture.componentInstance.personal).toBe('');
    expect(note().textContent).not.toContain('real');
  });

  it('leaves the rows to the comparison while that is open', () => {
    set({ serviceName: 'shop', compare: 'orders' });
    tables('customers', 'orders');
    http.expectNone(r => r.url.includes('_table/orders'));
    press('You');
    rows('orders', [{ id: 9 }]);
    expect(text()).toContain('9');
  });

  it('shows the answer as JSON and keeps covered values covered', () => {
    sessionStorage.clear();
    scanned = [{ table: 'members', column: 'treatment', verdict: 'masked' }];
    set({ serviceName: 'shop' });
    tables('members');
    scanned = [];
    rows('members', [{ plan: 'Gold', treatment: 'Dialysis' }]);
    press('JSON');
    const json = fixture.nativeElement.querySelector(
      '[data-testid="live-json-text"]'
    ).textContent;
    expect(json).toContain('"plan": "Gold"');
    expect(json).not.toContain('Dialysis');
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
    // It may not read customers.
    expect(fixture.componentInstance.table).toBe('orders');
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
      .expectOne(r => r.url.startsWith('/api/v2/shop/_table?'))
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
    expect(root.querySelector('.df-square.on')).toBeNull();
    expect(root.querySelector('p')!.textContent).toContain(
      en.errors.dbUnreachable
    );
    expect(root.querySelector('a')!.getAttribute('href')).toContain(
      '/database/12'
    );
  });

  it('leaves the comparison for the key somebody wants to see', async () => {
    set({ serviceName: 'shop' });
    tables('customers', 'orders');
    rows('customers', [{ id: 1 }]);
    press('customers');
    fixture.componentInstance.comparing = true;
    keyAnswers(200, { resource: [{ id: 9 }] });
    set({ keyId: 4 });
    await settle();
    expect(fixture.componentInstance.comparing).toBe(false);
    expect(fixture.componentInstance.viewer).toBe(4);
  });

  it('does not take unread keys for no keys', () => {
    forService.mockReturnValue(throwError(() => new Error('no')));
    set({ serviceName: 'shop' });
    tables('orders');
    rows('orders', [{ id: 1 }]);
    expect(text()).toContain('Keys could not be read.');
  });
});
