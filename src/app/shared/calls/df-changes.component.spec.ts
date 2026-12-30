import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of, throwError } from 'rxjs';
import { DfCallersService } from '../access/df-callers.service';
import { provideRealValues } from '../access/real-values.fixture';
import { DfRealValuesService } from '../access/df-real-values.service';
import { DfApiLookupService } from '../components/df-scope-map/api-lookup.service';
import { DfNewsService } from '../news/df-news.service';
import { DfUserDataService } from '../services/df-user-data.service';
import type { CanUndo, LoggedChange, Press } from './calls.types';
import { DfCallsService } from './df-calls.service';
import { DfChangesComponent } from './df-changes.component';

const change = (id: number, undo?: CanUndo) =>
  ({
    id,
    at: new Date(),
    type: 'role',
    action: 'changed',
    recordId: 4,
    name: 'Web',
    actor: 'Dora',
    changes: [{ field: 'is_active', old: true, new: false }],
    undo,
  }) as unknown as LoggedChange;
const press = (id: number, undo?: CanUndo, more: Partial<Press> = {}) =>
  ({ ...change(id, undo), entries: [change(id)], ...more }) as Press;

describe('DfChangesComponent', () => {
  function create(undone = of<unknown>({})) {
    const calls = {
      presses: jest.fn(() =>
        of({
          rows: [
            press(3, { possible: true }),
            press(2, { possible: false }),
            press(1),
          ],
          nextBefore: null,
        })
      ),
      collect: (read: (paging: object) => unknown) => read({}),
      undo: jest.fn(() => undone),
    };
    TestBed.configureTestingModule({
      imports: [
        DfChangesComponent,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        provideRouter([]),
        provideRealValues(),
        { provide: DfCallsService, useValue: calls },
        { provide: DfCallersService, useValue: { all: () => of([]) } },
        {
          provide: DfApiLookupService,
          useValue: {
            apis: () =>
              of([
                { name: 'lending', label: 'Commercial lending', type: 'mysql' },
              ]),
          },
        },
        {
          provide: DfNewsService,
          useValue: {
            apiLinks: () => of((name: string) => `/data/${name}`),
          },
        },
        {
          provide: DfUserDataService,
          useValue: { userData: { id: 1 }, userData$: of({ id: 1 }) },
        },
      ],
    });
    const fixture = TestBed.createComponent(DfChangesComponent);
    fixture.componentRef.setInput('filter', {});
    fixture.detectChanges();
    const undo = (): HTMLElement[] =>
      Array.from(
        fixture.nativeElement.querySelectorAll('[data-testid="change-undo"]')
      );
    /** Asks, then does it. */
    const twice = () => {
      undo()[0].click();
      fixture.detectChanges();
      undo()[0].click();
    };
    return { fixture, calls, undo, twice };
  }

  it('takes a change back where the server can, and reads again', () => {
    const { calls, undo, twice } = create();
    expect(undo()).toHaveLength(1);
    const before = calls.presses.mock.calls.length;
    twice();
    expect(calls.undo).toHaveBeenCalledWith(
      expect.objectContaining({ id: 3 }),
      ''
    );
    expect(calls.presses.mock.calls.length).toBeGreaterThan(before);
  });

  it('has the decisions follow a change of masking', () => {
    const { fixture, calls, twice } = create();
    const service = TestBed.inject(DfRealValuesService);
    const follow = jest.spyOn(service, 'undoLogged');
    twice();
    expect(follow).not.toHaveBeenCalled();
    calls.presses.mockReturnValue(
      of({
        rows: [
          press(
            5,
            { possible: true },
            { entries: [{ ...change(5), type: 'masking' }] }
          ),
        ],
        nextBefore: null,
      })
    );
    fixture.componentRef.setInput('version', 2);
    fixture.detectChanges();
    twice();
    expect(follow).toHaveBeenCalled();
  });

  it('shows what the server covered by itself, with its Undo', () => {
    const { fixture, calls, undo } = create();
    const column = { caller: 'Dashboard', column: 'claims.members.phone' };
    const covered = {
      ...change(6, { possible: true }),
      type: 'masking',
      actor: null,
      via: null,
      origin: 'others_covered' as const,
      name: column.column,
      changes: [
        {
          field: 'caller_column',
          old: { ...column, values: 'real' },
          new: { ...column, values: 'masked' },
        },
      ],
    };
    calls.presses.mockReturnValue(
      of({ rows: [{ ...covered, entries: [covered] }], nextBefore: null })
    );
    fixture.componentRef.setInput('version', 2);
    fixture.detectChanges();
    const { textContent } = fixture.nativeElement as HTMLElement;
    expect(textContent).toContain('The server');
    expect(textContent).toContain(
      'claims.members.phone is covered for Dashboard, because all other personal columns are'
    );
    expect(undo()).toHaveLength(1);
  });

  it('says why when something newer touched it', () => {
    const { fixture, twice } = create(
      throwError(() => new HttpErrorResponse({ status: 409 }))
    );
    twice();
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('[role="alert"]').textContent
    ).toContain('changed again since');
  });

  it('opens a change with before, after and the keys it concerns', () => {
    const { fixture } = create();
    const find = (id: string): HTMLElement[] =>
      Array.from(
        fixture.nativeElement.querySelectorAll(`[data-testid="${id}"]`)
      );
    find('change-toggle')[0].click();
    fixture.detectChanges();
    expect(find('change-open')).toHaveLength(1);
    expect(find('change-concerns')[0].textContent).toContain(
      'No key has this role now'
    );
    find('change-toggle')[0].click();
    fixture.detectChanges();
    expect(find('change-open')).toHaveLength(0);
  });

  it('ends with what other records tell of the time before', () => {
    const { fixture, calls } = create();
    calls.presses.mockReturnValue(
      of({
        rows: [press(1)],
        beforeSince: ['created'],
        before: null,
        since: new Date(),
        older: {
          more: false,
          rows: [
            {
              ...press(-1),
              actor: null,
              actorId: null,
              source: 'record',
              entries: [{ ...change(-1), action: 'created', changes: [] }],
            },
          ],
        },
      }) as never
    );
    const counted = jest.spyOn(fixture.componentInstance.counted, 'emit');
    fixture.componentRef.setInput('version', 1);
    fixture.detectChanges();
    const lines: HTMLElement[] = Array.from(
      fixture.nativeElement.querySelectorAll('[data-testid="change"]')
    );
    expect(lines).toHaveLength(2);
    // The headline counts what the list shows.
    expect(counted).toHaveBeenLastCalledWith({ n: 2, more: false });
    expect(lines[0].textContent).not.toContain('from other records');
    expect(lines[1].textContent).toContain('from other records');
    // Once is enough.
    const all = fixture.nativeElement.textContent;
    expect(all.match(/Only what was created is known/g)).toHaveLength(1);
    expect(lines[1].textContent).toContain('Person not recorded');
  });

  it('has room to say why, and keeps it when that did not work', () => {
    const { fixture, calls, undo } = create(
      throwError(() => new HttpErrorResponse({ status: 500 }))
    );
    undo()[0].click();
    fixture.detectChanges();
    const why = (): HTMLInputElement =>
      fixture.nativeElement.querySelector('[data-testid="change-undo-why"]');
    why().value = ' only a try ';
    why().dispatchEvent(new Event('input'));
    undo()[0].click();
    fixture.detectChanges();
    expect(calls.undo).toHaveBeenCalledWith(
      expect.objectContaining({ id: 3 }),
      'only a try'
    );
    expect(why().value).toBe(' only a try ');
  });

  it('says what an undo deletes before it does it', () => {
    const { fixture, calls, undo } = create();
    calls.presses.mockReturnValue(
      of({
        rows: [
          press(7, {
            possible: true,
            removes: [
              { type: 'key', recordId: 1, name: 'Partner' },
              { type: 'role', recordId: 2, name: 'Partner, read-only' },
            ],
          }),
        ],
        nextBefore: null,
      })
    );
    fixture.componentRef.setInput('version', 1);
    fixture.detectChanges();
    undo()[0].click();
    fixture.detectChanges();
    expect(calls.undo).not.toHaveBeenCalled();
    expect(
      fixture.nativeElement.querySelector('[data-testid="change-undo-asks"]')
        .textContent
    ).toContain('the key Partner and the role Partner, read-only');
    undo()[0].click();
    expect(calls.undo).toHaveBeenCalledTimes(1);
  });

  it('names everything an undo takes back once it is opened or pressed', () => {
    const { fixture, calls, undo } = create();
    calls.presses.mockReturnValue(
      of({
        rows: [
          press(
            7,
            { possible: true },
            {
              entries: ['A', 'B', 'C', 'D'].map((name, i) => ({
                ...change(10 - i),
                recordId: i,
                type: 'key',
                name,
              })) as never,
            }
          ),
        ],
        nextBefore: null,
      })
    );
    fixture.componentRef.setInput('version', 1);
    fixture.detectChanges();
    const at = (id: string): HTMLElement =>
      fixture.nativeElement.querySelector(`[data-testid="${id}"]`);
    expect(at('change-if-undone').textContent).toContain('2 more');
    at('change-toggle').click();
    fixture.detectChanges();
    expect(at('change-if-undone').textContent).toContain('D works again');
    // Each record is in the opened line.
    expect(at('change-open').querySelectorAll('table')).toHaveLength(4);
    at('change-toggle').click();
    undo()[0].click();
    fixture.detectChanges();
    expect(at('change-undo-asks').textContent).toContain('D works again');
  });

  it('offers nothing in the place of an Undo that was pressed', () => {
    const { fixture, calls, undo } = create();
    const by = { id: 9, at: new Date(), actorId: 1, actor: 'Dora' };
    calls.presses.mockReturnValue(
      of({
        rows: [
          press(9, { possible: true }, { undoes: 8 }),
          press(8, { possible: false, reason: 'taken_back' }, { undone: by }),
          press(6, { possible: true }, { undoes: 5 }),
        ],
        nextBefore: null,
      })
    );
    fixture.componentRef.setInput('version', 1);
    fixture.detectChanges();
    const lines: HTMLElement[] = Array.from(
      fixture.nativeElement.querySelectorAll('[data-testid="change"]')
    );
    expect(lines).toHaveLength(2);
    expect(lines[0].textContent).toMatch(/Undone today .* by you/);
    expect(undo()).toHaveLength(0);
  });

  it('leads to where a change is taken back that has no Undo', () => {
    const { fixture, calls } = create();
    const undo: CanUndo = { possible: false, reason: 'not_kept' };
    const made = (id: number, more: object) => ({
      ...press(id, undo),
      entries: [{ ...change(id), changes: [], action: 'created', ...more }],
    });
    calls.presses.mockReturnValue(
      of({
        rows: [
          made(7, { type: 'cors', recordId: 12, name: 'https://a.example' }),
          made(6, { type: 'api', recordId: 13, name: 'lending' }),
        ],
        nextBefore: null,
      }) as never
    );
    fixture.componentRef.setInput('version', 1);
    fixture.detectChanges();
    const all = (id: string): HTMLElement[] =>
      Array.from(
        fixture.nativeElement.querySelectorAll(`[data-testid="${id}"]`)
      );
    expect(
      all('change-at-page').map(link => link.getAttribute('href'))
    ).toEqual(['/system-settings/config/cors/12', '/data/lending']);
    expect(fixture.nativeElement.textContent).not.toContain('Not from here');
    // An API by what people call it, with its name in addresses beside.
    const text = all('change')[1].textContent?.replace(/\s+/g, ' ');
    expect(text).toContain('New API Commercial lending (lending)');
  });
});
