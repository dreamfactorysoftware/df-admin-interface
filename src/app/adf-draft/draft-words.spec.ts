import { TestBed } from '@angular/core/testing';
import { TranslocoService, TranslocoTestingModule } from '@ngneat/transloco';
import type { Verb } from '../shared/rules/rules.types';
import { sayOf } from '../shared/rules/say';
import {
  DraftCaller,
  callsChanged,
  emptyAccess,
  newCaller,
  withCall,
  withVerbs,
} from './draft-model';
import { headOf, plainText, writesOnly } from './draft-words';
import type { DraftStore } from './draft.store';
import { asSaid } from '../shared/live/tries';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const draft: object = require('../../assets/i18n/draft/en.json');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const rules: object = require('../../assets/i18n/rules/en.json');

const API = { id: 1, name: 'shop', label: 'Shop', kind: 'tables', on: true };

function titleOf(
  caller: DraftCaller,
  tables: string[],
  others: DraftCaller[] = []
): string {
  const store = {
    callers: () => [caller, ...others],
    rules: { book: () => ({ apis: [API] }) },
    tables: () => tables,
    had: () => false,
    knowing: () => ({
      tables: () => tables,
      columns: () => null,
    }),
    callsIn: (one: DraftCaller, api: string) => callsChanged(one, api, []),
    changed: () => tables.filter(table => caller.access['shop']?.tables[table]),
    unchanged: ({ touched }: DraftCaller) => !touched.length,
  } as unknown as DraftStore;
  const say = sayOf(TestBed.inject(TranslocoService));
  return plainText(headOf(store, caller, say)?.words ?? []);
}

describe('the title of a draft', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      imports: [
        TranslocoTestingModule.forRoot({
          langs: { en: { draft, rules } as never },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
    })
  );
  it('names a procedure that may be called', () => {
    const shop = withCall(emptyAccess(), 'shop', 'close_month', true);
    const caller = (access: DraftCaller['access']) =>
      newCaller(1, { name: 'Bot', access, touched: ['shop'] });
    expect(titleOf(caller({ shop }), ['claims'])).toBe(
      'Bot may call close_month'
    );
    expect(
      titleOf(caller({ shop: withVerbs(shop, 'claims', ['read']) }), ['claims'])
    ).toBe('Bot reads claims, may call close_month');
  });

  const reads = (...tables: string[]) =>
    newCaller(1, {
      name: 'Dashboard',
      touched: ['shop'],
      access: {
        shop: tables.reduce(
          (access, table) => withVerbs(access, table, ['read']),
          emptyAccess()
        ),
      },
    });

  it('names few tables, also where they are all there are', () => {
    expect(titleOf(reads('claims', 'members'), ['claims', 'members'])).toBe(
      'Dashboard reads claims and members'
    );
  });

  it('names the table that may be changed', () => {
    const caller = reads('claims', 'members', 'rates', 'areas');
    caller.access['shop'] = withVerbs(caller.access['shop'], 'members', [
      'read',
      'create',
      'change',
    ]);
    const all = ['areas', 'claims', 'members', 'rates', 'staff', 'vault'];
    expect(titleOf(caller, all)).toBe(
      'Dashboard reads everything but staff and vault, adds to and changes members'
    );
  });

  it('keeps two tables apart that are changed in different ways', () => {
    const caller = reads('claims', 'members');
    caller.access['shop'] = withVerbs(caller.access['shop'], 'members', [
      'read',
      'create',
    ]);
    caller.access['shop'] = withVerbs(caller.access['shop'], 'claims', [
      'read',
      'change',
    ]);
    expect(titleOf(caller, ['claims', 'members', 'rates'])).toBe(
      'Dashboard reads claims and members, adds to members, changes claims'
    );
  });

  it('says every table where nobody has listed them', () => {
    const caller = newCaller(1, {
      name: 'Dashboard',
      touched: ['shop'],
      access: { shop: { ...emptyAccess(), every: ['read'] } },
    });
    expect(titleOf(caller, [])).toBe('Dashboard reads every table');
  });

  it('never says that somebody who is there gets nothing', () => {
    const caller = newCaller(1, {
      name: 'Dashboard',
      existing: { role: 4, caller: 'key:4', rights: '' } as never,
    });
    expect(titleOf(caller, ['claims'])).toBe('What changes for Dashboard?');
    expect(titleOf(caller, ['claims'], [reads('claims')])).toBe(
      'Dashboard gets the same data as before'
    );
  });
});

describe('asSaid', () => {
  const tried = (allowed: boolean, status: number) =>
    asSaid({ api: 'shop', table: 'claims', allowed, status, answer: null });

  it('wants an answer where the rule allows, and a refusal where not', () => {
    expect(tried(true, 200)).toBe(true);
    expect(tried(true, 403)).toBe(false);
    expect(tried(false, 403)).toBe(true);
    expect(tried(false, 200)).toBe(false);
  });

  it('does not take a server that is gone for a refusal', () => {
    expect(tried(false, 0)).toBe(false);
    expect(tried(false, 500)).toBe(false);
  });
});

it('knows who adds rows and deletes none', () => {
  const store = { tables: () => ['claims'] };
  const caller = (...verbs: Verb[]) => ({
    touched: ['shop'],
    access: { shop: withVerbs(emptyAccess(), 'claims', verbs) },
  });
  expect(writesOnly(store, caller('read', 'create', 'change'))).toBe(true);
  expect(writesOnly(store, caller('create', 'delete'))).toBe(false);
  expect(writesOnly(store, caller('read'))).toBe(false);
});
