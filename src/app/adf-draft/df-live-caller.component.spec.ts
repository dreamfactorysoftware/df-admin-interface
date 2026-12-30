import { Clipboard } from '@angular/cdk/clipboard';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { computed, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { DfCallersService } from '../shared/access/df-callers.service';
import { DfServerAddressService } from '../shared/access/df-server-address.service';
import { DfKeyLinksService } from '../shared/key-link/df-key-links.service';
import { DfPaidReadsService } from '../shared/live/paid-reads.service';
import { DfPeopleService } from '../shared/rules/people.service';
import { DfRulesService } from '../shared/rules/df-rules.service';
import type { Limit, Runs } from '../shared/rules/rules.types';
import { DfSystemConfigDataService } from '../shared/services/df-system-config-data.service';
import { DfKeyTextService } from '../adf-apps/df-key-panel/key-text.service';
import { DfLiveCallerComponent } from './df-live-caller.component';
import { LiveNotes, Notes } from './live-notes';

/* eslint-disable @typescript-eslint/no-var-requires */
const EN = require('../../assets/i18n/en.json');
const RULES = require('../../assets/i18n/rules/en.json');
const DRAFT = require('../../assets/i18n/draft/en.json');
/* eslint-enable @typescript-eslint/no-var-requires */

const KEY = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const API = { id: 1, name: 'shop', label: 'Shop', kind: 'tables', on: true };
const READS = ['prices', 'members'];
const NOT = ['areas', 'branches', 'cities', 'deals', 'events', 'salaries'];
const HELD = 'plan';
const PERSONAL = ['members', 'salaries'];

describe('one caller that is live', () => {
  let fixture: ComponentFixture<DfLiveCallerComponent>;
  const copy = jest.fn((_: string) => true);
  const onlyHere = signal(false);
  let writes: string[] = [];
  let unread = false;
  let forSomebody: string[] = [];
  let runs: Runs = 0;
  let limit: Limit | null = null;

  const open = async (isNew: boolean, which = 'held') => {
    const verbs = (table: string | null) =>
      !runs && (!table || READS.includes(table))
        ? ['read', ...(table && writes.includes(table) ? ['change'] : [])]
        : [];
    const counts = { read: runs ? 0 : 2, create: 0, change: 0, delete: 0 };
    const book = {
      apis: [API],
      api: () => API,
      about: () => null,
      closed: (_: unknown, table: string) => table === 'salaries',
      kinds: (_: unknown, table: string) =>
        PERSONAL.includes(table) ? ['name'] : [],
      tables: () => ({ state: 'ready', names: [...NOT, ...READS].sort() }),
      rule: (_: string, __: unknown, table: string | null = null) => ({
        who: 'role:2',
        table,
        verbs: verbs(table),
        rows: 'all',
        callers: [],
        limit,
        span: table
          ? null
          : { of: 8, counts, filtered: 0, other: runs, names: READS },
        values:
          table === 'members'
            ? {
                real: [],
                covered: [],
                open: [],
                held: [],
                [which]: [{ column: HELD }],
              }
            : null,
      }),
      facts: {
        sheet: {
          roles: [{ id: 2, callers: [{ id: 'key:7', name: 'Dashboard' }] }],
        },
        values: {
          columns: (_: string, table: string) =>
            table === 'members'
              ? [
                  {
                    column: HELD,
                    kind: null,
                    gets: (who: string) =>
                      who === 'role:2' && {
                        way:
                          typeof sent['plan'] === 'number'
                            ? 'covered'
                            : 'nothing',
                        waits: which === 'held',
                        ...(which === 'left' && { chosen: true }),
                      },
                  },
                ]
              : [],
        },
      },
    };
    TestBed.configureTestingModule({
      imports: [
        DfLiveCallerComponent,
        HttpClientTestingModule,
        MatSnackBarModule,
        NoopAnimationsModule,
        RouterTestingModule,
        TranslocoTestingModule.forRoot({
          langs: { en: { ...EN, rules: RULES, draft: DRAFT } },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        { provide: Clipboard, useValue: { copy } },
        {
          provide: DfRulesService,
          useValue: {
            book: signal(book),
            sheet: signal({ hidden: { apis: 0, roles: 0, callers: 0 } }),
            state: signal('ready'),
            missing: signal([]),
            stand: signal(new Date()),
            readTables: jest.fn(),
          },
        },
        {
          provide: DfCallersService,
          useValue: {
            all: () =>
              of([{ keyId: 7, apiKey: KEY, active: true, roleActive: true }]),
          },
        },
        {
          provide: DfServerAddressService,
          useValue: {
            load: () => of(null),
            origin: () => 'http://localhost',
            forOthers: () =>
              onlyHere() ? 'https://YOUR_SERVER' : 'https://api.test',
            onlyHere,
            loaded: signal(true),
            address: signal(null),
            proposal: signal(null),
            wait: jest.fn(),
            left: signal(false),
            apply: (text: string) => text,
          },
        },
        {
          provide: DfKeyLinksService,
          useValue: { on: signal(false), known: computed(() => false) },
        },
        { provide: DfPeopleService, useValue: { all: () => of([]) } },
        { provide: DfPaidReadsService, useValue: { isAgreed: () => false } },
        {
          provide: DfKeyTextService,
          useValue: {
            read: jest.fn(() => of(unread ? null : { key: { apiKey: KEY } })),
            textOf: () =>
              `Dashboard\nhttp://localhost/api/v2\nHeader: ${KEY}\ncurl ${KEY}`,
          },
        },
        {
          provide: DfSystemConfigDataService,
          useValue: { environment$: of({ platform: { rules: {} } }) },
        },
      ],
    });
    if (isNew) {
      TestBed.inject(LiveNotes).begin({ keys: [7] } as unknown as Notes);
    }
    fixture = TestBed.createComponent(DfLiveCallerComponent);
    fixture.componentRef.setInput('id', 7);
    fixture.componentRef.setInput('notes', null);
    // The rules, the names and the caller come one after the other.
    fixture.detectChanges();
    await settle();
  };
  const at = (id: string): HTMLElement | null =>
    fixture.nativeElement.querySelector(`[data-testid="${id}"]`);
  const real = globalThis.fetch;
  let sent: Record<string, unknown> = {};
  const fetched = jest.fn((url: string, init?: RequestInit) => {
    const somebody =
      init?.method !== 'PATCH' &&
      forSomebody.some(table => url.includes(`/_table/${table}`));
    const reads =
      !somebody &&
      init?.method !== 'PATCH' &&
      READS.some(table => url.includes(`/_table/${table}`));
    const body = reads
      ? { resource: [{ id: 1, name: 'NAME_1', ...sent }] }
      : somebody
        ? { error: { message: 'This depends on who is signed in. Send it.' } }
        : {};
    return Promise.resolve({
      ok: reads,
      status: reads ? 200 : 403,
      statusText: '',
      text: () => Promise.resolve(JSON.stringify(body)),
      // The columns that do not come as they are stored.
      headers: { get: () => Object.keys(sent).join() || null },
    });
  });
  const asked = () =>
    fetched.mock.calls
      .filter(([, init]) => init?.method !== 'PATCH')
      .map(([url]) => /_table\/(\w+)/.exec(url)?.[1]);
  const changed = () =>
    fetched.mock.calls.flatMap(([url, init]) =>
      init?.method === 'PATCH' ? [/_table\/(\w+)/.exec(url)?.[1]] : []
    );
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      await new Promise(done => setTimeout(done));
      fixture.detectChanges();
    }
  };

  afterEach(() => {
    globalThis.fetch = real;
    sent = {};
    writes = [];
    unread = false;
    forSomebody = [];
    runs = 0;
    limit = null;
  });
  beforeEach(() => {
    globalThis.fetch = fetched as unknown as typeof fetch;
    fetched.mockClear();
    copy.mockClear();
    onlyHere.set(false);
  });

  it('tries first what is personal, and names what it left out', async () => {
    await open(true);
    expect(asked()).toEqual([
      'members',
      'prices',
      'salaries',
      'areas',
      'branches',
      'cities',
      'deals',
    ]);
    expect(at('live-result')?.textContent?.trim()).toMatch(
      /^Tried \d\d:\d\d: 2 tables answer\. A change to members was refused\. Refused: salaries, areas, and 3 more\.$/
    );
    const told = at('live-told')?.textContent;
    expect(told).toContain('Answered: members and prices.');
    expect(told).toContain(
      'Reading refused, 403: salaries, areas, branches, cities, and deals.'
    );
    expect(told).toContain('Changing refused, 403: members.');
    expect(told).toContain('Not tried: events. One try reads 3 tables');
    expect((at('live-told') as HTMLDetailsElement).open).toBe(false);
    expect(at('live-answer')?.textContent).toContain('NAME_1');
  });

  it('says which table needs somebody who is signed in', async () => {
    forSomebody = ['members'];
    await open(true);
    const said = at('live-result')?.textContent;
    expect(said).toContain('1 table answers.');
    expect(said).toContain('Rows of members come only for a signed-in person');
    expect(said).toContain('Refused: salaries, areas, and 3 more.');
    expect(fixture.nativeElement.textContent).not.toContain(
      'not as it should be'
    );
  });

  it('gives an example of one covered column without its name twice', async () => {
    sent = { name: 'NAME_1' };
    await open(true);
    expect(at('live-answer')?.textContent).toContain(
      'name arrives covered, for example as "NAME_1".'
    );
  });

  it('shows that what is only read cannot be changed', async () => {
    writes = ['members'];
    await open(true);
    expect(changed()).toEqual(['prices']);
    expect(at('live-result')?.textContent).toContain(
      'A change to prices was refused.'
    );
  });

  it('says that it may run procedures, and nothing about tables', async () => {
    runs = 2;
    await open(false);
    expect(fixture.nativeElement.textContent).toContain('runs 2 procedures');
    expect(fixture.nativeElement.textContent).not.toContain('gets nothing');
  });

  it('gives no number where it may run every procedure, and names each limit', async () => {
    runs = 'procedures';
    limit = {
      rate: 30,
      period: 'minute',
      more: [{ rate: 500, period: 'day' }],
    };
    await open(false);
    expect(
      fixture.nativeElement.querySelector('[data-testid=live-title]')
        .textContent
    ).toContain(
      'Dashboard runs every procedure, at most 30 calls a minute, at most 500 calls a day'
    );
  });

  it('never tries a change that is allowed', async () => {
    writes = [...READS];
    await open(true);
    expect(changed()).toEqual([]);
    expect(at('live-result')?.textContent).toContain(
      'It may change members and prices, so changing was not tried.'
    );
  });

  it('reads no row when the page is opened later, until somebody asks', async () => {
    await open(false);
    expect(asked()).toEqual([]);
    // Nobody has seen what comes in its place.
    expect(at('live-answer')?.textContent).toContain('plan is held back');
    expect(at('live-answer')?.textContent).not.toContain('empty');
    at('live-try')?.click();
    await settle();
    expect(asked()).toContain('members');
  });

  it.each([
    ['***', 'nothing'],
    [-14738, 'covered'],
  ])('says how a held column came: %s', async (plan, said) => {
    sent = { plan };
    await open(true);
    const text = at('live-answer')?.textContent;
    expect(text).toContain(said);
    expect(text).toContain('plan is held back until somebody decides');
  });

  it('counts an id with another number as covered where that was chosen', async () => {
    sent = { plan: -14738 };
    await open(true, 'left');
    const text = at('live-answer')?.textContent;
    expect(text).toContain('plan arrives covered');
    expect(text).not.toContain('until somebody decides');
  });

  it('waits for nobody where it was chosen that the caller gets nothing', async () => {
    sent = { plan: '***' };
    await open(true, 'left');
    const text = at('live-answer')?.textContent;
    expect(text).toContain('Nothing of plan arrives.');
    expect(text).not.toContain('until somebody decides');
  });

  it('begins with the call: the key is covered here and is in the copy', async () => {
    await open(false);
    expect(at('live-call')?.textContent).toContain(
      'http://localhost/api/v2/shop/_table/members?limit=5'
    );
    expect(fixture.nativeElement.textContent).not.toContain(KEY);
    at('live-call-copy')?.click();
    expect(copy.mock.lastCall?.[0]).toContain(KEY);
    at('live-key-copy')?.click();
    expect(copy).toHaveBeenLastCalledWith(KEY);
  });

  it('copies the text for others as it stands there, without the key', async () => {
    await open(false);
    at('live-copy')?.click();
    const text = copy.mock.lastCall?.[0] ?? '';
    expect(text).toBe(at('live-message')?.textContent);
    expect(text).toContain('Header: YOUR_API_KEY');
    expect(text).toContain('The key comes to you separately.');
    expect(text).not.toContain(KEY);
  });

  it('has the message at once, with a gap for the address nobody has said', async () => {
    onlyHere.set(true);
    await open(false);
    expect(at('live-message')?.textContent).toContain(
      'https://YOUR_SERVER/api/v2'
    );
    at('live-copy')?.click();
    expect(copy.mock.lastCall?.[0]).toContain('https://YOUR_SERVER/api/v2');
  });

  it('has no message where what it says could not be read', async () => {
    unread = true;
    await open(false);
    expect(at('live-message')).toBeNull();
    expect(at('live-copy')).toBeNull();
    expect(at('live-message-lacks')?.textContent).toContain('not complete');
  });

  it('has the code for a web page, and says that the key can be read there', async () => {
    await open(false);
    at('live-web')?.click();
    await settle();
    expect(at('live-web-address')?.textContent).toContain(
      'Everybody who opens the page can read this key.'
    );
    expect(at('live-web-code')?.textContent).toContain('await fetch(');
    expect(at('live-web-code')?.textContent).not.toContain(KEY);
    at('live-web-copy')?.click();
    expect(copy.mock.lastCall?.[0]).toContain(KEY);
  });

  it('asks where the web page is only after a press', async () => {
    await open(false);
    expect(at('live-web-address')).toBeNull();
    at('live-web')?.click();
    await settle();
    expect(at('live-web')?.getAttribute('aria-expanded')).toBe('true');
    expect(at('live-web-address')).not.toBeNull();
  });
});
