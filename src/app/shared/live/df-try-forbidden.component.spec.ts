import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { DfRulesService } from '../rules/df-rules.service';
import { DfTryForbiddenComponent } from './df-try-forbidden.component';

/* eslint-disable-next-line @typescript-eslint/no-var-requires */
const EN = require('../../../assets/i18n/en.json');

describe('DfTryForbiddenComponent', () => {
  const real = globalThis.fetch;
  let status = 401;
  const fetched = jest.fn((_: string, __?: RequestInit) =>
    Promise.resolve({
      ok: status < 400,
      status,
      statusText: '',
      text: () => Promise.resolve('{}'),
      headers: { get: () => null },
    })
  );
  beforeEach(() => {
    status = 401;
    fetched.mockClear();
    globalThis.fetch = fetched as unknown as typeof fetch;
  });
  afterEach(() => (globalThis.fetch = real));

  async function create(
    reads: string[],
    charged = false,
    changes: string[] = []
  ) {
    const shop = {
      id: 1,
      name: 'shop',
      label: 'Shop',
      kind: 'tables',
      on: true,
      charged,
    };
    TestBed.configureTestingModule({
      imports: [
        DfTryForbiddenComponent,
        HttpClientTestingModule,
        RouterTestingModule,
        TranslocoTestingModule.forRoot({
          langs: { en: EN },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        {
          provide: DfRulesService,
          useValue: {
            book: signal({
              apis: [shop],
              tables: () => ({ names: ['areas', 'members', 'prices'] }),
              closed: () => false,
              kinds: (_: unknown, table: string) =>
                table === 'members' ? ['name'] : [],
              rule: (_: string, __: unknown, table?: string) => ({
                verbs: [
                  ...(table && reads.includes(table) ? ['read'] : []),
                  ...(table && changes.includes(table) ? ['change'] : []),
                ],
                span: { counts: { read: reads.length } },
              }),
            }),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(DfTryForbiddenComponent);
    fixture.componentRef.setInput('keyId', 7);
    fixture.componentRef.setInput('apiKey', 'secret');
    const settle = async () => {
      for (let i = 0; i < 4; i++) {
        fixture.detectChanges();
        await new Promise(done => setTimeout(done));
      }
      fixture.detectChanges();
    };
    await settle();
    const at = (id: string) =>
      (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
        `[data-testid="${id}"]`
      );
    return {
      at,
      text: (id: string) => at(id)?.textContent?.replace(/\s+/g, ' ').trim(),
      press: async (act = 'try') => {
        at(`forbidden-${act}`)?.click();
        await settle();
      },
      pick: async (table: string) => {
        const box = at('forbidden-table') as HTMLSelectElement;
        box.value = `shop/${table}`;
        box.dispatchEvent(new Event('change'));
        await settle();
      },
      shown: () => (at('forbidden-table') as HTMLSelectElement).value,
    };
  }

  it('begins with a sensitive table and names each that refused', async () => {
    const { text, press, pick, shown } = await create(['prices']);
    expect(fetched).not.toHaveBeenCalled();
    expect(shown()).toBe('shop/members');
    await press();
    await pick('areas');
    await press();
    expect(fetched.mock.calls.map(([url]) => url)).toEqual([
      expect.stringContaining('shop/_table/members?limit=1'),
      expect.stringContaining('shop/_table/areas?limit=1'),
    ]);
    expect(text('forbidden-tried')).toBe(
      'areas: reading refused, 401members: reading refused, 401'
    );
    expect(text('status-meaning')).toContain('the role does not allow it');
  });

  it('stays on the table that was tried', async () => {
    const { press, shown } = await create(['prices']);
    await press();
    expect(shown()).toBe('shop/members');
  });

  it('tries a change without a record where a change is refused', async () => {
    const { at, text, press, pick } = await create(['prices']);
    await pick('prices');
    // It reads this one, so reading is nothing to refuse.
    expect(at('forbidden-try')).toBeNull();
    await press('change');
    expect(fetched).toHaveBeenCalledTimes(1);
    const [url, init] = fetched.mock.calls[0];
    expect(url).toMatch(/shop\/_table\/prices$/);
    expect(init).toMatchObject({ method: 'PATCH', body: '{"resource":[]}' });
    expect(text('forbidden-tried')).toBe('prices: changing refused, 401');
  });

  it('offers no change that would be let in, and says so', async () => {
    const { at, text } = await create(['prices', 'members'], false, ['prices']);
    const box = at('forbidden-table') as HTMLSelectElement;
    expect(Array.from(box.options).map(({ value }) => value)).toEqual([
      'shop/areas',
      'shop/members',
    ]);
    expect(text('forbidden-may')).toBe(
      'It may change prices, so that was not tried.'
    );
  });

  it('says so when an answer comes all the same', async () => {
    status = 200;
    const { text, press } = await create(['prices']);
    await press();
    expect(text('forbidden-tried')).toContain('reading answered, 200');
    expect(text('forbidden-tried')).toContain('not as it should be');
  });

  it('has nothing to press where nothing is refused, or a call can cost money', async () => {
    const every = ['areas', 'members', 'prices'];
    const all = await create(every, false, every);
    expect(all.at('forbidden-try')).toBeNull();
    expect(all.at('forbidden-change')).toBeNull();
    expect(all.text('forbidden-none')).toContain('nothing to refuse');
    TestBed.resetTestingModule();
    const charged = await create(['prices'], true);
    expect(charged.at('forbidden-try')).toBeNull();
    expect(charged.at('forbidden-change')).toBeNull();
    expect(charged.text('forbidden-none')).toContain('costs money');
  });
});
