import { Component, Input, computed, signal } from '@angular/core';
import {
  ComponentFixture,
  TestBed,
  fakeAsync,
  flush,
  tick,
} from '@angular/core/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoService, TranslocoTestingModule } from '@ngneat/transloco';
import {
  BehaviorSubject,
  NEVER,
  Observable,
  Subject,
  of,
  throwError,
} from 'rxjs';
import { DfEmptyServerService } from '../shared/shell/df-empty-server.service';
import { DfDraftGridComponent } from './df-draft-grid.component';
import { DfDraftPageComponent } from './df-draft-page.component';
import { DfDraftSideComponent } from './df-draft-side.component';
import { DfFirstPageComponent } from './df-first-page.component';
import type { DraftCaller } from './draft-model';
import type { Closed, Prepared } from './prepared';
import { KeptDrafts } from './kept-drafts';
import type { Needed } from './needed-columns';
import type { ConfirmDialogOptions } from '../shared/components/df-confirm-dialog/df-confirm-dialog.component';
import { DfLineService } from '../shared/shell/df-line.service';
import { DraftSaved, DraftStore, Missing } from './draft.store';

/* eslint-disable @typescript-eslint/no-var-requires */
const EN = require('../../assets/i18n/en.json');
const RULES = require('../../assets/i18n/rules/en.json');
const DRAFT = require('../../assets/i18n/draft/en.json');
/* eslint-enable @typescript-eslint/no-var-requires */

@Component({ selector: 'df-draft-grid', standalone: true, template: '' })
class GridStubComponent {
  @Input() compare = 1;
  @Input() canAsk = false;
}
@Component({ selector: 'df-draft-side', standalone: true, template: '' })
class SideStubComponent {}
@Component({ selector: 'df-first-page', standalone: true, template: '' })
class FirstStubComponent {}

