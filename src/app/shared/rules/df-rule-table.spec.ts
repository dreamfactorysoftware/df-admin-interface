import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule, Translation } from '@ngneat/transloco';
import { DfCellOpenComponent } from './df-cell-open.component';
import { DfRuleTableComponent, shared } from './df-rule-table.component';
import { RuleBook } from './rule-book';
import { RULE_FIXTURES, RuleFixtureName, bookOf } from './rules.fixture';
import type { Limit } from './rules.types';

/* eslint-disable @typescript-eslint/no-var-requires */
const EN: Translation = require('../../../assets/i18n/en.json');
const RULES: Translation = require('../../../assets/i18n/rules/en.json');
/* eslint-enable @typescript-eslint/no-var-requires */

function set() {
  TestBed.configureTestingModule({
    imports: [
      DfRuleTableComponent,
      DfCellOpenComponent,
      RouterTestingModule,
      TranslocoTestingModule.forRoot({
        langs: { en: { ...EN, rules: RULES } },
        translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
        preloadLangs: true,
      }),
    ],
  });
}

describe('DfRuleTableComponent', () => {
  // Not known to the test browser.
  beforeAll(() => (Element.prototype.scrollIntoView = jest.fn()));

  let fixture: ComponentFixture<DfRuleTableComponent>;

  function show(
    name: RuleFixtureName,
    inputs: Partial<Record<keyof DfRuleTableComponent, unknown>> = {},
    width = 1344
  ) {
    set();
    fixture = TestBed.createComponent(DfRuleTableComponent);
    fixture.componentRef.setInput('book', bookOf(RULE_FIXTURES[name]));
    for (const [key, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(key, value);
    }
    fixture.componentInstance['width'].set(width);
    fixture.detectChanges();
  }
  const page = () => fixture.nativeElement as HTMLElement;
  const text = (one: Element | null | undefined) =>
    one?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const row = (name: string) =>
    Array.from(page().querySelectorAll('tbody tr')).find(
      tr => text(tr.querySelector('th')).replace(/^[+-] ?/, '') === name
    );
  const heads = () => Array.from(page().querySelectorAll('thead th')).map(text);

  it('says how many columns are undecided, also where the mark says else', () => {
    const kept = RULE_FIXTURES.small.data!;
    const tables = kept.tables;
    kept.tables = tables.map(one =>
      one.table === 'customer'
        ? { ...one, open: { columns: ['ref'], by: { 'role:4': 'real' } } }
        : one
    );
    try {
      show('small');
      expect(text(row('customer'))).toContain('1 column undecided');
      expect(text(row('customer'))).toContain('no reason yet');
      // Once: here the mark says it.
      const archive = text(row('customer_archive'));
      expect(archive.split('undecided').length - 1).toBe(1);
    } finally {
      kept.tables = tables;
    }
  });

  it('reads across as sentences: who, which table, with what in clear', () => {
    show('small');
    expect(heads()[1]).toContain('Order dashboard and Data agent read');
    expect(text(row('customer'))).toContain('with real names, birth dates');
    // Each table that has covered columns says how many.
    expect(text(row('customer'))).toContain('1 column covered');
    expect(text(row('address')?.querySelector('.soft'))).toBe(
      '2 columns covered'
    );
    expect(text(row('customer'))).toContain('no reason yet');
    expect(text(row('loan'))).toContain('adds and changes too');
    expect(page().querySelector('table')?.getAttribute('role')).toBe('grid');
  });

  it('never says that somebody who runs procedures changes nothing', () => {
    const book = bookOf(RULE_FIXTURES.small);
    const { span } = book.facts.rights;
    show('small', {
      book: new RuleBook({
        ...book.facts,
        rights: {
          ...book.facts.rights,
          span: (role, api) => {
            const own = span(role, api);
            return own && { ...own, other: 2 };
          },
        },
      }),
    });
    expect(page().textContent).not.toMatch(/changes? nothing/);
    expect(page().textContent).toMatch(/runs? \d+ procedures\./);
  });

  it('says under the name how much a caller may call', () => {
    const made = JSON.parse(JSON.stringify(RULE_FIXTURES.small));
    const book = bookOf(made);
    const [seat] = book.seats;
    const limits = new Map<number, Limit>([
      [seat.role.id, { rate: 1200, period: 'hour' }],
    ]);
    show('small', { book: new RuleBook({ ...book.facts, limits }) });
    const said = heads().filter(one => one.includes('at most'));
    expect(said).toHaveLength(1);
    expect(said[0]).toContain('at most 1,200 calls an hour');
  });

  it('counts the limits of a caller that has several', () => {
    const book = bookOf(RULE_FIXTURES.small);
    const limits = new Map<number, Limit>([
      [
        book.seats[0].role.id,
        {
          rate: 1200,
          period: 'hour',
          more: [{ rate: 9000, period: 'day' }],
        },
      ],
    ]);
    show('small', { book: new RuleBook({ ...book.facts, limits }) });
    expect(heads().filter(one => one.includes('2 limits'))).toHaveLength(1);
  });

  it('names the agents that come in with a key under its name', () => {
    const made = JSON.parse(JSON.stringify(RULE_FIXTURES.small));
    for (const one of made.answer?.callers ?? []) one.through = [];
    const book = bookOf(made);
    const [seat] = book.seats;
    seat.callers[0].through = ['Office agent', seat.callers[0].name];
    show('small', { book });
    const said = heads().filter(one => one.includes('AI agents through'));
    expect(said).toHaveLength(1);
    expect(said[0]).toContain('AI agents through Office agent');
  });

  it('shows a draft as a last column that somebody can go on with', () => {
    const book = bookOf(RULE_FIXTURES.small);
    show('small', {
      draft: {
        book,
        who: book.seats[0].who,
        name: 'Kiosk',
        more: 1,
        door: { path: '/draft', query: { d: '1' } },
      },
    });
    const last = heads().slice(-1)[0];
    expect(last).toContain('Kiosk');
    expect(last).toContain('draft');
    expect(last).toContain('with 1 more');
    const link = page().querySelector('thead [data-testid=rules-go-on]');
    expect(link?.getAttribute('href')).toBe('/draft?d=1');
  });

  it('opens a table that nobody reads from its own row', () => {
    show('small');
    const opened = jest.fn();
    fixture.componentInstance.opened.subscribe(opened);
    const closed = page().querySelector<HTMLButtonElement>(
      '[data-testid=rules-closed]'
    );
    expect(closed?.getAttribute('aria-expanded')).toBe('false');
    closed?.click();
    expect(opened).toHaveBeenCalledWith({
      api: expect.anything(),
      table: 'card_vault',
      who: 'role:4',
    });
  });

  it('says once what a caller writes alike to all it reads', () => {
    const fixture = JSON.parse(
      JSON.stringify(RULE_FIXTURES.small)
    ) as typeof RULE_FIXTURES.small;
    for (const table of fixture.sheet.tables ?? []) {
      for (const role of Object.keys(table.can)) {
        if (table.can[role].includes('r')) table.can[role] = 'rcu';
      }
    }
    show('small', { book: bookOf(fixture) });
    const rows = Array.from(page().querySelectorAll('tbody')).map(text);
    expect(rows.join()).not.toContain('adds and changes too');
    const foot = text(page().querySelector('tfoot'));
    expect(foot).toMatch(/^adds? to and changes? all of them\./);
  });

  it('keeps it beside the tables where they differ', () => {
    show('small');
    expect(text(page().querySelector('tfoot'))).not.toContain('all of them.');
  });

  it('leads from the line of an API to its page', () => {
    const door = { path: '/api/7', query: { tab: 'data' }, text: 'Open' };
    const [{ name }] = bookOf(RULE_FIXTURES.small).apis;
    show('small', { notes: new Map([[name, { door }]]) });
    const link = page().querySelector('tbody a');
    expect(link?.getAttribute('href')).toBe('/api/7?tab=data');
    expect(link?.getAttribute('aria-label')).toMatch(/^Open: ./);
  });

  it('says across the row where no key gets anything', () => {
    show('small');
    const closed = row('card_vault');
    expect(closed?.classList).toContain('closed');
    expect(text(closed)).toContain('No key reads card_vault');
  });

  it('claims no proof where nothing was tried', () => {
    show('plain');
    expect(page().querySelector('.closed df-mark')).toBeNull();
    expect(page().querySelector('df-mark .on')).toBeNull();
    expect(text(page())).toContain(
      'This is what the roles say, not the result of a try.'
    );
  });

  it('names what somebody with fewer rights is not shown', () => {
    show('limited');
    expect(text(page())).toContain('What is covered is not shown to you.');
  });

  it('counts, by groups of equal rights, on a large server', () => {
    show('large');
    expect(heads().some(head => /9 Branch app/.test(head))).toBe(true);
    expect(text(row('Orders 8'))).toContain('3 of 8');
    // 14 APIs, not 212 tables.
    expect(page().querySelectorAll('tbody tr').length).toBe(14);
  });

  it('gives no mark without its word on the page', () => {
    show('large');
    const quiet = page().querySelectorAll('tbody .un');
    expect(quiet.length).toBeGreaterThan(0);
    const legend = text(page().querySelector('.legend .word'));
    expect(['no reason yet', 'columns undecided']).toContain(legend);
    expect(page().querySelectorAll('.legend .un')).toHaveLength(1);
  });

  it('says what a call without a key gets: a column, or the last line', () => {
    show('small');
    expect(heads().at(-1)).toBe('Without a key');
    const last = page().querySelector('tfoot td:last-child');
    expect(text(last)).toContain('nothing');
    expect(last?.querySelector('.on')).not.toBeNull();
    // Every row is as wide as the head.
    for (const tr of Array.from(page().querySelectorAll('tr'))) {
      const cells = Array.from(tr.children) as HTMLTableCellElement[];
      expect(cells.reduce((n, { colSpan }) => n + colSpan, 0)).toBe(
        heads().length
      );
    }
    TestBed.resetTestingModule();
    show('large');
    expect(heads().at(-1)).not.toBe('Without a key');
    expect(text(page().querySelector('tfoot th'))).toBe(
      'Without a key: nothing'
    );
  });

  it('puts a group in front by a button, not only by a letter', () => {
    show('large');
    const pin = jest.fn();
    fixture.componentInstance.pin.subscribe(pin);
    page().querySelector<HTMLButtonElement>('thead .pin')?.click();
    expect(pin).toHaveBeenCalledWith({ id: 'role:2', on: true });
  });

  it('marks the row whose cell stands open above', () => {
    show('small');
    const api = bookOf(RULE_FIXTURES.small).api('orders');
    fixture.componentRef.setInput('at', {
      api,
      table: 'customer',
      who: 'role:4',
    });
    fixture.detectChanges();
    expect(page().querySelectorAll('tbody tr.at')).toHaveLength(1);
    expect(row('customer')?.classList).toContain('at');
    expect(row('customer')?.querySelectorAll('.w.at')).toHaveLength(1);
  });

  it('leaves the row in focus in the page, and the list as long as it was', () => {
    show('large');
    const table = fixture.componentInstance;
    for (const api of bookOf(RULE_FIXTURES.large).apis) table.toggleApi(api);
    fixture.detectChanges();
    const all = table.rows().length;
    expect(all).toBeGreaterThan(200);
    table['view'].set({ top: 3000, height: 800 });
    fixture.detectChanges();
    const drawn = page().querySelectorAll('tbody tr:not(.space)').length;
    expect(drawn).toBeLessThan(all);
    expect(page().querySelector('[tabindex="0"][data-r]')).not.toBeNull();
    expect(table.before() + table.after() + drawn * 32).toBe(all * 32);
  });

  it('says why it is empty instead of leaving lines without words', () => {
    show('small');
    const { facts } = bookOf(RULE_FIXTURES.small);
    const empty = (hidden: number) => {
      const sheet = { ...facts.sheet, apis: [], roles: [] };
      sheet.hidden = { apis: hidden, roles: 0, callers: 0 };
      fixture.componentRef.setInput('book', new RuleBook({ ...facts, sheet }));
      fixture.detectChanges();
      return text(page().querySelector('tbody'));
    };
    expect(empty(0)).toBe('No data yet');
    expect(empty(3)).toBe('None of the data here is yours');
    expect(page().querySelector('.space')).toBeNull();
    expect(heads()).toEqual([expect.stringContaining('Data'), 'No caller yet']);
  });

  it('opens a group in place', () => {
    show('large');
    const before = heads().length;
    const group = Array.from(
      page().querySelectorAll<HTMLButtonElement>('thead .turn')
    ).find(b => /others/.test(text(b)));
    expect(group?.getAttribute('aria-expanded')).toBe('false');
    group?.click();
    fixture.detectChanges();
    expect(heads().length).not.toBe(before);
  });

  it('draws a table asked for large, with who gets it by name', () => {
    show('large', { found: { api: 'orders', table: 'customer' } });
    const found = page().querySelector('tr.found');
    expect(text(found)).toContain('customer');
    expect(text(found)).toContain('5 AI assistant');
    // The rest of its API in one line.
    expect(text(page())).toContain('7 other tables');
  });

  it('asks for one of so many callers', () => {
    show('roles');
    expect(text(page().querySelector('.many'))).toContain('300 callers');
  });

  it.each([
    ['personal' as const, 'customer', 'price'],
    ['broken' as const, 'payment', 'customer'],
  ])('only what is %s', (only, there, gone) => {
    show('small', { only });
    expect(row(there)).toBeDefined();
    expect(row(gone)).toBeUndefined();
  });

  it('one caller at a time on a phone, as sentences', () => {
    show('small', {}, 358);
    expect(page().querySelector('table')).toBeNull();
    expect(text(page().querySelector('h2'))).toContain('Order dashboard');
    const choice = page().querySelector('select') as HTMLSelectElement;
    expect(choice.options.length).toBe(3);
    choice.value = '1';
    choice.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(text(page().querySelector('h2'))).toContain('Branch portal');
  });

  it('unfolds the tables of an API on a phone, too', () => {
    show('large', {}, 358);
    const api = page().querySelector<HTMLButtonElement>('h3 button');
    expect(api?.getAttribute('aria-expanded')).toBe('false');
    expect(page().querySelector('li')).toBeNull();
    api?.click();
    fixture.detectChanges();
    expect(page().querySelectorAll('li').length).toBeGreaterThan(0);
  });

  it('two callers side by side on a tablet', () => {
    show('small', {}, 720);
    expect(heads()).toHaveLength(3);
    expect(page().querySelector('select')).not.toBeNull();
  });

  describe('by keyboard', () => {
    const stops = () => page().querySelectorAll('tbody [tabindex="0"]');
    const press = (key: string) => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      );
      fixture.detectChanges();
    };
    beforeEach(() => {
      show('small');
      document.body.append(page());
    });
    afterEach(() => page().remove());

    it('is one stop, and the arrows move it', () => {
      expect(stops()).toHaveLength(1);
      (stops()[0] as HTMLElement).focus();
      fixture.detectChanges();
      press('ArrowDown');
      const down = document.activeElement;
      expect(down?.getAttribute('data-r')).toBe('1');
      expect(stops()).toHaveLength(1);
      expect(stops()[0]).toBe(down);
      press('Home');
      expect(document.activeElement?.getAttribute('data-c')).toBe('0');
    });

    it('o opens a cell; Enter is left to the button', () => {
      const opened = jest.fn();
      fixture.componentInstance.opened.subscribe(opened);
      const cell = row('item')?.querySelector(
        'td button'
      ) as HTMLElement | null;
      cell?.focus();
      fixture.detectChanges();
      press('o');
      expect(opened).toHaveBeenCalledWith(
        expect.objectContaining({
          api: expect.objectContaining({ name: 'orders' }),
          table: 'item',
        })
      );
    });
  });
});

