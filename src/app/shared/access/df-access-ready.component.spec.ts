import { DfPaidReadsService } from 'src/app/shared/live/paid-reads.service';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import {
  ComponentFixture,
  TestBed,
  discardPeriodicTasks,
  fakeAsync,
  tick,
} from '@angular/core/testing';
import { MatDialogRef } from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { NEVER, of, throwError } from 'rxjs';
import { DfCallsComponent } from '../calls/df-calls.component';
import { DfServerAddressService } from './df-server-address.service';
import {
  DfAccessReadyComponent,
  MadeAccess,
} from './df-access-ready.component';
import { DfCallersService } from './df-callers.service';
import { DfPersonalColumnsService } from './df-personal-columns.service';
import {
  provideRealValues,
  realValues,
  valuesCaller,
} from './real-values.fixture';

@Component({
  selector: 'df-calls',
  standalone: true,
  template: '<a href="#/activity">Show all</a><button>Allow</button>',
})
class CallsStubComponent {
  @Input() filter: unknown;
  @Input() max = 0;
  @Input() open = false;
  @Input() named: string[] = [];
  @Input() version = 0;
  @Output() available = new EventEmitter<boolean>();
}

const MADE = {
  serviceId: 1,
  serviceName: 'claims',
  serviceLabel: 'Claims',
  serviceType: 'pgsql',
  keyId: 9,
  apiKey: 'abcdef0123456789',
  keyName: 'Portal',
  roleId: 3,
  level: 'read',
  hasTables: true,
  tables: ['claims'],
  readOnly: ['claims'],
  everyTable: false,
  parts: { schema: 'none', proc: 'none', func: 'none' },
  call: 'claims/_table/claims?limit=5',
  exposed: [],
  rows: [],
  agent: false,
  limit: null,
} as MadeAccess;

