import { TestBed } from '@angular/core/testing';
import { TranslocoService, TranslocoTestingModule } from '@ngneat/transloco';
import type { CallerColumn } from '../shared/access/caller-columns';
import { sayOf } from '../shared/rules/say';
import {
  DraftCaller,
  RowFilter,
  callsChanged,
  emptyAccess,
  newCaller,
} from './draft-model';
import type { DraftStore } from './draft.store';
import { sheetNotes, withPrepared } from './sheet-notes';

/* eslint-disable @typescript-eslint/no-var-requires */
const draft: object = require('../../assets/i18n/draft/en.json');
const rules: object = require('../../assets/i18n/rules/en.json');
/* eslint-enable @typescript-eslint/no-var-requires */

const API = { id: 1, name: 'shop', label: 'Shop', kind: 'tables', on: true };
const TABLES = ['orders', 'members', 'salaries'];

const column = (name: string, gets: string, more = {}) =>
  ({
    name,
    gets,
    undecided: gets === 'held',
    chosen: false,
    choices: [{ gets, format: gets === 'real' ? null : 'null' }],
    ...more,
  }) as unknown as CallerColumn;

describe('what is said of a draft that goes live', () => {
  const columns: Record<string, CallerColumn[] | null> = {
    orders: [
      column('state', 'real'),
      column('email', 'covered', {
        choices: [{ gets: 'covered', format: 'token', example: 'E1' }],
      }),
      column('score', 'held'),
      column('note', 'format:nothing', { chosen: true }),
    ],
    members: null,
  };
  const said = (caller: DraftCaller, more: object = {}) => {
    TestBed.configureTestingModule({
      imports: [
        TranslocoTestingModule.forRoot({
          langs: { en: { draft, rules } as never },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
    });
    const store = {
      callers: () => [caller],
      rules: { book: () => ({ apis: [API] }) },
      api: () => API,
      tables: () => TABLES,
      had: () => false,
      knowing: () => ({ tables: () => TABLES, columns: () => null }),
      callsIn: (one: DraftCaller, api: string) => callsChanged(one, api, []),
      changed: () => TABLES.filter(t => caller.access['shop']?.tables[t]),
      unchanged: () => false,
      columnsOf: (_: unknown, __: string, table: string) => columns[table],
      coverage: () => 'covers',
      limits: () => true,
      needed: () => [],
      laterOf: () => ({ said: { gets: 'real' }, waits: false }),
      ...more,
    } as unknown as DraftStore;
    return sheetNotes(store, sayOf(TestBed.inject(TranslocoService)));
  };
  const reads = (
    tables: Record<string, RowFilter[]>,
    more: Partial<DraftCaller> = {}
  ) =>
    newCaller(1, {
      name: 'Partner',
      touched: ['shop'],
      access: {
        shop: {
          ...emptyAccess(),
          tables: Object.fromEntries(
            Object.entries(tables).map(([table, filters]) => [
              table,
              { verbs: ['read' as const], filters },
            ])
          ),
        },
      },
      ...more,
    });
  const of = (about: string | null, notes: ReturnType<typeof said>) =>
    notes.filter(one => one.about === about).map(({ text }) => text);

  it('tells apart what leaves, what stays and what nothing checks', () => {
    const notes = said(
      reads({
        orders: [{ name: 'region', operator: '=', value: 'SECRET-7' }],
        members: [],
      })
    );
    expect(of('leaves', notes)).toEqual([
      expect.stringMatching(/^Partner reads .*orders.*\.$/),
      'orders, as stored: state.',
      'orders, covered: email.',
      'members: every column as stored. Nobody has looked for personal data in it.',
    ]);
    expect(of('stays', notes)).toEqual([
      'orders, nothing arrives of: note.',
      'orders, held back until somebody decides: score.',
      'orders: only some rows, chosen by region.',
      'Not readable in Shop: salaries.',
      'Partner cannot add, change or delete anything.',
    ]);
    expect(of('not_enforced', notes)).toEqual([
      'What Partner does with the data once it has it.',
      'How often Partner calls: there is no limit, so it can read every row it may read.',
      'Personal columns that are added later reach Partner as stored until somebody decides.',
      'How long Partner may call: its access has no end, somebody has to stop it.',
    ]);
    // Names only: what a condition compares with can be personal.
    expect(JSON.stringify(notes)).not.toContain('SECRET-7');
  });

  it('says of somebody who exists what stays as it was', () => {
    const existing = { caller: 'key:4', role: 7 } as never;
    const caller = reads(
      { orders: [], members: [], salaries: [] },
      { existing }
    );
    const more = {
      had: () => true,
      changed: () => ['orders', 'members'],
    };
    const notes = of('leaves', said(caller, more));
    expect(notes).toContain('orders, as stored: state.');
    // Not known here: no word of columns that nobody has looked at.
    expect(notes).toContain(
      'members: its columns arrive as before this change.'
    );
    expect(notes).toContain('The same as before: salaries.');
    expect(notes.join()).not.toContain('every column as stored');
  });

  it('says where the columns of a new table could not be read', () => {
    const notes = said(reads({ orders: [] }), { columnsOf: () => 'failed' });
    expect(of('leaves', notes)).toContain(
      'orders: which of its columns arrive as stored could not be read.'
    );
  });

  it('leaves out what does not hold', () => {
    const notes = of(
      'not_enforced',
      said(reads({ orders: [] }, { limit: { rate: 5, period: 'minute' } }), {
        laterOf: () => ({ said: { gets: 'covered' }, waits: false }),
      })
    );
    expect(notes).toHaveLength(2);
    expect(notes.join()).not.toContain('no limit');
  });

  it('says where nothing is covered at all', () => {
    expect(
      of(
        'not_enforced',
        said(reads({ orders: [] }), { coverage: () => 'none' })
      )
    ).toContain('Which values are personal: this server covers none.');
  });

  it('says what it means that a needed column is held back', () => {
    const need = {
      ref: 1,
      who: 'Partner',
      by: 'links',
      columns: [{ api: 'shop', table: 'orders', column: 'member_id' }],
    };
    expect(
      of('stays', said(reads({ orders: [] }), { needed: () => [need] })).at(-1)
    ).toMatch(/^orders\.member_id links tables that Partner reads/);
  });

  it('keeps the notes of whoever prepared it, within what a server takes', () => {
    const own = Array.from({ length: 120 }, (_, i) => ({
      about: 'leaves' as const,
      text: `${i}`,
    }));
    const all = withPrepared(own, ['Ask Dana.', 'x'.repeat(500)]);
    expect(all).toHaveLength(100);
    expect(all.at(-2)).toEqual({ about: null, text: 'Ask Dana.' });
    expect(all.at(-1)?.text).toHaveLength(400);
  });
});
