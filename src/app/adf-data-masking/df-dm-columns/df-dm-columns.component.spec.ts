import {
  provideRealValues,
  reads,
  realValues,
  valuesCaller,
} from 'src/app/shared/access/real-values.fixture';
import { ChangeDetectorRef } from '@angular/core';
import {
  ComponentFixture,
  TestBed,
  fakeAsync,
  flush,
  tick,
} from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import { DfDmColumnsComponent, PAGE_ROWS } from './df-dm-columns.component';
import { DfUndoToastService } from 'src/app/shared/components/df-undo-toast/df-undo-toast.component';
import { DataMaskingStore, summarize } from '../data-masking.store';
import { DfDataMaskingApiService } from '../data-masking-api.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { column, dmTransloco } from '../dm-testing';
import { MaskedColumn } from '../data-masking.types';

describe('DfDmColumnsComponent (review flow)', () => {
  let fixture: ComponentFixture<DfDmColumnsComponent>;
  let store: DataMaskingStore;
  let api: { decide: jest.Mock };

  const cols: MaskedColumn[] = [
    column({
      id: 'crm.a.dob',
      table: 'a',
      column: 'dob',
      verdict: 'review',
      class: 'date_of_birth',
      tier: 'identity',
      example: '1984-••',
      format: 'year',
    }),
    column({ id: 'crm.a.ssn', table: 'a', column: 'ssn' }),
    column({
      id: 'crm.a.note',
      table: 'a',
      column: 'note',
      verdict: 'clear',
      class: null,
      tier: null,
      example: null,
    }),
    column({
      id: 'crm.b.name',
      table: 'b',
      column: 'name',
      verdict: 'review',
      class: 'person_name',
      tier: 'identity',
      example: 'NAME_0001c3d4',
      format: 'token',
    }),
  ];

  const el = () => fixture.nativeElement as HTMLElement;
  const rows = () =>
    Array.from(el().querySelectorAll('[data-testid="dm-row"]'));

  beforeEach(() => {
    api = {
      decide: jest.fn((id: string, cls: string | null) =>
        of({
          ...cols.find(c => c.id === id)!,
          class: cls,
          verdict: cls ? 'masked' : 'clear',
          source: 'admin',
        })
      ),
    };
    TestBed.configureTestingModule({
      imports: [DfDmColumnsComponent, NoopAnimationsModule, dmTransloco()],
      providers: [
        provideRealValues(),
        provideRouter([]),
        DataMaskingStore,
        { provide: DfDataMaskingApiService, useValue: api },
        {
          provide: DfSnackbarService,
          useValue: { openSnackBar: jest.fn(), openError: jest.fn() },
        },
        {
          provide: DfUndoToastService,
          useValue: { open: jest.fn(), close: jest.fn() },
        },
      ],
    });
    store = TestBed.inject(DataMaskingStore);
    store.loading = false;
    store.overview = {
      mode: 'preview',
      scan: { status: 'idle', columns: 4, finishedAt: '2026-10-28T00:00:00Z' },
      counts: { masked: 1, review: 2, clear: 1 },
      you: { canGrant: true, seesRealValues: false },
    };
    const list = cols.map(c => ({ ...c }));
    store.columns.set('crm', list);
    store.services = [
      {
        service: 'crm',
        label: 'CRM database',
        tables: [
          summarize(
            'a',
            list.filter(c => c.table === 'a')
          ),
          summarize(
            'b',
            list.filter(c => c.table === 'b')
          ),
        ],
      },
    ];
    fixture = TestBed.createComponent(DfDmColumnsComponent);
    fixture.detectChanges();
  });

  it('opens on what is to confirm, over all tables', () => {
    expect(fixture.componentInstance.filter).toBe('review');
    expect(rows().length).toBe(2);
    expect(rows()[0].textContent).toContain('dob');
    expect(rows()[1].textContent).toContain('name');
    expect(el().querySelectorAll('[data-testid="dm-keep"]').length).toBe(2);
  });

  it('says what was decided, by whom, and that no reason was given', () => {
    const cmp = fixture.componentInstance;
    const by = (over: Partial<MaskedColumn>) =>
      cmp.decidedTip(
        column({
          source: 'admin',
          decidedBy: 'Ada',
          decidedAt: new Date().toISOString(),
          ...over,
        })
      );
    expect(by({ verdict: 'clear' })).toMatch(
      /^Marked not personal by Ada .*, without a reason$/
    );
    expect(by({ verdict: 'clear', reason: 'A room' })).toMatch(/\. A room$/);
    expect(by({ verdict: 'masked' })).toMatch(/^Marked personal by Ada /);
  });

  it('says of a free text that the names in it stay readable', () => {
    const { namesStay } = fixture.componentInstance;
    const text = column({ class: 'free_text_pii', format: 'span' });
    expect(namesStay(text)).toBe(true);
    expect(namesStay({ ...text, format: 'redact' })).toBe(false);
  });

  it('keeps the hint on the column with the same number until it is decided', () => {
    const cmp = fixture.componentInstance;
    const ssn = column({
      id: 'crm.a.ssn',
      table: 'a',
      column: 'ssn',
      class: 'national_id',
    });
    const tax = column({
      id: 'crm.a.tax_id',
      table: 'a',
      column: 'tax_id',
      class: 'tax_id',
    });
    store.columns.set('crm', [ssn, tax]);
    store.version++;
    store.overview = {
      ...store.overview!,
      classGroups: [
        {
          id: 'government',
          label: 'Government numbers',
          classes: ['national_id', 'tax_id'],
          note: 'They can be the same.',
        },
      ],
    };
    const get = (one: 'real' | 'masked', other: 'real' | 'masked') =>
      (store.values = realValues(
        [
          valuesCaller('key', 4, {
            name: 'Web',
            reads: [reads('crm', 'a', { ssn: one, tax_id: other })],
          }),
        ],
        { byCaller: true }
      ));
    get('real', 'real');
    expect(cmp.kinHint(tax)).toBe('');
    get('masked', 'real');
    expect(cmp.kinHint(tax)).toBe(
      'They can be the same. a.ssn is covered, this one goes out as stored.'
    );
    expect(cmp.kinHint(ssn)).toBe('');
    get('masked', 'masked');
    expect(cmp.kinHint(tax)).toBe('');
    // Said to be meant: nobody is asked again.
    get('masked', 'real');
    const note = jest
      .spyOn(cmp['decisions'], 'noteOpened')
      .mockImplementation();
    cmp.onPurpose(tax);
    expect(note.mock.calls[0][1]).toEqual(['crm.a.tax_id']);
  });

  it('counts anew once it is known who gets what', () => {
    const page = fixture.componentInstance;
    expect(page.count('review')).toBe(2);
    // Nothing says so on the page before that.
    const number = () =>
      (fixture.nativeElement as HTMLElement).querySelector(
        '[data-testid="dm-filter-review"] .filter-n'
      )?.textContent;
    store.values = undefined;
    store.version++;
    fixture.detectChanges();
    expect(number()).toBeUndefined();
    store.values = realValues([
      valuesCaller('key', 4, {
        waiting: [cols.find(c => c.column === 'name') as MaskedColumn],
      }),
    ]);
    fixture.detectChanges();
    expect(page.count('review')).toBe(1);
    expect(number()?.trim()).toBe('1');
    // What reaches somebody stands first.
    expect(rows()[0].textContent).toContain('name');
    // The rows follow the number, under the same filter.
    store.values = realValues([valuesCaller('key', 4, { waiting: [] })]);
    fixture.detectChanges();
    expect([page.filter, page.count('review'), rows().length]).toEqual([
      'review',
      0,
      0,
    ]);
  });

  it('"To check" lists as many as it counts, and the rest has a list of its own', () => {
    const page = fixture.componentInstance;
    expect(page.filters).not.toContain('later');
    // A key the scan could not judge.
    const note = store.columns.get('crm')?.find(c => c.column === 'note');
    Object.assign(note as MaskedColumn, { stands: 'decide' });
    page.setFilter('review');
    expect([page.rows.length, page.count('review')]).toEqual([2, 2]);
    expect(page.filters).toContain('later');
    page.setFilter('later');
    expect(page.rows.map(c => c.column)).toEqual(['note']);
    expect(page.count('later')).toBe(1);
  });

  it('gives way to what there is, until somebody presses a filter', () => {
    const page = fixture.componentInstance;
    // Both wait, and nobody gets them.
    store.values = realValues([valuesCaller('key', 4, { waiting: [] })]);
    fixture.detectChanges();
    expect(page.filter).toBe('masked');
    // A link that names what waits finds it.
    store.filter = 'review';
    page.reset();
    expect([page.filter, page.rows.length]).toEqual(['later', 2]);
    page.setFilter('review');
    fixture.detectChanges();
    expect(page.filter).toBe('review');
    expect(el().textContent).toContain('Nothing to check now. 2 can wait.');
  });

  it('finds a kind of data in everyday words', () => {
    const page = fixture.componentInstance;
    const found = (q: string) => {
      page.search = q;
      page.onSearch();
      return page.rows.map(c => c.column);
    };
    expect(found('social security')).toEqual(['ssn']);
    expect(found('birthday')).toEqual(['dob']);
    // Words count from their beginning.
    expect(found('curity')).toEqual([]);
  });

  it('keep masked records the decision without removing the row', fakeAsync(() => {
    (
      el().querySelector('[data-testid="dm-keep"]') as HTMLButtonElement
    ).click();
    fixture.detectChanges();
    expect(api.decide).toHaveBeenCalledWith('crm.a.dob', 'date_of_birth');
    expect(rows().length).toBe(2);
    expect(rows()[0].querySelector('[data-testid="dm-decided"]')).toBeTruthy();
    expect(store.counts.review).toBe(1);
    expect(store.counts.masked).toBe(2);
    tick(1000);
  }));

  it('decides all columns of a table that nothing was found in, with a reason', () => {
    const cmp = fixture.componentInstance;
    const none = ['x', 'y'].map(name =>
      column({
        id: `crm.a.${name}`,
        column: name,
        verdict: 'clear',
        class: null,
        source: 'detected',
        evidence: { ...column({}).evidence, lines: [] },
      })
    );
    cmp.filter = 'clear';
    cmp.rows = [...none, column({ id: 'crm.a.z', source: 'admin' })];
    jest.spyOn(store, 'allColumns').mockReturnValue(cmp.rows);
    const all = jest.spyOn(store, 'decideAll').mockImplementation();
    expect(cmp.open.map(c => c.id)).toEqual(['crm.a.x', 'crm.a.y']);
    cmp.askAll();
    cmp.reason = ' keys and amounts ';
    cmp.clearAll();
    expect(all).toHaveBeenCalledWith(none, null, 'keys and amounts');
    expect(cmp.picked.size).toBe(0);
  });

  it('decides ticked columns of several tables together', () => {
    const cmp = fixture.componentInstance;
    const none = ['a', 'b'].map(table =>
      column({
        id: `crm.${table}.member_id`,
        table,
        column: 'member_id',
        verdict: 'clear',
        class: null,
        source: 'detected',
        checked: false,
        uncheckedReason: 'key_column',
        reasonNeeded: table === 'b',
      })
    );
    jest.spyOn(store, 'allColumns').mockReturnValue(none);
    jest.spyOn(store, 'asksReason', 'get').mockReturnValue(true);
    const all = jest.spyOn(store, 'decideAll').mockImplementation();
    cmp.togglePick(none[0]);
    expect(cmp.needsReason(cmp.pickedColumns)).toBe(false);
    cmp.togglePick(none[1]);
    expect(cmp.needsReason(cmp.pickedColumns)).toBe(true);
    expect(cmp.pickedWords(cmp.pickedColumns)).toBe('2 columns in 2 tables');
    expect(cmp.kindsKnown(none)).toBe(false);
    cmp.keepPicked('special_category');
    expect(all).toHaveBeenCalledWith(none, 'special_category');
  });

  it('search narrows to matching columns and says when nothing matches', () => {
    const cmp = fixture.componentInstance;
    cmp.setFilter('all');
    cmp.search = 'ssn';
    cmp.onSearch();
    fixture.detectChanges();
    expect(rows().map(r => r.textContent)).toEqual([
      expect.stringContaining('ssn'),
    ]);
    cmp.search = 'zzz';
    cmp.onSearch();
    fixture.detectChanges();
    expect(el().textContent).toContain('No columns match "zzz"');
  });

  it('a search looks past the filter, and the filter comes back after it', () => {
    const cmp = fixture.componentInstance;
    expect(cmp.filter).toBe('review');
    cmp.search = 'ssn';
    cmp.onSearch();
    fixture.detectChanges();
    expect(rows()[0].textContent).toContain('ssn');
    expect([cmp.filter, cmp.count('all'), cmp.count('masked')]).toEqual([
      'all',
      1,
      1,
    ]);
    // A filter picked now narrows the search, and the empty list says so.
    cmp.setFilter('review');
    fixture.detectChanges();
    expect(el().textContent).toContain('No columns match "ssn" under To check');
    cmp.setFilter('all');
    cmp.clearSearch();
    expect(cmp.filter).toBe('all');
    cmp.setFilter('review');
    cmp.search = 'ssn';
    cmp.onSearch();
    cmp.clearSearch();
    expect(cmp.filter).toBe('review');
  });

  it('says what a filter keeps out of a search, and shows it', () => {
    const cmp = fixture.componentInstance;
    cmp.search = 'ssn';
    cmp.onSearch();
    cmp.setFilter('review');
    fixture.detectChanges();
    const hidden = () => el().querySelector('[data-testid="dm-hidden"]');
    expect(hidden()?.textContent).toContain('1 match hidden by the filter');
    hidden()?.querySelector('button')?.click();
    fixture.detectChanges();
    expect(rows()[0].textContent).toContain('ssn');
    expect(hidden()).toBeNull();
  });

  it('does not bring back a filter that came with a link', () => {
    const cmp = fixture.componentInstance;
    store.filter = 'review';
    cmp.reset();
    cmp.search = 'ssn';
    cmp.onSearch();
    cmp.clearSearch();
    expect(cmp.filter).toBe('all');
  });

  it('lists what a link asks for, the strictest kinds first', () => {
    const ids = ['crm.b.name', 'crm.a.ssn'];
    store.idFilter = { label: 'Unmasked', ids: new Set(ids) };
    fixture.componentInstance.reset();
    fixture.detectChanges();
    expect(rows()).toHaveLength(2);
    expect(rows()[0].textContent).toContain('ssn');
  });

  it('offers the same decision for columns of the same name', () => {
    const same = [1, 2].map(i =>
      column({
        id: `crm.t${i}.dob`,
        table: `t${i}`,
        column: 'dob',
        verdict: 'clear',
        class: null,
        tier: null,
      })
    );
    store.columns.get('crm')!.push(...same);
    const all = jest.spyOn(store, 'decideAll').mockImplementation();
    (el().querySelector('[data-testid="dm-keep"]') as HTMLElement).click();
    fixture.detectChanges();
    const offer = el().querySelector('[data-testid="dm-same"]');
    expect(offer?.textContent).toMatch(/dob.*t1, t2/);
    (
      el().querySelector('[data-testid="dm-same-apply"]') as HTMLElement
    ).click();
    expect(all.mock.calls[0][0].map(c => c.id)).toEqual([
      'crm.t1.dob',
      'crm.t2.dob',
    ]);
    expect(all.mock.calls[0][1]).toBe('date_of_birth');
    fixture.detectChanges();
    expect(el().querySelector('[data-testid="dm-same"]')).toBeNull();
    expect(document.activeElement).toBe(rows()[0]);
  });

  it('decides only the column of the row that was pressed', () => {
    const cmp = fixture.componentInstance;
    const first = cmp.rows.find(r => r.column === 'dob')!;
    const twin = { ...first, id: 'crm.t9.dob', table: 't9' };
    store.columns.get('crm')!.push(twin);
    const all = jest.spyOn(store, 'decideAll').mockImplementation();
    const one = jest.spyOn(store, 'decide').mockImplementation();
    cmp.decide(first, null);
    expect(all).not.toHaveBeenCalled();
    expect(one.mock.calls.map(([c]) => c.id)).toEqual([first.id]);
  });

  it('a filter brings the list into view', () => {
    const toolbar = el().querySelector('.toolbar')!;
    toolbar.scrollIntoView = jest.fn();
    (
      el().querySelector('[data-testid="dm-filter-masked"]') as HTMLElement
    ).click();
    expect(toolbar.scrollIntoView).toHaveBeenCalled();
  });

  it('"Not personal" is not offered for another kind of personal data', () => {
    const cmp = fixture.componentInstance;
    const at = (table: string, cls: string) =>
      column({ id: `crm.${table}.dob`, table, column: 'dob', class: cls });
    store.columns
      .get('crm')!
      .push(at('t1', 'date_of_birth'), at('t2', 'national_id'));
    const c = cmp.rows.find(r => r.column === 'dob')!;
    cmp.decide(c, null);
    fixture.detectChanges();
    expect(cmp.together?.others.map(o => o.table)).toEqual(['t1']);
    expect(
      el().querySelector('[data-testid="dm-same"]')?.textContent
    ).toContain('They count as personal data now.');
  });

  it('names who would get more before "Not personal" is saved', () => {
    const answered = new Subject<boolean>();
    const may = jest.fn(() => answered);
    jest
      .spyOn(fixture.componentInstance['injector'], 'get')
      .mockReturnValue({ may } as never);
    store.overview = { ...store.overview!, features: ['caller_decides'] };
    store.version++;
    fixture.detectChanges();
    expect(el().querySelector('[data-testid="dm-everybody"]')).not.toBeNull();
    el().querySelector<HTMLElement>('[data-testid="dm-clear"]')!.click();
    expect(may).toHaveBeenCalledTimes(1);
    expect(api['decide']).not.toHaveBeenCalled();
    answered.next(true);
    expect(api['decide']).toHaveBeenCalledTimes(1);
  });

  it('asks for a reason after "Not personal", where the server keeps one', async () => {
    const q = (id: string) =>
      el().querySelector<HTMLElement>(`[data-testid="${id}"]`);
    const clear = () => {
      q('dm-clear')!.click();
      fixture.detectChanges();
    };
    clear();
    expect(q('dm-reason')).toBeNull();
    fixture.componentInstance.undecide(store.columns.get('crm')![0]);

    store.overview = { ...store.overview!, features: ['undecide', 'reason'] };
    store.columns.get('crm')![0] = cols[0];
    store.version++;
    fixture.detectChanges();
    clear();
    const input = q('dm-reason-input') as HTMLInputElement;
    // Reviewing by keyboard goes on from the row.
    expect(document.activeElement).toBe(rows()[0]);
    await fixture.whenStable();
    input.value = ' Test data ';
    input.dispatchEvent(new Event('input'));
    const save = jest
      .spyOn(store, 'setReason')
      .mockReturnValueOnce(of(false))
      .mockReturnValueOnce(of(true));
    q('dm-reason-save')!.click();
    fixture.detectChanges();
    expect(save.mock.calls[0][1]).toBe('Test data');
    expect(q('dm-reason')).not.toBeNull();
    q('dm-reason-save')!.click();
    fixture.detectChanges();
    expect(q('dm-reason')).toBeNull();
    expect(document.activeElement).toBe(rows()[0]);
  });

  it('shows the reason with the evidence and opens it for a change', () => {
    store.overview = { ...store.overview!, features: ['reason'] };
    const c = { ...cols[2], source: 'admin' as const, reason: 'Test data' };
    store.columns.get('crm')![2] = c;
    store.version++;
    const cmp = fixture.componentInstance;
    cmp.setFilter('all');
    cmp.toggle(c);
    fixture.detectChanges();
    expect(
      el().querySelector('[data-testid="dm-ledger-reason"]')?.textContent
    ).toContain('Test data');
    expect(cmp.decidedTip(c)).toContain('. Test data');
    el().querySelector<HTMLElement>('[data-testid="dm-reason-edit"]')!.click();
    fixture.detectChanges();
    expect(cmp.reason).toBe('Test data');
    expect(document.activeElement).toBe(
      el().querySelector('[data-testid="dm-reason-input"]')
    );
  });

  it('rolls back and toasts when the decision fails', () => {
    const snack = TestBed.inject(DfSnackbarService) as unknown as {
      openError: jest.Mock;
    };
    api.decide.mockReturnValueOnce(
      throwError(() => ({ status: 500, message: 'boom', kind: 'server' }))
    );
    (
      el().querySelector('[data-testid="dm-keep"]') as HTMLButtonElement
    ).click();
    fixture.detectChanges();
    expect(store.counts.review).toBe(2);
    expect(snack.openError).toHaveBeenCalled();
  });
  it('counts every column in one filter, and marks what is only likely', () => {
    const cmp = fixture.componentInstance;
    cmp.setFilter('masked');
    fixture.detectChanges();
    expect(cmp.count('masked')).toBe(1);
    expect(rows()).toHaveLength(1);
    expect(rows()[0].textContent).toContain('ssn');
    cmp.setFilter('all');
    fixture.detectChanges();
    expect(
      rows().filter(r => r.querySelector('[data-testid="dm-likely"]'))
    ).toHaveLength(2);
    const parts = ['masked', 'review', 'later', 'none', 'clear'] as const;
    expect(parts.reduce((sum, f) => sum + cmp.count(f), 0)).toBe(
      cmp.count('all')
    );
    store.values = null; // a server that does not say who gets what
    store.version++;
    fixture.detectChanges();
    const chips = Array.from(el().querySelectorAll('.filter')).map(b =>
      b.textContent?.replace(/\s+/g, ' ').trim()
    );
    expect(chips).toEqual([
      'Personal or health 1',
      'To check 2',
      'Nothing found 1',
      'All 4',
    ]);
  });

  it('lists as many rows as "To check" says after a caller got other values', () => {
    const cmp = fixture.componentInstance;
    const waits = (...names: string[]) => {
      const waiting = names.map(column => ({
        service: 'crm',
        table: 'a',
        column,
      }));
      store.values = realValues([valuesCaller('key', 1, { waiting })]);
      fixture.detectChanges();
    };
    waits('dob');
    expect([cmp.filter, cmp.count('review'), rows().length]).toEqual([
      'review',
      1,
      1,
    ]);
    waits();
    expect([cmp.count('review'), rows().length]).toEqual([0, 0]);
    waits('dob');
    // Decided here: the row stays under the hand.
    cmp.decide(cmp.rows[0], 'date_of_birth');
    waits();
    expect(rows().length).toBe(1);
  });

  it('hides "To check" once nothing is left to review', () => {
    const cmp = fixture.componentInstance;
    store.columns.set(
      'crm',
      store.columns.get('crm')!.map(c => ({ ...c, verdict: 'masked' as const }))
    );
    cmp.setFilter('masked');
    fixture.detectChanges();
    expect(el().querySelector('[data-testid="dm-filter-review"]')).toBeNull();
  });

  it('keeps focus in the row after "Keep masked" or "Not personal"', () => {
    const keep = el().querySelector('[data-testid="dm-keep"]') as HTMLElement;
    keep.focus();
    keep.click();
    fixture.detectChanges();
    expect(document.activeElement).toBe(rows()[0]);
    // The row shortcuts keep working from there.
    rows()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'j' }));
    expect(document.activeElement).toBe(rows()[1]);
  });

  it('the grid is one tab stop: only the active row and its controls are tabbable', () => {
    const tabbable = (r: Element) =>
      Array.from(r.querySelectorAll('button, [tabindex]')).filter(
        e => (e as HTMLElement).tabIndex >= 0
      ).length;
    expect(rows().map(r => (r as HTMLElement).tabIndex)).toEqual([0, -1]);
    expect(tabbable(rows()[1])).toBe(0);
    expect(tabbable(rows()[0])).toBeGreaterThan(0);
    rows()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    fixture.detectChanges();
    expect(rows().map(r => (r as HTMLElement).tabIndex)).toEqual([-1, 0]);
  });

  it('says why a person has to decide, and that everybody gets it until then', () => {
    const open = (over: Partial<MaskedColumn>) =>
      column({
        verdict: 'clear',
        class: null,
        tier: null,
        source: 'detected',
        checked: false,
        uncheckedReason: 'key_column',
        ...over,
      });
    const alike = { class: 'special_category', with: ['crm.a.ssn'] };
    store.columns
      .get('crm')!
      .push(
        open({ id: 'crm.a.person_id', column: 'person_id', alike }),
        open({ id: 'crm.a.row_id', column: 'row_id' })
      );
    store.values = realValues();
    store.structure++;
    fixture.componentInstance.setFilter('later');
    fixture.detectChanges();
    const [person, row] = rows().slice(-2);
    expect(person.textContent).toContain('Same record as a.ssn');
    expect(row.textContent).toContain('Keys are not scanned');
    expect(row.textContent).toContain('As stored');
    // A key is hardly health data, so that is not what the button says.
    const decide = jest.spyOn(store, 'decide').mockImplementation();
    person.querySelector<HTMLElement>('[data-testid="dm-keep"]')!.click();
    expect(decide.mock.calls[0][1]).toBe('special_category');
  });

  it('says that new keys are left out only where they get it as stored', () => {
    const ssn = cols[1];
    const at = { service: 'crm', table: 'a', column: 'ssn' };
    const masked = {
      callers: [
        valuesCaller('key', 7, {
          reads: [reads('crm', 'a', { ssn: 'masked' })],
        }),
      ],
      byCaller: true,
      newKeys: 'real' as const,
    };
    const nowWith = (more: object) => {
      store.values = realValues(masked.callers, { ...masked, ...more });
      return fixture.componentInstance.nowOf(ssn)?.key;
    };
    expect(nowWith({})).toBe('maskedNow');
    expect(nowWith({ newKeysColumns: [{ ...at, values: 'masked' }] })).toBe(
      'masked'
    );
    expect(
      nowWith({
        newKeys: 'masked',
        newKeysColumns: [{ ...at, values: 'real' }],
      })
    ).toBe('maskedNow');
  });

  it('counts whoever gets an undecided column that is held for others', () => {
    const at = { service: 'crm', table: 'a', column: 'ssn' };
    store.values = realValues([
      valuesCaller('key', 7, {
        name: 'Kiosk',
        reads: [reads('crm', 'a', { ssn: 'held' as never })],
        waiting: [at],
      }),
      valuesCaller('key', 8, { name: 'Desk', reads: [], waiting: [at] }),
    ]);
    const ssn = store.columns.get('crm')!.find(c => c.column === 'ssn')!;
    expect(fixture.componentInstance.nowOf(ssn)).toMatchObject({
      key: 'real',
      names: 'Desk',
    });
  });

  it('names how many columns the file will have', () => {
    const says = () =>
      el().querySelector('[data-testid="dm-export"]')!.textContent!.trim();
    expect(says()).toBe('Export these 2');
    fixture.componentInstance.setFilter('all');
    fixture.detectChanges();
    expect(says()).toBe('Export all 4');
  });

  it('says beside a form that it was chosen for the column', () => {
    const list = store.columns.get('crm')!;
    list[0] = {
      ...list[0],
      formatFrom: 'column',
      formatBy: 'Ada',
      formatAt: '2026-12-27T10:00:00Z',
    };
    store.version++;
    fixture.detectChanges();
    expect(
      el().querySelector('[data-testid="dm-chosen"]')?.textContent
    ).toContain('Chosen for this column on Dec 27 by Ada');
  });

  it('asks for the kind of a review column without a class', () => {
    const list = store.columns.get('crm')!;
    list[0] = { ...list[0], class: null, tier: null };
    store.version++;
    fixture.detectChanges();
    rows()[0].querySelector<HTMLElement>('[data-testid="dm-keep"]')!.click();
    expect(api.decide).not.toHaveBeenCalled();
    // The m shortcut must not turn it into "not sensitive" either.
    const row = rows()[0] as HTMLElement;
    row.dispatchEvent(new KeyboardEvent('keydown', { key: 'm' }));
    expect(api.decide).not.toHaveBeenCalled();
  });

  it('a computed field stored with no class reads "Covered" under Masked as', () => {
    // What /column returns for a computed field whose expression can't be
    // checked: review, class null, so no format and no example.
    const list = store.columns.get('crm')!;
    list[0] = {
      ...list[0],
      column: 'contact_line',
      class: null,
      tier: null,
      format: null,
      example: null,
      evidence: {
        ...list[0].evidence,
        lines: [
          {
            points: 40,
            kind: 'context',
            text: 'Built from an expression that could not be checked',
          },
        ],
      },
    };
    store.version++;
    fixture.detectChanges();
    const row = rows()[0] as HTMLElement;
    const value = row.querySelector('.c-value')!;
    expect(value.textContent?.trim()).toBe('Covered');
    expect(value.querySelector('df-masked-value')).toBeNull();
    expect(row.textContent).not.toMatch(/\bnull\b/i);
    // The chip asks for a class instead of claiming "Not personal".
    expect(
      row.querySelector('[data-testid="dm-class-chip"]')!.textContent
    ).toContain('Choose a class');
    // A column with a class still draws its masked example.
    expect(
      (rows()[1] as HTMLElement).querySelector('.c-value df-masked-value')
    ).toBeTruthy();
  });
});