describe('DfAccessReadyComponent', () => {
  let fixture: ComponentFixture<DfAccessReadyComponent>;
  let http: HttpTestingController;
  const real = global.fetch;
  /** What the key is answered, one call after the other or by the call. */
  let fetched: jest.Mock;
  let given: jest.Mock;
  beforeEach(() => {
    given = jest.fn(() => of(new Map()));
    fetched = jest.fn(() => new Promise(() => undefined));
    global.fetch = fetched as never;
  });
  afterEach(() => (global.fetch = real));

  const build = (made: MadeAccess) => {
    TestBed.configureTestingModule({
      imports: [
        DfAccessReadyComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        provideRouter([]),
        provideRealValues(),
        { provide: MatDialogRef, useValue: {} },
        { provide: DfCallersService, useValue: { watch: () => NEVER } },
        { provide: DfPersonalColumnsService, useValue: { given } },
      ],
    }).overrideComponent(DfAccessReadyComponent, {
      remove: { imports: [DfCallsComponent] },
      add: { imports: [CallsStubComponent] },
    });
    http = TestBed.inject(HttpTestingController);
    TestBed.inject(DfPaidReadsService).agree('claims');
    fixture = TestBed.createComponent(DfAccessReadyComponent);
    fixture.componentInstance.made = made;
    fixture.detectChanges();
  };
  const create = (made: MadeAccess = MADE) => {
    build(made);
    tick();
  };
  const log = () =>
    http.expectOne(
      r =>
        r.url.endsWith('/request_log') &&
        r.params.get('app_id') === '9' &&
        r.params.get('console') === 'false'
    );
  const answer = (ids: number[]) => {
    log().flush({ resource: ids.map(id => ({ id })), meta: {} });
    fixture.detectChanges();
  };
  const find = (id: string) =>
    (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      `[data-testid="${id}"]`
    );

  it('waits, then shows the first call that did not come from here', fakeAsync(() => {
    create();
    answer([]);
    expect(find('give-access-live')).not.toBeNull();
    expect(find('give-access-calls')).toBeNull();
    tick(3000);
    answer([71]);
    expect(find('give-access-calls')).not.toBeNull();
    expect(find('give-access-live')).toBeNull();
    const said = fixture.nativeElement.querySelectorAll('[role="status"]');
    expect(
      Array.from<HTMLElement>(said).map(e => e.textContent?.trim())
    ).toContain('en.giveAccess.called');
    discardPeriodicTasks();
  }));

  it('keeps waiting while the list has no call, whatever the count says', fakeAsync(() => {
    create();
    answer([]);
    fixture.componentInstance.first.set({
      ...fixture.componentInstance.first(),
      arrivedAt: new Date(),
      status: 200,
    });
    expect(fixture.componentInstance.live().key).toBe('waiting');
    discardPeriodicTasks();
  }));

  it('closes when a link leads away, not for a button', fakeAsync(() => {
    create();
    answer([71]);
    const done = jest.fn();
    fixture.componentInstance.done.subscribe(done);
    const calls = find('give-access-calls') as HTMLElement;
    calls.addEventListener('click', event => event.preventDefault());
    calls.querySelector('button')?.click();
    expect(done).not.toHaveBeenCalled();
    calls.querySelector('a')?.click();
    expect(done).toHaveBeenCalledTimes(1);
    discardPeriodicTasks();
  }));

  it('asks once where the server keeps no list of calls', fakeAsync(() => {
    create();
    log().flush({}, { status: 404, statusText: 'Not found' });
    tick(9000);
    http.expectNone(r => r.url.endsWith('/request_log'));
    fixture.detectChanges();
    expect(find('give-access-calls')).toBeNull();
    expect(find('give-access-live')).toBeNull();
  }));

  it('does not wait for a key that was in use before', fakeAsync(() => {
    create({ ...MADE, before: { read: [], write: [] } });
    http.expectNone(r => r.url.endsWith('/request_log'));
    expect(find('give-access-live')).toBeNull();
  }));

  describe('with personal data', () => {
    const members = {
      name: 'members',
      unscanned: false,
      columns: [{ name: 'ssn' }],
    };
    const given: MadeAccess = {
      ...MADE,
      exposed: ['members.ssn'],
      personal: [members],
    };
    const line = () => find('give-access-exposed')?.textContent;
    const now = (values: 'real' | 'masked') => {
      fixture.componentInstance.noteValues({
        now: realValues([valuesCaller('key', 9, { values })]),
        alsoChanged: [],
        previous: null,
      });
      fixture.detectChanges();
    };

    it('says what the server says after a change', fakeAsync(() => {
      create(given);
      expect(line()).toContain('exposedOne');
      now('masked');
      expect(line()).toContain('values.set');
      now('real');
      expect(line()).toContain('exposedOne');
      discardPeriodicTasks();
    }));

    it('hands over which columns come masked and which do not', fakeAsync(() => {
      create({
        ...given,
        personal: [{ ...members, columns: [{ name: 'ssn' }, { name: 'dob' }] }],
      });
      const text = fixture.componentInstance.texts.find(
        ({ id }) => id === 'developer'
      )?.text;
      expect(text).toContain('developer.masked:\n  members.dob');
      expect(text).toContain('giveAccess.developer.real: members.ssn');
      discardPeriodicTasks();
    }));

    it('believes the answer more than the settings', async () => {
      fetched.mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers(),
        json: () => Promise.resolve({ resource: [{ ssn: '911' }] }),
      });
      build({
        ...given,
        exposed: [],
        tables: ['members'],
        call: 'claims/_table/members?limit=5',
      });
      await new Promise(done => setTimeout(done));
      fixture.detectChanges();
      expect(line()).toContain('exposedOne');
    });
  });

  it('tests by itself, also what must be refused, and keeps the answer', async () => {
    fetched.mockImplementation((url: string, { method }: RequestInit) =>
      Promise.resolve({
        status: method === 'GET' && url.includes('claims?') ? 200 : 401,
        json: () => Promise.resolve({ asked: url }),
      })
    );
    build({ ...MADE, refused: ['ssn_vault', 'plans'] });
    const page = fixture.componentInstance;
    await new Promise(done => setTimeout(done));
    expect(page.checkLines().map(({ key, light }) => [key, light])).toEqual([
      ['test.check.read.ok', 'ok'],
      ['test.check.write.refused', 'ok'],
      ['test.check.closed.refused', 'ok'],
    ]);
    expect(fetched.mock.lastCall?.[0]).toContain('_table/ssn_vault');
    fixture.detectChanges();
    expect(find('give-access-answer')?.textContent).toContain('"asked"');
    // The first call from outside does not take it away.
    log().flush({ resource: [{ id: 71 }], meta: {} });
    fixture.detectChanges();
    expect(find('give-access-calls')).not.toBeNull();
    expect(find('give-access-checks')).not.toBeNull();
  });

  it('leaves an API without tables alone until somebody asks', () => {
    build({ ...MADE, hasTables: false, tables: [], call: 'claims' });
    expect(fetched).not.toHaveBeenCalled();
    expect(find('give-access-test')).not.toBeNull();
  });

  it('asks without a record whether a key may write', async () => {
    fetched.mockImplementation((_: string, { method }: RequestInit) =>
      Promise.resolve({
        status: method === 'GET' ? 200 : 400,
        json: () => Promise.resolve({}),
      })
    );
    build({ ...MADE, level: 'change', readOnly: [] });
    const page = fixture.componentInstance;
    await new Promise(done => setTimeout(done));
    expect(page.checkLines().map(({ key }) => key)).toEqual([
      'test.check.mayWrite.ok',
      'test.check.read.ok',
    ]);
    expect(fetched).toHaveBeenCalledTimes(2);
    expect(fetched.mock.calls[0][1]).toMatchObject({
      method: 'POST',
      body: '{"resource":[]}',
    });
  });

  it('asks about the table it may write to, also when it reads another', async () => {
    fetched.mockImplementation((url: string, { method }: RequestInit) =>
      Promise.resolve({
        status: method === 'GET' ? 200 : url.endsWith('/notes') ? 400 : 401,
        json: () => Promise.resolve({}),
      })
    );
    build({
      ...MADE,
      level: 'change',
      tables: ['claims', 'notes'],
      readOnly: ['claims'],
    });
    const page = fixture.componentInstance;
    await new Promise(done => setTimeout(done));
    expect(
      page.checkLines().map(({ key, params }) => [key, params?.['table']])
    ).toEqual([
      ['test.check.mayWrite.ok', 'notes'],
      ['test.check.read.ok', 'claims'],
      ['test.check.write.refused', 'claims'],
    ]);
  });

  it('hands over a file with only what the key may use', () => {
    build(MADE);
    expect(fixture.componentInstance.files).toEqual([
      expect.objectContaining({ service: 'claims', who: { key: 9 } }),
    ]);
    TestBed.inject(DfServerAddressService).address.set('https://api.test');
    find('copy-texts-send')?.querySelector('button')?.click();
    fixture.detectChanges();
    expect(find('openapi-file')).not.toBeNull();
  });

  it('starts with a call from here while others cannot reach the server', () => {
    build(MADE);
    expect(fixture.componentInstance.texts.map(({ id }) => id)).toEqual([
      'curl',
      'javascript',
      'developer',
    ]);
  });

  it('has the table in the command that was tested last', async () => {
    fetched.mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers(),
      json: () => Promise.resolve({ resource: [] }),
    });
    build({ ...MADE, tables: ['claims', 'notes'], readOnly: [] });
    const page = fixture.componentInstance;
    const curl = () => page.texts.find(({ id }) => id === 'curl')?.text;
    await new Promise(done => setTimeout(done));
    expect(curl()).toContain('_table/claims?limit=5');
    page.chooseTable('notes');
    page.sendTest();
    await new Promise(done => setTimeout(done));
    expect(curl()).toContain('_table/notes?limit=5');
  });

  it('names what else comes masked, and keeps the text until it is known', () => {
    given.mockReturnValueOnce(throwError(() => new Error('off')));
    build(MADE);
    const page = fixture.componentInstance;
    expect(page.lacks()).toBe('failed');
    const column = { table: 'claims', name: 'member_id', format: 'number' };
    given.mockReturnValue(
      of(new Map([['claims', { masked: [column], real: [] }]]))
    );
    page.again.next(true);
    expect(given).toHaveBeenLastCalledWith({ key: 9 }, MADE.rows, true);
    expect(page.lacks()).toBeNull();
    expect(JSON.stringify(page['valueLists']())).toBe(
      '[[{"place":"claims.member_id"}],[]]'
    );
  });
});