describe('"Make it live" on a draft', () => {
  let fixture: ComponentFixture<DfDraftPageComponent>;
  const missing = signal<Missing | null>(null);
  const check = signal<object | null>(null);
  const save = jest.fn(() => NEVER);
  const setVerbs = jest.fn();
  const setEvery = jest.fn();
  const looseRows = signal<object[]>([]);
  const dropRows = jest.fn();
  const needed = signal<Needed[]>([]);
  const choose = jest.fn();
  const prepared = signal<Prepared | null>(null);
  const closed = signal<Closed | null>(null);
  const openKept = jest.fn((): Observable<unknown> => of(null));
  const query = new BehaviorSubject(convertToParamMap({}));

  beforeEach(fakeAsync(() => {
    missing.set(null);
    check.set(null);
    looseRows.set([]);
    needed.set([]);
    choose.mockClear();
    prepared.set(null);
    closed.set(null);
    openKept.mockClear();
    save.mockClear();
    setVerbs.mockClear();
    setEvery.mockClear();
    query.next(convertToParamMap({}));
    const callers = signal<DraftCaller[]>([]);
    const caller = (name: string) =>
      ({
        ref: 1,
        name,
        kind: 'key',
        access: {},
        real: {},
        columns: {},
        only: {},
        touched: [],
        existing: null,
      }) as unknown as DraftCaller;
    const NOBODY = { name: '', email: '' };
    const restore = jest.fn((from?: DraftSaved) =>
      callers.set([...(from?.callers ?? [])])
    );
    const store = {
      callers,
      restore,
      begun: () => callers().some(({ name }) => !!name),
      saved: (): DraftSaved => ({
        callers: callers(),
        unclear: [],
        receiver: NOBODY,
        decider: NOBODY,
        whatFor: '',
      }),
      unclear: signal([]),
      error: signal(null),
      checkError: signal(null),
      check,
      missing,
      ready: computed(() => !missing()),
      busy: signal(false),
      checking: signal(false),
      looking: signal(false),
      problem: signal(null),
      coverage: signal('none'),
      body: signal(null),
      newTables: signal([]),
      undecided: signal([]),
      looseRows,
      rowsAsked: signal(null),
      loosen: jest.fn(),
      dropRows,
      needed,
      choose,
      prepared,
      closed,
      openKept,
      stillOpen: () => of(null),
      scanned: signal(false),
      found: signal([]),
      notFound: signal([]),
      changed: () => [],
      limits: () => false,
      laterOf: () => ({ said: null, waits: false }),
      tables: () => [],
      names: () => ({
        callers: [{ id: 'key:4', name: 'Shop' }],
        roles: [],
        apis: [],
      }),
      sharing: () => [],
      api: (name: string) =>
        name === 'shop' ? { name: 'shop', kind: 'tables' } : null,
      unchanged: () => false,
      startWith: (id: string) => {
        const one = {
          ...caller('Shop'),
          existing: id,
          access: {
            shop: {
              every: null,
              tables: { claims: { verbs: ['read', 'change'], filters: [] } },
            },
          },
        } as unknown as DraftCaller;
        callers.set([one]);
        return of(one);
      },
      setVerbs,
      setEvery,
      caller: () => callers()[0],
      startNew: (name: string) => {
        const one = caller(name);
        callers.set([one]);
        return one;
      },
      rename: (_: number, name: string) => callers.set([caller(name)]),
      save,
      rules: {
        book: signal({
          apis: [],
          api: () => ({}),
          facts: { sheet: { roles: [] } },
        }),
        sheet: signal(null),
        state: signal('ready'),
      },
    };
    TestBed.configureTestingModule({
      imports: [
        DfDraftPageComponent,
        HttpClientTestingModule,
        MatDialogModule,
        MatSnackBarModule,
        RouterTestingModule,
        TranslocoTestingModule.forRoot({
          langs: { en: { ...EN, rules: RULES, draft: DRAFT } },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: { queryParamMap: query },
        },
        {
          provide: DfEmptyServerService,
          useValue: { empty: signal(false) },
        },
      ],
    });
    TestBed.overrideComponent(DfDraftPageComponent, {
      remove: {
        imports: [
          DfDraftGridComponent,
          DfDraftSideComponent,
          DfFirstPageComponent,
        ],
      },
      add: {
        imports: [GridStubComponent, SideStubComponent, FirstStubComponent],
      },
    });
    TestBed.overrideComponent(DfDraftPageComponent, {
      set: { providers: [{ provide: DraftStore, useValue: store }] },
    });
    fixture = TestBed.createComponent(DfDraftPageComponent);
    document.body.append(fixture.nativeElement);
    fixture.detectChanges();
    tick(2_000);
    fixture.detectChanges();
    flush();
  }));

  const at = (id: string): HTMLElement | null =>
    fixture.nativeElement.querySelector(`[data-testid="${id}"]`);
  const make = () => {
    at('draft-make')?.click();
    tick();
    fixture.detectChanges();
  };

  it('says what is missing, and leads there', fakeAsync(() => {
    missing.set('name');
    fixture.detectChanges();
    expect(at('draft-make')?.getAttribute('aria-disabled')).toBe('true');
    // Nobody is told off before the press.
    expect(at('draft-lacks')).toBeNull();
    make();
    expect(save).not.toHaveBeenCalled();
    expect(at('draft-lacks')?.textContent?.trim()).toBe('It has no name yet.');
    expect(document.activeElement).toBe(at('draft-name'));
    expect(at('draft-name')?.getAttribute('aria-invalid')).toBe('true');
    // As soon as it is there, nothing says so any more.
    missing.set(null);
    fixture.detectChanges();
    expect(at('draft-lacks')).toBeNull();
  }));

  it('asks about rows that are of no table yet', fakeAsync(() => {
    const one = { ref: 1, api: null, table: null, text: 'only open ones' };
    looseRows.set([one]);
    missing.set('rows');
    fixture.detectChanges();
    expect(at('draft-loose')?.textContent).toContain('only open ones');
    make();
    expect(save).not.toHaveBeenCalled();
    expect(at('draft-lacks')?.textContent?.trim()).toBe(
      'Say which rows are meant, or take the condition out.'
    );
    at('draft-loose')?.querySelector('button')?.click();
    expect(dropRows).toHaveBeenCalledWith(one);
  }));

  it('goes live at once when nobody loses anything', fakeAsync(() => {
    make();
    expect(save).toHaveBeenCalledTimes(1);
  }));

  it.each([
    ['allows', {}, ['read', 'change']],
    ['takes back', { take: 'read' }, ['change']],
  ])('%s reading, and leaves the rest as it is', (_, more, verbs) => {
    query.next(
      convertToParamMap({
        caller: 'key:4',
        api: 'shop',
        table: 'claims',
        ...more,
      })
    );
    fixture.detectChanges();
    expect(setVerbs).toHaveBeenCalledWith(1, 'shop', 'claims', verbs);
  });

  it('leaves what a caller may do in an API where no table is named', () => {
    query.next(convertToParamMap({ caller: 'key:4', api: 'shop' }));
    fixture.detectChanges();
    expect(fixture.componentInstance['near']).toBe('shop');
    expect(setEvery).not.toHaveBeenCalled();
    expect(setVerbs).not.toHaveBeenCalled();
  });

  const go = (params: Record<string, string>) => {
    query.next(convertToParamMap(params));
    tick(2_000);
    fixture.detectChanges();
    flush();
  };
  const name = () =>
    fixture.componentInstance.callers().map(one => one.name)[0];

  describe('that was prepared by an AI client', () => {
    const BY = {
      id: 'a1',
      name: 'Dana',
      client: 'Claude',
      ai: true,
      title: '',
      notes: ['members is left out.'],
    };
    const said = () =>
      at('draft-prepared')?.textContent?.replace(/\s+/g, ' ').trim();

    it('says who prepared it, for whom, and what one should know', fakeAsync(() => {
      openKept.mockImplementationOnce(() => {
        prepared.set(BY);
        return of(null);
      });
      go({ id: 'a1' });
      expect(openKept).toHaveBeenCalledWith('a1');
      expect(said()).toBe(
        'Prepared by Claude, for Dana. Nothing is live. 1 note'
      );
      expect(at('draft-notes')).toBeNull();
      at('draft-prepared')?.querySelector('button')?.click();
      fixture.detectChanges();
      expect(at('draft-notes')?.textContent).toContain('members is left out.');
    }));

    it.each([
      [{ client: null }, 'Prepared by an AI client, for Dana.'],
      [{ name: '' }, 'Prepared by Claude.'],
      [{ ai: false, client: null }, 'Prepared by Dana.'],
    ])('names those who are known: %j', (more, text) => {
      prepared.set({ ...BY, ...more } as Prepared);
      fixture.detectChanges();
      expect(said()).toContain(text);
    });

    it.each<[Closed, string, string | null]>([
      [{ why: 'ended' }, 'This draft has ended', null],
      [
        { why: 'used', by: 'Rob', at: '2026-12-01T10:00:00Z', change: 'c1' },
        'This draft is live',
        'activity',
      ],
      [
        { why: 'replaced', by: 'b2' },
        'A later draft took its place',
        'draft?id=b2',
      ],
    ])('leads on where nothing can be made live: %j', (why, title, door) => {
      closed.set(why);
      fixture.detectChanges();
      expect(at('draft-closed')?.textContent?.trim()).toBe(title);
      expect(at('draft-make')).toBeNull();
      const links = [...fixture.nativeElement.querySelectorAll('a')].map(
        one => one.getAttribute('href') as string
      );
      if (door) expect(links[0]).toContain(door);
      expect(links).toHaveLength(door ? 2 : 1);
    });

    it('can be asked for again when it could not be read', fakeAsync(() => {
      openKept.mockReturnValueOnce(throwError(() => new Error()));
      go({ id: 'a1' });
      const alert = fixture.nativeElement.querySelector('[role=alert]');
      expect(alert.textContent.trim()).toBe('The draft could not be read.');
    }));
  });

  it('finds a draft again at the address where it was left', fakeAsync(() => {
    go({ kind: 'agent' });
    fixture.componentInstance.store.rename(1, 'Reports');
    go({ like: '' });
    expect(name()).toBe('');
    // The other one is named, with the way to it.
    expect(at('draft-waits')?.textContent).toContain('Reports');
    expect(
      at('draft-waits')?.querySelector('a')?.getAttribute('href')
    ).toContain('kind=agent');
    go({ kind: 'agent' });
    expect(name()).toBe('Reports');
    expect(at('draft-back')).not.toBeNull();
    at('draft-back')?.querySelector('button')?.click();
    tick(2_000);
    fixture.detectChanges();
    flush();
    expect(name()).toBe('');
    expect(at('draft-back')).toBeNull();
  }));

  it('finds it again after another page was open', fakeAsync(() => {
    go({ kind: 'agent' });
    fixture.componentInstance.store.rename(1, 'Reports');
    fixture.destroy();
    const left = TestBed.inject(KeptDrafts).of('kind=agent');
    expect(left?.store.callers[0].name).toBe('Reports');
  }));

  it('keeps nothing that was given up, or that nobody began', fakeAsync(() => {
    go({ kind: 'agent' });
    go({ like: '' });
    expect(at('draft-waits')).toBeNull();
    go({ kind: 'agent' });
    expect(at('draft-back')).toBeNull();
    fixture.componentInstance.store.rename(1, 'Reports');
    const navigate = jest.spyOn(TestBed.inject(Router), 'navigate');
    navigate.mockResolvedValue(true);
    fixture.componentInstance.discard();
    fixture.destroy();
    expect(TestBed.inject(KeptDrafts).of('kind=agent')).toBeNull();
  }));

  it('says that a pasted text is gone only where the page was loaded again', fakeAsync(() => {
    go({ from: 'request' });
    expect(at('draft-lost')).not.toBeNull();
    const open = jest.spyOn(TestBed.inject(DfLineService), 'open');
    at('draft-lost')?.querySelector('button')?.click();
    expect(open).toHaveBeenCalled();
    go({ kind: 'agent' });
    TestBed.inject(KeptDrafts).notePasted('rule');
    go({ from: 'request' });
    expect(at('draft-lost')).toBeNull();
  }));

  it('says that nobody else is hit only where the server said so', () => {
    const store = fixture.componentInstance.store as unknown as {
      body: { set(body: object): void };
    };
    store.body.set({});
    const none = 'Nobody else gets anything different.';
    const sub = () => at('draft-sub')?.textContent ?? '';
    // A server that does not know it leaves it out.
    check.set({});
    fixture.detectChanges();
    expect(sub()).not.toContain(none);
    check.set({ others: [] });
    fixture.detectChanges();
    expect(sub()).toContain(none);
    check.set({
      others: [
        {
          caller: 'key:5',
          name: 'Batch',
          tables: [],
          columns: [{ service: 'shop', table: 'claims', column: 'born' }],
        },
      ],
    });
    fixture.detectChanges();
    expect(sub()).not.toContain(none);
    expect(at('draft-others')?.textContent).toContain('Batch: claims.born');
  });

  it('says what is taken away where reading goes on', () => {
    const one = { caller: 'key:4', service: 'shop' };
    check.set({
      hit: [
        { ...one, table: 'claims', loses: 'd' },
        { ...one, table: 'members', loses: 'rcud' },
        { ...one, table: 'plans', loses: '' },
        {
          ...one,
          table: null,
          component: '_proc/close_month',
          loses: 'rc',
        },
      ],
    });
    expect(fixture.componentInstance.hit().map(({ text }) => text)).toEqual([
      'Shop loses delete on claims, members, close_month.',
      'Shop gets fewer rows of plans.',
    ]);
  });

  it.each([
    ['other', 'Give other rows?', 'Shop gets other rows of plans.'],
    ['fewer', 'Give fewer rows?', 'Shop gets fewer rows of plans.'],
  ])(
    'asks about rows where only they change: %s',
    fakeAsync((rows: string, title: string, text: string) => {
      check.set({
        hit: [
          { caller: 'key:4', service: 'shop', table: 'plans', loses: '', rows },
        ],
      });
      const open = jest
        .spyOn(TestBed.inject(MatDialog), 'open')
        .mockReturnValue({ afterClosed: () => NEVER } as never);
      fixture.detectChanges();
      expect(at('draft-hit')?.textContent?.trim()).toBe(text);
      make();
      const data = open.mock.calls[0][1]?.data as ConfirmDialogOptions;
      expect(TestBed.inject(TranslocoService).translate(data.title)).toBe(
        title
      );
      expect(data).toMatchObject({
        confirm: 'draft.make.one',
        destructive: false,
        params: { who: text },
      });
      flush();
    })
  );

  it('says what a condition needs, and has it decided there', () => {
    const at_ = (column: string) => ({ api: 'shop', table: 'plans', column });
    needed.set([
      { ref: 1, who: 'Shop', by: 'rows', columns: [at_('site_id')] },
      {
        ref: 1,
        who: 'Shop',
        by: 'links',
        columns: [at_('id'), { ...at_('plan_id'), table: 'claims' }],
      },
    ]);
    fixture.detectChanges();
    const [rows, links] = fixture.nativeElement.querySelectorAll(
      '[data-testid=draft-needed]'
    );
    expect(rows.textContent).toContain(
      'plans.site_id says which rows Shop gets, and nobody has decided about it.'
    );
    expect(links.textContent).toContain(
      'plans.id and claims.plan_id link tables that Shop reads'
    );
    expect(links.textContent).toContain('Give them as stored');
    // The way to it stands beside the press, which is always in view.
    const door = fixture.nativeElement.querySelector(
      '.df-actions [data-testid=draft-needed-door]'
    );
    expect(door.textContent).toContain('Needed, but held back: 3 columns');
    door.click();
    expect(document.activeElement).toBe(
      rows.querySelector('[data-testid=needed-stored]')
    );
    links.querySelector('[data-testid=needed-stored]').click();
    expect(choose.mock.calls).toEqual([
      [1, 'shop', 'plans', ['id'], 'stored'],
      [1, 'shop', 'claims', ['plan_id'], 'stored'],
    ]);
    choose.mockClear();
    rows.querySelector('[data-testid=needed-back]').click();
    expect(choose.mock.calls).toEqual([
      [1, 'shop', 'plans', ['site_id'], 'nothing'],
    ]);
    needed.set([]);
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('[data-testid=draft-needed-door]')
    ).toBeNull();
  });

  it('asks in a dialog before it takes something away', fakeAsync(() => {
    check.set({ hit: [{ caller: 'key:4', service: 'shop', table: 'claims' }] });
    const answered = new Subject<boolean | undefined>();
    const dialog = { afterClosed: () => answered, disableClose: true };
    const open = jest
      .spyOn(TestBed.inject(MatDialog), 'open')
      .mockReturnValue(dialog as never);
    fixture.detectChanges();
    make();
    expect(open).toHaveBeenCalledTimes(1);
    // A double click does not close it unread; a moment later it can be left.
    expect(open.mock.calls[0][1]?.disableClose).toBe(true);
    expect(dialog.disableClose).toBe(true);
    tick(500);
    expect(dialog.disableClose).toBe(false);
    expect(open.mock.calls[0][1]?.data).toMatchObject({
      confirm: 'draft.make.anyway',
      destructive: true,
      params: { who: 'Shop loses claims.' },
    });
    expect(save).not.toHaveBeenCalled();
    answered.next(undefined);
    expect(save).not.toHaveBeenCalled();
    answered.next(true);
    expect(save).toHaveBeenCalledTimes(1);
    // It stays with the change, for whoever reads it later.
    expect(save).toHaveBeenCalledWith(
      expect.arrayContaining([
        { about: 'others', text: expect.stringContaining('claims') },
      ])
    );
  }));
});
