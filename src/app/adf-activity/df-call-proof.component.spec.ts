import { Clipboard } from '@angular/cdk/clipboard';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { DfCallersService } from '../shared/access/df-callers.service';
import { DfServerAddressService } from '../shared/access/df-server-address.service';
import { aCaller } from '../shared/calls/calls-testing';
import { DfRulesService } from '../shared/rules/df-rules.service';
import type { Api, Tables } from '../shared/rules/rules.types';
import { DfUserDataService } from '../shared/services/df-user-data.service';
import { UserSession } from '../shared/types/user';
import { DfCallProofComponent } from './df-call-proof.component';

/* eslint-disable @typescript-eslint/no-var-requires */
const langs = {
  en: {
    ...require('../../assets/i18n/en.json'),
    stop: require('../../assets/i18n/stop/en.json'),
    rules: require('../../assets/i18n/rules/en.json'),
  },
};
/* eslint-enable @typescript-eslint/no-var-requires */

const claims: Api = {
  id: 1,
  name: 'claims',
  label: 'Claims',
  type: 'mysql',
  kind: 'tables',
  on: true,
  tables: 2,
};

describe('DfCallProofComponent', () => {
  const copied = jest.fn(() => true);
  const readTables = jest.fn();
  let list: Tables;
  let component: string;
  let asked: string[];
  let neverUsed: boolean;
  let service: string | null;
  let limited: boolean;
  let rulesState: string;
  let accessKnown: boolean;
  let answer: (
    url: string,
    key: string | undefined
  ) => [number, unknown, string?];

  beforeEach(() => {
    readTables.mockClear();
    list = { state: 'ready', names: ['members', 'vault'] };
    component = '_table/members/*';
    service = 'claims';
    limited = false;
    rulesState = 'ready';
    accessKnown = true;
  });

  function create(api: Partial<Api>, inputs: object = {}) {
    const rules = {
      apis: signal([{ ...claims, ...api }]),
      tables: () => list,
      state: signal(rulesState),
      book: computed(() => null),
      readTables,
    };
    TestBed.configureTestingModule({
      imports: [
        DfCallProofComponent,
        TranslocoTestingModule.forRoot({
          langs,
          preloadLangs: true,
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
        }),
      ],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: DfRulesService, useValue: rules },
        {
          provide: DfCallersService,
          useValue: {
            all: () =>
              of([
                aCaller({
                  apiKey: 'secret',
                  neverUsed,
                  accessKnown,
                  rows: accessKnown
                    ? aCaller().rows.map(row => ({
                        ...row,
                        service,
                        component,
                      }))
                    : [],
                }),
              ]),
          },
        },
        {
          provide: DfServerAddressService,
          useValue: { load: () => of(null), origin: () => 'https://x' },
        },
        { provide: Clipboard, useValue: { copy: copied } },
      ],
    });
    TestBed.inject(DfUserDataService).userData = {
      isSysAdmin: true,
      isRootAdmin: !limited,
      roleId: 5,
    } as UserSession;
    const fixture = TestBed.createComponent(DfCallProofComponent);
    Object.entries({ keyId: 4, ...inputs }).forEach(([name, value]) =>
      fixture.componentRef.setInput(name, value)
    );
    const el: HTMLElement = fixture.nativeElement;
    const settle = async () => {
      for (let i = 0; i < 6; i++) {
        fixture.detectChanges();
        TestBed.inject(HttpTestingController)
          .match(({ url }) => url.includes('data_masking'))
          .forEach(call => call.flush({ resource: [] }));
        await new Promise(done => setTimeout(done));
      }
      fixture.detectChanges();
    };
    const get = (id: string) =>
      el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    return {
      settle,
      get,
      text: (id: string) =>
        get(id)?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
      press: async (id: string) => {
        get(id)?.click();
        await settle();
      },
    };
  }

  beforeEach(() => {
    jest.clearAllMocks();
    asked = [];
    neverUsed = false;
    answer = (url, key) =>
      key !== 'secret'
        ? [400, { error: { message: 'no key' } }]
        : url.includes('vault')
          ? [401, { error: { message: 'no' } }]
          : [200, { resource: [{ id: 1, name: '\u2022\u2022' }] }, 'name'];
    global.fetch = jest.fn((url: string, init: RequestInit) => {
      asked.push(url);
      const headers = init.headers as Record<string, string>;
      const [status, body, masked] = answer(
        url,
        headers['X-DreamFactory-API-Key']
      );
      return Promise.resolve({
        ok: status < 400,
        status,
        statusText: '',
        text: () => Promise.resolve(JSON.stringify(body)),
        headers: { get: () => masked ?? null },
      });
    }) as never;
  });

  it('asks by itself on a page of its own, and says what came', async () => {
    const page = create({}, { page: true });
    await page.settle();
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain('claims/_table/members?limit=2');
    expect(page.text('proof-title')).toContain(
      'Claims dashboard gets a row of members as JSON'
    );
    expect(page.text('proof-lead')).toMatch(/^Tried at .*, as its role says\./);
  });

  it('asks nothing by itself on the page of a key', async () => {
    const page = create({});
    await page.settle();
    expect(asked).toEqual([]);
    expect(page.text('proof-answer')).toContain('Not tried yet.');
  });

  it('shows the first answer on the page of a key nobody has used', async () => {
    neverUsed = true;
    const page = create({});
    await page.settle();
    expect(asked).toHaveLength(1);
  });

  it('shows that it is refused, the way back, and what to send on', async () => {
    const page = create({}, { page: true });
    await page.settle();
    await page.press('proof-forbidden');
    expect(asked[1]).toContain('claims/_table/vault');
    expect(page.text('proof-title')).toContain(
      'Claims dashboard gets nothing from vault'
    );
    expect(page.text('proof-summary')).toContain(
      'Claims dashboard read members as JSON, and the server refused it vault. name came covered.'
    );
    await page.press('proof-back');
    expect(asked).toHaveLength(2);
    expect(page.text('proof-title')).toContain('members');
  });

  it('offers every table it may not read, and names all that refused', async () => {
    list = { state: 'ready', names: ['members', 'vault', 'wages'] };
    const page = create({}, { page: true });
    await page.settle();
    const box = page.get('proof-table') as HTMLSelectElement;
    const groups = Array.from(box.querySelectorAll('optgroup')).map(one => [
      one.label,
      one.querySelectorAll('option').length,
    ]);
    expect(groups).toEqual([
      ['It reads', 1],
      ['Not for it', 2],
    ]);
    answer = url =>
      url.includes('members') ? [200, { resource: [{ id: 1 }] }] : [401, {}];
    for (const name of ['vault', 'wages']) {
      box.value = `claims/${name}`;
      box.dispatchEvent(new Event('change'));
      await page.settle();
    }
    expect(page.text('proof-summary')).toContain(
      'the server refused it vault and wages.'
    );
    expect(page.text('status-meaning')).toBe(
      '401: the key is good, the role does not allow it.'
    );
  });

  it('says what the number stands for where no key was sent', async () => {
    const page = create({}, { page: true });
    await page.settle();
    expect(page.get('status-meaning')).toBeNull();
    await page.press('proof-as-none');
    expect(page.text('status-meaning')).toBe('400: no key was sent.');
  });

  it('says so when the answer is not what the role says', async () => {
    answer = () => [401, {}];
    const page = create({}, { page: true });
    await page.settle();
    expect(page.text('proof-lead')).toContain('not what its role says');
  });

  it('calls without a key, and with a wrong one', async () => {
    const page = create({}, { page: true });
    await page.settle();
    await page.press('proof-as-none');
    expect(page.text('proof-title')).toContain('Without a key, nothing');
    await page.press('proof-as-wrong');
    expect(page.text('proof-title')).toContain('A wrong key gets nothing');
    expect(asked).toHaveLength(3);
  });

  describe('of a database that costs money per use', () => {
    it.each([
      ['as the server says', { charged: true }],
      ['by its type, where the server does not say', { type: 'snowflake' }],
    ])('reads nothing before somebody agrees, %s', async (_, api) => {
      const page = create(api, { page: true });
      await page.settle();
      expect(asked).toEqual([]);
      expect(page.text('proof-costs')).toContain(
        'Each try reads rows from Claims. That can cost money.'
      );
      expect(page.get('proof-forbidden')).toBeNull();
      // Not without the tick, nor by choosing who asks.
      await page.press('proof-try');
      await page.press('proof-as-none');
      expect(asked).toEqual([]);

      page.get('proof-know')?.querySelector('input')?.click();
      await page.settle();
      await page.press('proof-try');
      expect(asked).toHaveLength(1);
      expect(page.get('proof-costs')).toBeNull();
    });

    it('says that its tables were not read, not that there are none', async () => {
      list = { state: 'unread', names: [] };
      component = '_table/*';
      const page = create({ charged: true });
      await page.settle();
      expect(page.get('proof-nothing')).toBeNull();
      expect(readTables).not.toHaveBeenCalled();
      await page.press('proof-read');
      expect(readTables).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'claims' }),
        true
      );
    });

    it('is read where the server says that it costs nothing', async () => {
      const page = create(
        { charged: false, type: 'snowflake' },
        { page: true }
      );
      await page.settle();
      expect(asked).toHaveLength(1);
    });
  });

  describe('where it reads no table that is known here', () => {
    const says = async (api: Partial<Api> = {}, inputs: object = {}) => {
      const page = create(api, inputs);
      await page.settle();
      expect(asked).toEqual([]);
      return page.text('proof-nothing');
    };

    it('says that it reads none when that was read', async () => {
      const nothing = langs.en.stop.proof.nothing.replace(
        '{{name}}',
        'Claims dashboard'
      );
      component = '_proc/*';
      expect(await says()).toBe(nothing);
      // Whoever sees every API knows it of a role for all of them, too.
      TestBed.resetTestingModule();
      [service, component] = [null, '*'];
      list = { state: 'ready', names: [] };
      expect(await says()).toBe(nothing);
    });

    it.each([
      ['the API is not in the list', () => (service = '#7')],
      ['the APIs could not be read', () => (rulesState = 'failed')],
      ['its role could not be read', () => (accessKnown = false)],
      [
        'its role is for every API, and not all of them are in the list',
        () => {
          [service, component, limited] = [null, '*', true];
          list = { state: 'ready', names: [] };
        },
      ],
      [
        'the API does not say what it has',
        () => {
          component = '_table/*';
          list = { state: 'failed', names: [] };
        },
      ],
    ])('says that it is not known: %s', async (_, set) => {
      set();
      expect(await says(rulesState === 'failed' ? { name: 'other' } : {})).toBe(
        'The tables of Claims dashboard could not be read.'
      );
    });
  });
});