describe('an API that costs money for each use', () => {
  it('has its tables read only when somebody presses', async () => {
    set();
    const small = bookOf(RULE_FIXTURES.small);
    const [api] = small.apis;
    const book = new RuleBook({
      ...small.facts,
      sheet: {
        ...small.facts.sheet,
        apis: small.apis.map(one =>
          one === api ? { ...one, charged: true } : one
        ),
      },
      tables: new Map(
        [...(small.facts.tables ?? [])].filter(([name]) => name !== api.name)
      ),
    });
    const fixture = TestBed.createComponent(DfRuleTableComponent);
    const unfold = jest.fn();
    fixture.componentInstance.unfold.subscribe(unfold);
    fixture.componentRef.setInput('book', book);
    fixture.componentInstance['width'].set(1344);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(unfold).not.toHaveBeenCalled();
    const press = Array.from<HTMLButtonElement>(
      fixture.nativeElement.querySelectorAll('button.act')
    ).find(one => one.textContent?.includes('Read them'));
    press?.click();
    expect(unfold).toHaveBeenCalledTimes(1);
  });
});

describe('a caller that was stopped', () => {
  it('is named as one, beside those that still call', () => {
    set();
    const small = JSON.parse(JSON.stringify(RULE_FIXTURES.small));
    small.sheet.callers.find(
      ({ name }: { name: string }) => name === 'Order dashboard'
    ).works = false;
    const fixture = TestBed.createComponent(DfRuleTableComponent);
    fixture.componentRef.setInput('book', bookOf(small));
    fixture.componentInstance['width'].set(1344);
    fixture.detectChanges();
    const said = fixture.nativeElement.querySelector('thead').textContent;
    expect(said).toContain('Order dashboard is stopped');
    expect(said).not.toContain('Data agent is stopped');
  });
});

