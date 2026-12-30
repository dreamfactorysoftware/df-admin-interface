import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { Component, computed, signal } from '@angular/core';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { BehaviorSubject, NEVER, Subject, of, throwError } from 'rxjs';
import { DfDataMaskingApiService } from '../adf-data-masking/data-masking-api.service';
import { CallerColumnsService } from '../shared/rules/caller-columns.service';
import { DfPersonalColumnsService } from '../shared/access/df-personal-columns.service';
import { DfPeopleService } from '../shared/rules/people.service';
import type { Api, Verb } from '../shared/rules/rules.types';
import { DfRulesService } from '../shared/rules/df-rules.service';
import { DfSystemConfigDataService } from '../shared/services/df-system-config-data.service';
import { DfMayOpenService } from '../shared/shell/may-open.service';
import { type DraftCaller, gets } from './draft-model';
import { columnLines } from './draft-rows';
import { DraftStore } from './draft.store';
import type { Ask, AskedRows, Place } from './line/read-text';
import { SaveDraftService } from './save-draft';

@Component({ standalone: true, template: '', providers: [DraftStore] })
class HostComponent {}

const REMOTE = {
  id: 2,
  name: 'weather',
  label: 'Weather',
  type: 'rws',
  kind: 'whole',
  on: true,
};
const API = {
  id: 1,
  name: 'shop',
  label: 'Shop',
  type: 'mysql',
  kind: 'tables',
  on: true,
};

