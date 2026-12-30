import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { Component, Injector, signal } from '@angular/core';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import type { DfRulesService } from '../../shared/rules/df-rules.service';
import { knownNames, readingOf, withColumns } from './read-request';
import { Names, readText } from './read-text';

@Component({ standalone: true, template: '' })
class EmptyComponent {}

const api = (name: string, more: object = {}) => ({
  name,
  label: name,
  type: 'mysql',
  kind: 'tables',
  on: true,
  ...more,
});

function rulesOf(
  apis: Array<ReturnType<typeof api>>,
  states: Record<string, string>
) {
  const book = signal({
    apis,
    api: (name: string) => apis.find(one => one.name === name) ?? null,
    tables: ({ name }: { name: string }) => ({
      state: states[name],
      names: states[name] === 'ready' ? ['claims'] : [],
    }),
    facts: { sheet: { roles: [] } },
  });
  return {
    book,
    state: signal('ready'),
    readTables: jest.fn(),
  } as unknown as DfRulesService & { readTables: jest.Mock };
}

describe('what the line knows by name', () => {
  const ask = (rules: DfRulesService, fresh: string | null = null) => {
    const done = jest.fn();
    TestBed.runInInjectionContext(() =>
      knownNames(rules, TestBed.inject(Injector), fresh).subscribe(done)
    );
    // Effects run with a change detection.
    TestBed.createComponent(EmptyComponent).detectChanges();
    return done;
  };

  it('neither lists nor waits for an API that costs money to ask', fakeAsync(() => {
    const rules = rulesOf([api('shop'), api('paid', { charged: true })], {
      shop: 'ready',
      paid: 'unread',
    });
    const done = ask(rules);
    tick();
    expect(rules.readTables).not.toHaveBeenCalled();
    expect(done).toHaveBeenCalledTimes(1);
    tick(10_000);
  }));

  it('goes on after a while without a list that does not come', fakeAsync(() => {
    const rules = rulesOf([api('shop')], { shop: 'unread' });
    const done = ask(rules);
    tick();
    expect(rules.readTables).toHaveBeenCalled();
    expect(done).not.toHaveBeenCalled();
    tick(10_000);
    expect(done).toHaveBeenCalledTimes(1);
  }));
});

describe('a draft for one API', () => {
  it('does not wait for the list of another', fakeAsync(() => {
    const rules = rulesOf([api('shop'), api('far')], {
      shop: 'ready',
      far: 'reading',
    });
    const done = jest.fn();
    TestBed.runInInjectionContext(() =>
      knownNames(rules, TestBed.inject(Injector), 'shop', true).subscribe(done)
    );
    TestBed.createComponent(EmptyComponent).detectChanges();
    tick();
    expect(done).toHaveBeenCalledTimes(1);
    tick(10_000);
  }));
});

describe('readingOf', () => {
  const names = {
    apis: [
      {
        name: 'shop',
        label: 'Shop',
        kind: 'tables',
        tables: ['claims', 'members'],
      },
    ],
    callers: [],
    roles: [],
  } as never;
  const read = (text: string) =>
    readingOf(
      readText(text, names),
      key => key,
      () => undefined
    );

  it('shows the words that mean something', () => {
    expect(
      read('dashboard reads claims and members')?.words.map(({ text }) => text)
    ).toEqual(['dashboard', 'reads', 'claims', 'members']);
  });

  it('leaves everything else to the search', () => {
    expect(read('how to')).toBeNull();
  });
});

describe('columns that a text names', () => {
  const TEXT = 'New board reads claims without born and rate';
  const NAMES: Names = {
    apis: [{ name: 'shop', label: 'Shop', kind: 'tables', tables: ['claims'] }],
    callers: [],
    roles: [],
  };
  let http: HttpTestingController;
  let names: Names | undefined;

  const begin = (more: object = {}) => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    http = TestBed.inject(HttpTestingController);
    names = undefined;
    const rules = rulesOf([api('shop', more)], { shop: 'ready' });
    Object.assign(rules.book()?.facts ?? {}, { values: {} });
    withColumns(TEXT, NAMES, rules, TestBed.inject(Injector)).subscribe(
      all => (names = all)
    );
  };
  const list = (...columns: string[]) =>
    http
      .expectOne(({ url }) => url.endsWith('/system/data_masking/column'))
      .flush({
        resource: columns.map(column => ({
          service: 'shop',
          table: 'claims',
          column,
        })),
      });
  const schema = () =>
    http.expectOne(({ url }) => url.endsWith('/shop/_schema/claims'));
  const read = () => {
    const [{ asks, unknown, perhaps, words }] = readText(TEXT, names as Names);
    return {
      columns: asks.flatMap(({ columns }) => columns.map(({ name }) => name)),
      unknown,
      perhaps,
      last: words.at(-1),
    };
  };
  afterEach(() => http.verify());

  it('asks nothing more where the list has them', fakeAsync(() => {
    begin();
    list('born', 'rate');
    expect(read()).toMatchObject({ columns: ['born', 'rate'], unknown: [] });
    expect(names?.unseen).toBeUndefined();
  }));

  it('asks the table for a column that the list does not have', fakeAsync(() => {
    begin();
    list('born');
    schema().flush({ field: [{ name: 'born' }, { name: 'rate' }] });
    expect(names?.columns).toHaveLength(2);
    expect(read()).toMatchObject({ columns: ['born', 'rate'], unknown: [] });
  }));

  it('does not call a word unknown while the columns are not known', fakeAsync(() => {
    begin();
    list();
    schema();
    tick(5_000);
    expect(names?.unseen).toEqual(['shop.claims']);
    expect(read()).toMatchObject({
      columns: [],
      unknown: [],
      perhaps: ['without born', 'rate'],
      last: { text: 'rate', as: 'perhaps' },
    });
  }));

  it('says that a word is unknown where the columns are known', fakeAsync(() => {
    begin();
    list('born');
    schema().flush({ field: [{ name: 'born' }] });
    expect(read()).toMatchObject({ columns: ['born'], unknown: ['rate'] });
  }));

  it('does not ask a table that costs money', fakeAsync(() => {
    begin({ charged: true });
    list();
    expect(names?.unseen).toEqual(['shop.claims']);
  }));
});