describe('widths of the columns', () => {
  it('gives everybody what the words need, and shares the rest', () => {
    expect(shared([100, 300], 800)).toEqual([200, 600]);
  });

  it('leaves the modest ones whole where there is too little', () => {
    expect(shared([700, 100, 500], 900)).toEqual([400, 100, 400]);
  });
});

describe('DfCellOpenComponent', () => {
  it('says the rule, what it is made from, and closes', () => {
    set();
    const book = bookOf(RULE_FIXTURES.small);
    const fixture = TestBed.createComponent(DfCellOpenComponent);
    const group = book.groups.find(
      ({ callers }) => callers[0]?.name === 'Order dashboard'
    );
    fixture.componentRef.setInput('book', book);
    fixture.componentRef.setInput('cell', {
      who: group?.id,
      api: book.api('orders'),
      table: 'customer',
    });
    const closed = jest.fn();
    fixture.componentInstance.closed.subscribe(closed);
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('h1')?.textContent).toContain(
      'read customer, with real names and birth dates'
    );
    expect(page.textContent).toContain('Made from the role Order analyst');
    expect(page.querySelector('a')?.getAttribute('href')).toBe(
      '/api-connections/role-based-access/4'
    );
    expect(
      Array.from(page.querySelectorAll('code')).map(one => one.textContent)
    ).toEqual(['GET', 'orders/_table/customer']);
    // Nothing of it is allowed: no word about calls, and a plain full stop.
    fixture.componentRef.setInput('cell', {
      who: group?.id,
      api: book.api('lending'),
      table: 'branch',
    });
    fixture.detectChanges();
    expect(page.querySelector('h1')?.textContent?.trim()).toMatch(
      /get nothing of branch\.$/
    );
    expect(page.textContent).not.toContain('7 days');
    page.querySelector<HTMLButtonElement>('.close')?.click();
    expect(closed).toHaveBeenCalled();
  });
});