describe('DraftStore', () => {
  let store: DraftStore;
  let checks: Subject<object>[];
  let save: jest.Mock;
  let settle: () => void;
  let look: jest.Mock;
  let rule: jest.Mock;
  const values = signal<object | null>(null);
  const missing = signal<string[]>([]);
  const stand = signal<Date | null>(null);

  beforeEach(() => {
    checks = [];
    values.set(null);
    missing.set([]);
    stand.set(new Date());
    look = jest.fn(() => NEVER);
    rule = jest.fn(() => null);
    save = jest.fn(() => NEVER);
    const book = computed(() => ({
      apis: [API, REMOTE],
      api: (name: string) =>
        [API, REMOTE].find(one => one.name === name) ?? null,
      tables: () => ({ state: 'ready', names: ['claims', 'members'] }),
      about: () => ({ deciders: [] }),
      rule,
      facts: { sheet: { roles: [] }, limits: new Map(), values: values() },
    }));
    TestBed.configureTestingModule({
      imports: [HostComponent, HttpClientTestingModule],
      providers: [
        {
          provide: DfRulesService,
          useValue: {
            book,
            state: signal('ready'),
            sheet: signal(null),
            readTables: jest.fn(),
            missing,
            stand,
          },
        },
        { provide: DfDataMaskingApiService, useValue: {} },
        { provide: DfPersonalColumnsService, useValue: { look } },
        { provide: DfMayOpenService, useValue: { who: () => 'admin' } },
        {
          provide: DfPeopleService,
          useValue: {
            all: () => of([]),
            available: () => false,
            live$: of([]),
          },
        },
        {
          provide: DfSystemConfigDataService,
          useValue: {
            environment$: new BehaviorSubject({
              platform: { rules: { draft: true } },
            }),
          },
        },
        {
          provide: SaveDraftService,
          useValue: {
            check: () => {
              const answer = new Subject<object>();
              checks.push(answer);
              return answer;
            },
            save,
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(HostComponent);
    store = fixture.debugElement.injector.get(DraftStore);
    settle = () => {
      fixture.detectChanges();
      tick(2_000);
      fixture.detectChanges();
    };
  });

  const answer = (seen: string) => {
    checks[checks.length - 1].next({ ok: true, seen, hit: [], needs: [] });
    checks[checks.length - 1].complete();
  };
  const read = (ref: number, table: string) =>
    store.setVerbs(ref, 'shop', table, ['read']);

  it('is ready only with a check of exactly this draft', fakeAsync(() => {
    const { ref } = store.startNew('Dashboard');
    read(ref, 'claims');
    settle();
    expect(store.ready()).toBe(false);
    answer('one');
    expect(store.ready()).toBe(true);
    read(ref, 'members');
    // Before anything had time to run.
    expect(store.ready()).toBe(false);
    settle();
    answer('two');
    expect(store.ready()).toBe(true);
  }));

  const groups = () => {
    settle();
    TestBed.inject(HttpTestingController)
      .match(({ url }) => url.endsWith('/service_type'))
      .forEach(one =>
        one.flush({ resource: [{ name: 'rws', group: 'Remote Service' }] })
      );
  };

  it('does not give an AI agent an API that it has no tools for', fakeAsync(() => {
    const { ref } = store.startNew('Bot', true);
    read(ref, 'claims');
    expect(store.body()).not.toBeNull();
    store.setVerbs(ref, 'weather', null, ['read']);
    expect(store.missing()).toBe('wait');
    groups();
    expect(store.withoutTools()).toEqual({ ref, api: 'weather' });
    expect(store.missing()).toBe('noTools');
    expect(store.body()).toBeNull();
    // A key calls it without tools.
    store.setKind(ref, 'key');
    expect(store.withoutTools()).toBeNull();
    store.setKind(ref, 'agent');
    store.setVerbs(ref, 'weather', null, []);
    expect(store.body()).not.toBeNull();
    settle();
  }));

  it('leaves an agent what it has already', fakeAsync(() => {
    const access = {
      weather: { every: null, tables: {}, whole: ['read'], rest: [] },
    } as unknown as DraftCaller['access'];
    store.add({ name: 'Bot', kind: 'agent', access, before: access });
    groups();
    expect(store.withoutTools()).toBeNull();
  }));

  it('finds a procedure that was named, and runs none', fakeAsync(() => {
    const http = TestBed.inject(HttpTestingController);
    store
      .take([
        {
          who: { name: 'Bot', kind: 'new', agent: false },
          verbs: ['read'],
          places: [],
          columns: [],
          rows: [],
          limit: null,
          like: null,
          calls: ['Close_Month', 'unheard_of'],
        },
      ])
      .subscribe();
    const lists = http.match(({ url }) => url.includes('/_proc'));
    expect(lists.map(({ request: { url } }) => url)).toEqual([
      '/api/v2/shop/_proc',
    ]);
    lists[0].flush({ resource: [{ name: 'close_month' }, { name: 'other' }] });
    const [caller] = store.callers();
    expect(store.callsIn(caller, 'shop')).toEqual({
      more: ['close_month'],
      less: [],
    });
    expect(store.notFound()).toEqual(['unheard_of']);
    settle();
    expect(store.body()?.roles[0].access).toEqual([
      expect.objectContaining({ component: '_proc/close_month', can: 'rc' }),
    ]);
  }));

  it('sends every limit that a sentence names', fakeAsync(() => {
    store
      .take([
        {
          who: { name: 'Bot', kind: 'new', agent: false },
          verbs: ['read'],
          places: [{ table: 'claims', apis: ['claims'] }],
          columns: [],
          rows: [],
          limit: { rate: 60, period: 'minute' },
          also: [{ rate: 1000, period: 'day' }],
          like: null,
        },
      ])
      .subscribe();
    settle();
    expect(store.body()?.limits).toEqual([
      { role: 'r1', calls: 60, per: 'minute' },
      { role: 'r1', calls: 1000, per: 'day' },
    ]);
  }));

  it('gives no procedure that a sentence says it may not call', fakeAsync(() => {
    const ask = {
      who: { name: 'Bot', kind: 'new' as const, agent: false },
      verbs: [],
      places: [],
      columns: [],
      rows: [],
      limit: null,
      like: null,
    };
    store
      .take([
        { ...ask, calls: ['close_month', 'add_rate'] },
        { ...ask, callsNot: ['close_month'] },
      ])
      .subscribe();
    TestBed.inject(HttpTestingController)
      .match(({ url }) => url.includes('/_proc'))
      .forEach(one => one.flush({ resource: ['close_month', 'add_rate'] }));
    expect(store.callsIn(store.callers()[0], 'shop').more).toEqual([
      'add_rate',
    ]);
    expect(store.notFound()).toEqual([]);
    settle();
  }));

  it('gives several tables in one step and leaves the others as they are', () => {
    const { ref } = store.startNew('Dashboard');
    store.setVerbs(ref, 'shop', 'claims', ['read', 'create']);
    const verbs = () =>
      Object.entries(store.caller(ref)?.access['shop']?.tables ?? {}).map(
        ([table, { verbs }]) => [table, verbs]
      );
    store.setTables(ref, 'shop', ['claims', 'members'], true);
    expect(verbs()).toEqual([
      ['claims', ['read', 'create']],
      ['members', ['read']],
    ]);
    store.setTables(ref, 'shop', ['members'], false);
    expect(verbs()).toEqual([['claims', ['read', 'create']]]);
  });

  it('checks again when somebody changed something meanwhile', fakeAsync(() => {
    const { ref } = store.startNew('Dashboard');
    read(ref, 'claims');
    settle();
    answer('one');
    save.mockReturnValueOnce(
      throwError(() => new HttpErrorResponse({ status: 409 }))
    );
    const before = checks.length;
    store.save().subscribe();
    tick();
    expect(checks.length).toBe(before + 1);
    answer('new');
    store.save().subscribe();
    tick();
    expect(save.mock.calls[1][0].checked.seen).toBe('new');
    expect(store.error()).toBeNull();
  }));

  it('says nothing about values before it is known what is covered', fakeAsync(() => {
    stand.set(null);
    const { ref } = store.startNew('Dashboard');
    read(ref, 'claims');
    settle();
    answer('one');
    const lines = () =>
      columnLines(
        store,
        store.caller(ref) as DraftCaller,
        API as Api,
        'claims',
        []
      );
    const http = TestBed.inject(HttpTestingController);
    http.expectNone(({ url }) => url.includes('/_table/'));
    expect(store.coverage()).toBe('reading');
    expect(store.ready()).toBe(false);
    expect(lines()).toEqual([]);

    // It covers, and that is known only now: the columns are looked at.
    values.set({});
    stand.set(new Date());
    look.mockReturnValue(
      of({
        columns: [],
        failed: ['claims'],
      })
    );
    settle();
    expect(look).toHaveBeenCalledWith('shop', ['claims']);
    // Nobody knows what is personal in it, so no row is read.
    expect(lines()).toEqual([]);
    http.expectNone(({ url }) => url.includes('/_table/'));
  }));

  it('reads of a row only what is not personal', fakeAsync(() => {
    values.set({});
    const column = (name: string, stands: string, more = {}) => ({
      column: name,
      table: 'claims',
      stands,
      ...more,
    });
    look.mockReturnValue(
      of({
        columns: [
          column('email', 'personal', {
            class: 'email',
            format: 'domain',
            formats: [{ format: 'domain', example: '••@example.com' }],
          }),
          column('note', 'decide'),
          ...['a', 'b', 'c', 'd', 'e', 'f'].map(name => column(name, 'plain')),
        ],
        failed: [],
      })
    );
    const { ref } = store.startNew('Dashboard');
    read(ref, 'claims');
    settle();
    const { request } = TestBed.inject(HttpTestingController).expectOne(
      ({ url }) => url.includes('/_table/claims')
    );
    expect(request.params.get('fields')).toBe('a,b,c,d,e,f');
    const lines = (all = false) =>
      columnLines(
        store,
        store.caller(ref) as DraftCaller,
        API as Api,
        'claims',
        [],
        all
      ).map(({ name }) => name);
    // The others are named, too, and can have a line each.
    expect(lines()).toEqual(['email', 'note', 'a', 'b', 'c', 'd, e, f']);
    expect(lines(true)).toEqual([
      'email',
      'note',
      ...['a', 'b', 'c', 'd', 'e', 'f'],
    ]);
  }));

  it('shows a form the same way for the draft and for today', fakeAsync(() => {
    values.set({});
    look.mockReturnValue(
      of({
        columns: [
          {
            column: 'born',
            table: 'claims',
            stands: 'personal',
            class: 'birth',
            format: 'year',
            formats: [{ format: 'year', example: '1984' }],
          },
        ],
        failed: [],
      })
    );
    rule.mockReturnValue({
      verbs: ['read'],
      values: {
        real: [],
        covered: [{ kind: 'birth', style: null }],
        open: [],
        held: [],
        shownToYou: true,
      },
    });
    values.set({
      columns: () => [
        {
          column: 'born',
          kind: 'date_of_birth',
          gets: () => ({ way: 'covered', waits: false }),
        },
      ],
    });
    const { ref } = store.startNew('Dashboard');
    read(ref, 'claims');
    settle();
    checks[checks.length - 1].next({
      ok: true,
      seen: 'one',
      hit: [],
      needs: [],
      data: {
        newRoles: [
          {
            role: `r${ref}`,
            columns: [
              {
                service: 'shop',
                table: 'claims',
                column: 'born',
                format: 'year',
                example: '1990',
              },
            ],
          },
        ],
      },
    });
    const [line] = columnLines(
      store,
      store.caller(ref) as DraftCaller,
      API as Api,
      'claims',
      ['key:9']
    );
    expect(line.draft).toEqual({
      as: 'part',
      text: '1984',
      format: 'year',
    });
    expect(line.others).toEqual([line.draft]);

    // One caller has it in a form of its own.
    const form = { format: 'token', example: 'DOB_9d93cfe8' };
    values.set({
      columns: () => [
        {
          column: 'born',
          kind: 'date_of_birth',
          gets: () => ({ way: 'covered', waits: false, form }),
        },
      ],
    });
    const [own] = columnLines(
      store,
      store.caller(ref) as DraftCaller,
      API as Api,
      'claims',
      ['key:9']
    );
    expect(own.others).toEqual([{ as: 'covered', example: form.example }]);
  }));

  it('says of columns that wait for a decision the same for everybody', fakeAsync(() => {
    values.set({});
    const names = ['id', 'plan', 'city', 'state'];
    look.mockReturnValue(
      of({
        columns: names.map(column => ({
          column,
          table: 'claims',
          stands: 'decide',
        })),
        failed: [],
      })
    );
    const held = (columns: string[]) => ({
      verbs: ['read'],
      values: {
        real: names
          .filter(name => !columns.includes(name))
          .map(column => ({ column })),
        covered: [],
        open: [],
        held: columns.map(column => ({ column })),
        shownToYou: true,
      },
    });
    /** The rules say the same column by column. */
    const says = (columns: string[]) => {
      rule.mockReturnValue(held(columns));
      values.set({
        columns: () =>
          names.map(column => ({
            column,
            kind: null,
            gets: () =>
              columns.includes(column)
                ? { way: column === 'id' ? 'covered' : 'nothing', waits: true }
                : { way: 'stored', waits: false },
          })),
      });
    };
    says(names);
    const { ref } = store.startNew('Dashboard');
    read(ref, 'claims');
    settle();
    checks[checks.length - 1].next({
      ok: true,
      seen: 'one',
      hit: [],
      needs: [],
      data: {
        newRoles: [
          {
            role: `r${ref}`,
            columns: names.map(column => ({
              service: 'shop',
              table: 'claims',
              column,
              gets: 'held',
              format: column === 'id' ? 'number' : 'held',
            })),
          },
        ],
      },
    });
    const lines = () =>
      columnLines(
        store,
        store.caller(ref) as DraftCaller,
        API as Api,
        'claims',
        ['key:9']
      ).map(({ name, draft, others: [other] }) => {
        // Held back, both of them wait for the same answer.
        expect([draft.waits, other.waits ?? other.as]).toContain(true);
        return [name, draft.as, other.as];
      });
    expect(lines()).toEqual([
      ['id', 'covered', 'covered'],
      ['plan, city, state', 'nothing', 'nothing'],
    ]);
    // One of them is not held back for the other caller: each has its line.
    says(['id', 'plan', 'city']);
    const now = lines();
    expect(now.map(([name]) => name)).toEqual(names);
    expect(now[1][2]).toBe('nothing');
    expect(now[3][2]).not.toBe('nothing');
  }));

  it('reads how the columns of a changed table arrive, before it is opened', fakeAsync(() => {
    const reads = jest.fn(() => of({ columns: [], later: null }));
    Object.assign(TestBed.inject(CallerColumnsService), {
      there: signal(true),
      look: reads,
    });
    const access = {
      shop: {
        every: null,
        tables: {
          claims: { verbs: ['read'], filters: [] },
          members: { verbs: ['read'], filters: [] },
        },
        rest: [],
      },
    } as unknown as DraftCaller['access'];
    const { ref } = store.add({
      name: 'Bot',
      existing: { caller: 'key:4', role: 7 } as never,
      access,
      before: access,
    });
    settle();
    expect(reads).not.toHaveBeenCalled();
    store.setFilters(ref, 'shop', 'claims', [
      { name: 'region', operator: '=', value: '3' },
    ]);
    settle();
    expect(reads.mock.calls).toEqual([
      [expect.objectContaining({ role: 7, service: 'shop', table: 'claims' })],
    ]);
  }));

  it('has begun only once somebody put something into it', fakeAsync(() => {
    const { ref } = store.startNew('');
    store.setEvery(ref, 'shop', null);
    expect(store.begun()).toBe(false);
    store.rename(ref, 'Dashboard');
    expect(store.begun()).toBe(true);
    const saved = store.saved();
    store.restore();
    expect(store.callers()).toEqual([]);
    store.restore(saved);
    expect(store.callers()[0].name).toBe('Dashboard');
    // A caller that is added later is another one.
    expect(store.startNew('Batch').ref).not.toBe(ref);
  }));

  it('is not ready when what is covered could not be read', fakeAsync(() => {
    missing.set(['values']);
    const { ref } = store.startNew('Dashboard');
    read(ref, 'claims');
    settle();
    answer('one');
    expect(store.ready()).toBe(false);
  }));

  it('names what keeps it from going live, one thing after the other', fakeAsync(() => {
    const { ref } = store.startNew('');
    expect(store.missing()).toBe('nameAndTable');
    store.rename(ref, 'Dashboard');
    expect(store.missing()).toBe('table');
    read(ref, 'claims');
    expect(store.missing()).toBe('wait');
    store.rename(ref, '');
    expect(store.missing()).toBe('name');
    store.rename(ref, 'Dashboard');
    settle();
    answer('one');
    expect(store.missing()).toBeNull();
    missing.set(['values']);
    expect(store.missing()).toBe('coverage');
  }));

  describe('what one caller gets of each column', () => {
    const column = (name: string, stands: string, more = {}) => ({
      column: name,
      table: 'claims',
      stands,
      ...more,
    });
    beforeEach(() => {
      values.set({ decides: true });
      look.mockReturnValue(
        of({
          columns: [
            column('email', 'personal', {
              class: 'email',
              format: 'domain',
              formats: [{ format: 'null', example: null }],
            }),
            column('id', 'decide'),
            column('status', 'plain'),
          ],
          failed: [],
        })
      );
    });
    const sent = () =>
      store.body()?.data.map(({ column: name, gets }) => `${name} ${gets}`);

    it('holds back what is undecided until somebody chooses', fakeAsync(() => {
      const { ref } = store.startNew('Dashboard');
      read(ref, 'claims');
      settle();
      expect(sent()).toEqual(['email covered', 'id held']);
      expect(store.undecided()).toHaveLength(1);
      store.choose(ref, 'shop', 'claims', ['id'], 'stored');
      store.choose(ref, 'shop', 'claims', ['email'], 'nothing');
      expect(sent()).toEqual(['email format:null', 'id real']);
      expect(store.undecided()).toHaveLength(0);
    }));

    it('knows of each caller what becomes of later columns', fakeAsync(() => {
      const { ref } = store.startNew('Dashboard');
      const other = store.startNew('Batch').ref;
      read(ref, 'claims');
      read(other, 'claims');
      const later = (of: number) =>
        store.laterOf(store.caller(of) as DraftCaller);
      settle();
      expect(later(ref)).toEqual({ said: null, waits: true });
      const says = (of: number, gets: string) => ({
        role: `r${of}`,
        gets,
        like: null,
      });
      checks[checks.length - 1].next({
        ok: true,
        seen: 'one',
        hit: [],
        needs: [],
        data: { later: [says(ref, 'covered'), says(other, 'real')] },
      });
      expect(later(ref)).toEqual({ said: says(ref, 'covered'), waits: false });
      expect(later(other).said).toEqual(says(other, 'real'));
      store.choose(ref, 'shop', 'claims', ['email'], 'stored');
      expect(later(ref).waits).toBe(true);
      settle();
      // A server without this rule.
      answer('two');
      expect(later(ref)).toEqual({ said: null, waits: false });
    }));

    it('wants a reason for personal data as stored', fakeAsync(() => {
      const { ref } = store.startNew('Dashboard');
      read(ref, 'claims');
      store.choose(ref, 'shop', 'claims', ['email'], 'stored');
      settle();
      answer('one');
      expect(store.ready()).toBe(false);
      expect(store.missing()).toBe('why');
      store.setReal(ref, 'shop', 'claims', 'Letters');
      settle();
      answer('two');
      expect(store.missing()).toBeNull();
      expect(store.body()?.data[0]).toMatchObject({ why: 'Letters' });
    }));

    it('chooses for one of two callers', fakeAsync(() => {
      const one = store.startNew('Dashboard').ref;
      const two = store.startNew('Batch').ref;
      read(one, 'claims');
      read(two, 'claims');
      settle();
      store.choose(one, 'shop', 'claims', ['id'], 'stored');
      expect(sent()).toEqual([
        'email covered',
        'id real',
        'email covered',
        'id held',
      ]);
      expect(store.undecided().map(({ ref }) => ref)).toEqual([two]);
    }));

    const asked = (more: object) => ({
      who: { name: 'Dashboard', kind: 'new' as const, agent: false },
      verbs: ['read' as const],
      places: [{ apis: ['shop'], table: 'claims' }],
      limit: null,
      like: null,
      columns: [],
      rows: [],
      ...more,
    });
    const at = [{ api: 'shop', table: 'claims' }];

    it('takes columns from a sentence', fakeAsync(() => {
      store
        .take([
          asked({
            columns: [
              { name: 'id', places: at, wish: 'only' },
              { name: 'born', places: [], wish: 'nothing' },
            ],
          }),
        ])
        .subscribe();
      settle();
      expect(sent()).toEqual(['email format:null', 'id real', 'status held']);
      expect(store.notFound()).toEqual(['born']);
    }));

    it('gives somebody new the only table that has the column', fakeAsync(() => {
      store
        .take([
          asked({
            places: [],
            columns: [{ name: 'email', places: at, wish: 'covered' }],
          }),
        ])
        .subscribe();
      settle();
      expect(sent()).toEqual(['email covered', 'id held']);
    }));
  });

  describe('what a sentence takes back', () => {
    const claims = { apis: ['shop'], table: 'claims' };
    const all: Verb[] = ['read', 'create', 'change', 'delete'];
    const take = (ask: Partial<Ask>) => {
      store
        .take([
          {
            who: { name: 'Dashboard', kind: 'new', agent: false },
            verbs: ['read'],
            places: [],
            limit: null,
            like: null,
            columns: [],
            rows: [],
            ...ask,
          },
        ])
        .subscribe();
      settle();
      if (checks.length) answer('one');
      return store.callers()[0].access['shop'];
    };

    it('leaves a table out of a whole API', fakeAsync(() => {
      const access = take({
        places: [{ apis: ['shop'], table: null }],
        not: [{ verbs: all, places: [claims] }],
      });
      // The others by their names: the server takes nothing from "every".
      expect(access.every).toBeNull();
      expect(gets(access, 'claims')).toEqual([]);
      expect(gets(access, 'members')).toEqual(['read']);
    }));

    it('counts wherever else the table was named', fakeAsync(() => {
      const access = take({
        places: [claims, { apis: ['shop'], table: 'members' }],
        not: [{ verbs: all, places: [claims] }],
      });
      expect(Object.keys(access.tables)).toEqual(['members']);
    }));

    it('takes single verbs of what was given', fakeAsync(() => {
      const access = take({
        verbs: all,
        places: [claims],
        not: [{ verbs: ['delete'], places: [] }],
      });
      expect(gets(access, 'claims')).toEqual(['read', 'create', 'change']);
    }));
  });

  describe('which rows a sentence means', () => {
    const claims = { apis: ['shop'], table: 'claims' };
    const members = { apis: ['shop'], table: 'members' };
    const region = { api: 'shop', table: 'claims', name: 'region' };
    const said = (more: Partial<AskedRows> = {}): AskedRows => ({
      text: 'where region is 3',
      conditions: [{ column: 'region', operator: '=', value: '3', at: [] }],
      open: false,
      places: [claims],
      known: [],
      ...more,
    });
    const take = (rows: AskedRows[], places: Place[] = [claims]) => {
      store
        .take([
          {
            who: { name: 'Dashboard', kind: 'new', agent: false },
            verbs: ['read'],
            places,
            limit: null,
            like: null,
            columns: [],
            rows,
          },
        ])
        .subscribe();
      settle();
      if (checks.length) answer('one');
      return store.callers()[0].ref;
    };
    const filters = (table = 'claims') =>
      store.callers()[0].access['shop'].tables[table].filters;

    it('are the condition of the table', fakeAsync(() => {
      take([said()]);
      expect(filters()).toEqual([
        { name: 'region', operator: '=', value: '3' },
      ]);
      expect(store.missing()).toBeNull();
      expect(JSON.stringify(store.body())).toContain('"region"');
    }));

    it('gives nothing while a part was not understood', fakeAsync(() => {
      const ref = take([
        said({ text: 'only open', conditions: [], open: true }),
      ]);
      expect(filters()).toEqual([]);
      expect(store.body()).toBeNull();
      expect(store.missing()).toBe('rows');
      expect(store.rowsAsked()).toMatchObject({ api: 'shop', table: 'claims' });
      expect(store.openRowsOf(ref, 'shop', 'claims')?.text).toBe('only open');
      // A condition that is begun is none.
      const one = { name: 'status', operator: '=', value: '' };
      store.setFilters(ref, 'shop', 'claims', [one]);
      settle();
      expect(store.missing()).toBe('rows');
      store.setFilters(ref, 'shop', 'claims', [{ ...one, value: 'open' }]);
      settle();
      expect(store.missing()).not.toBe('rows');
      expect(store.body()).not.toBeNull();
    }));

    it('waits as long until it is taken out', fakeAsync(() => {
      const ref = take([said({ open: true })]);
      expect(store.missing()).toBe('rows');
      store.takeRowsOut(ref, 'shop', 'claims');
      settle();
      expect(filters()).toEqual([]);
      expect(store.missing()).not.toBe('rows');
    }));

    it('needs a column that the table has', fakeAsync(() => {
      take([said({ known: ['shop.claims'] })]);
      expect(filters()).toEqual([{ name: '', operator: '=', value: '3' }]);
      expect(store.missing()).toBe('rows');
    }));

    it('are those of the table that has the column', fakeAsync(() => {
      const [condition] = said().conditions;
      take(
        [
          said({
            conditions: [{ ...condition, at: [region] }],
            places: [claims, members],
            known: ['shop.claims', 'shop.members'],
          }),
        ],
        [claims, members]
      );
      expect(filters()).toHaveLength(1);
      expect(filters('members')).toEqual([]);
      expect(store.missing()).toBeNull();
    }));

    it('asks where two conditions name one column', fakeAsync(() => {
      take([
        said(),
        said({
          text: 'where region is 4',
          conditions: [{ column: 'region', operator: '=', value: '4', at: [] }],
        }),
      ]);
      expect(filters()).toHaveLength(2);
      expect(store.missing()).toBe('rows');
      const { ref } = store.callers()[0];
      store.takeInstead(ref, 'shop', 'claims');
      settle();
      expect(filters()).toEqual([
        { name: 'region', operator: '=', value: '4' },
      ]);
      expect(store.missing()).not.toBe('rows');
    }));

    it('keeps both conditions on one column when they are right', fakeAsync(() => {
      const ref = take([
        said(),
        said({
          text: 'where region is 4',
          conditions: [{ column: 'region', operator: '=', value: '4', at: [] }],
        }),
      ]);
      expect(store.missing()).toBe('rows');
      store.settleRows(ref, 'shop', 'claims');
      expect(filters()).toHaveLength(2);
      expect(store.missing()).not.toBe('rows');
    }));

    it('wait for a table where a whole API was named', fakeAsync(() => {
      const whole = { apis: ['shop'], table: null };
      const ref = take([said({ places: [whole] })], [whole]);
      expect(store.looseRows()).toHaveLength(1);
      expect(store.body()).toBeNull();
      read(ref, 'claims');
      settle();
      expect(filters()).toEqual([
        { name: 'region', operator: '=', value: '3' },
      ]);
      expect(store.looseRows()).toEqual([]);
      // All tables are more than the condition was said of.
      store.setEvery(ref, 'shop', ['read']);
      expect(store.looseRows()).toHaveLength(1);
      expect(store.body()).toBeNull();
      store.dropRows(store.looseRows()[0]);
      expect(store.looseRows()).toEqual([]);
    }));

    it('stay open in a draft that is found again', fakeAsync(() => {
      take([said({ open: true })]);
      const kept = store.saved();
      store.restore();
      expect(store.openRows()).toEqual([]);
      store.restore(kept);
      expect(store.missing()).toBe('rows');
      store.drop(store.callers()[0].ref);
      expect(store.openRows()).toEqual([]);
    }));
  });

  describe('a draft that was kept for a person', () => {
    const KEPT = {
      id: 'a1',
      madeBy: { name: 'Dana', client: 'Claude', ai: true },
      callers: [{ role: 'r1', key: 'k1', kind: 'agent', name: 'Loans' }],
      notes: [],
      draft: {
        name: 'Prepared by Claude: Loans',
        roles: [
          {
            ref: 'r1',
            id: null,
            name: 'Loans',
            access: [
              {
                service: 'shop',
                component: '_table/claims/*',
                can: 'r',
                filters: [],
                requestorMask: 3,
              },
            ],
          },
        ],
        keys: [{ ref: 'k1', id: null, name: 'Loans', role: 'r1' }],
        limits: [],
        data: [],
      },
    };
    const asked = () =>
      TestBed.inject(HttpTestingController).expectOne(({ url }) =>
        url.endsWith('system/rule_draft/a1')
      );
    const open = () => {
      store.openKept('a1').subscribe();
      asked().flush(KEPT);
      settle();
      answer('one');
    };

    const press = () => {
      store.save().subscribe();
      // An agent gets a server, and the names that are taken are read before.
      TestBed.inject(HttpTestingController)
        .expectOne(({ url }) => url.endsWith('system/service'))
        .flush({ resource: [] });
      tick();
    };

    it('can be changed and is made live as what was kept', fakeAsync(() => {
      open();
      const [{ ref, name, kind }] = store.callers();
      expect([name, kind]).toEqual(['Loans', 'agent']);
      expect(store.prepared()).toMatchObject({
        name: 'Dana',
        client: 'Claude',
      });
      read(ref, 'members');
      settle();
      answer('two');
      expect(store.body()?.name).toMatch(/^Prepared by Claude: /);
      press();
      expect(save).toHaveBeenCalledWith(
        expect.objectContaining({ kept: 'a1' })
      );
      // It is still the same one after another page was open.
      const left = store.saved();
      store.restore();
      expect(store.prepared()).toBeNull();
      store.restore(left);
      expect(store.prepared()?.id).toBe('a1');
    }));

    it('says so when somebody else was faster', fakeAsync(() => {
      open();
      save.mockReturnValueOnce(
        throwError(() => new HttpErrorResponse({ status: 409 }))
      );
      press();
      asked().flush({
        id: 'a1',
        state: 'used',
        used: { by: 'Rob', at: '2026-12-01T10:00:00Z', changeId: 'c1' },
      });
      expect(store.closed()).toMatchObject({ why: 'used', by: 'Rob' });
      expect(store.busy()).toBe(false);
    }));

    it('has ended where the server knows none', fakeAsync(() => {
      store.openKept('a1').subscribe();
      asked().flush({}, { status: 404, statusText: 'Not Found' });
      expect(store.closed()).toEqual({ why: 'ended' });
      expect(store.callers()).toEqual([]);
    }));
  });
});