describe('DfDmColumnsComponent (wide tables)', () => {
  it('draws the first rows of a long list, the rest on request', fakeAsync(() => {
    TestBed.configureTestingModule({
      imports: [DfDmColumnsComponent, NoopAnimationsModule, dmTransloco()],
      providers: [
        provideRealValues(),
        provideRouter([]),
        DataMaskingStore,
        { provide: DfDataMaskingApiService, useValue: {} },
        {
          provide: DfSnackbarService,
          useValue: { openSnackBar: jest.fn(), openError: jest.fn() },
        },
        {
          provide: DfUndoToastService,
          useValue: { open: jest.fn(), close: jest.fn() },
        },
      ],
    });
    const store = TestBed.inject(DataMaskingStore);
    store.loading = false;
    const list = Array.from({ length: 300 }, (_, i) =>
      column({ id: `big.w.c${i}`, service: 'big', table: 'w', column: `c${i}` })
    );
    store.overview = {
      mode: 'preview',
      scan: {
        status: 'idle',
        columns: 300,
        finishedAt: '2026-10-28T00:00:00Z',
      },
      counts: { masked: 300, review: 0, clear: 0 },
      you: { canGrant: true, seesRealValues: false },
    };
    store.columns.set('big', list);
    store.services = [
      { service: 'big', label: 'Big', tables: [summarize('w', list)] },
    ];
    const fixture = TestBed.createComponent(DfDmColumnsComponent);
    fixture.detectChanges();
    const count = () =>
      (fixture.nativeElement as HTMLElement).querySelectorAll(
        '[data-testid="dm-row"]'
      ).length;
    expect(count()).toBe(PAGE_ROWS);
    const more = () => {
      (
        (fixture.nativeElement as HTMLElement).querySelector(
          '[data-testid="dm-more"]'
        ) as HTMLElement
      ).click();
      fixture.detectChanges();
    };
    more();
    expect(count()).toBe(2 * PAGE_ROWS);
    more();
    expect(count()).toBe(300);
    // Class menus are built when opened, not once per row.
    expect(document.querySelectorAll('.dm-class-menu').length).toBe(0);
    expect(
      (fixture.nativeElement as HTMLElement).querySelectorAll('[mat-menu-item]')
        .length
    ).toBe(0);
    flush();
  }));
});
