import { Type, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { DfMayOpenService } from '../shared/shell/may-open.service';
import { DfRealValuesService } from '../shared/access/df-real-values.service';
import { DfWhoReadsService } from '../shared/access/who-reads.service';
import { CallerColumnsService } from '../shared/rules/caller-columns.service';
import { DfRulesService } from '../shared/rules/df-rules.service';
import { RULE_FIXTURES, bookOf } from '../shared/rules/rules.fixture';
import { DfSnackbarService } from '../shared/services/df-snackbar.service';
import { DfReasonPageComponent } from './df-reason-page.component';
import { DfQuestionsService } from './questions.service';
import { DfTablePageComponent } from './df-table-page.component';

/* eslint-disable @typescript-eslint/no-var-requires */
const EN = require('../../assets/i18n/en.json');
const RULES = require('../../assets/i18n/rules/en.json');
/* eslint-enable @typescript-eslint/no-var-requires */

const book = bookOf(RULE_FIXTURES.small);
const whoReads = jest.fn();
beforeEach(() => whoReads.mockReset().mockReturnValue(of(null)));
const decisions = (
  deciders: Array<{ contactId: number; name: string }>,
  mail = 'ready'
) => ({
  deciders: [{ service: 'orders', deciders }],
  questions: [],
  yes: [],
  meta: { mail },
});

/** Whether one caller can get another answer than the others. */
let decides = false;

function open<T>(
  page: Type<T>,
  query: Record<string, string>,
  questions: object
): ComponentFixture<T> {
  TestBed.configureTestingModule({
    imports: [
      page,
      RouterTestingModule,
      TranslocoTestingModule.forRoot({
        langs: { en: { ...EN, rules: RULES } },
        translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
        preloadLangs: true,
      }),
    ],
    providers: [
      {
        provide: ActivatedRoute,
        useValue: { queryParamMap: of(convertToParamMap(query)) },
      },
      {
        provide: DfRulesService,
        useValue: {
          book: signal(book),
          state: signal('ready'),
          reading: signal(false),
          tables: (api: never) => book.tables(api),
          readTables: jest.fn(),
          readAgain: jest.fn(),
          countAgain: jest.fn(),
        },
      },
      { provide: CallerColumnsService, useValue: { there: () => decides } },
      { provide: DfQuestionsService, useValue: questions },
      {
        provide: DfMayOpenService,
        useValue: { who: signal('admin'), mayOpen: () => true },
      },
      { provide: DfRealValuesService, useValue: { live$: of(null) } },
      { provide: DfWhoReadsService, useValue: { live: whoReads } },
      { provide: DfSnackbarService, useValue: { openSnackBar: jest.fn() } },
    ],
  });
  const fixture = TestBed.createComponent(page);
  fixture.detectChanges();
  expect(TestBed.inject(DfRulesService).countAgain).toHaveBeenCalledTimes(1);
  return fixture;
}
const at = (fixture: ComponentFixture<unknown>, id: string) =>
  fixture.nativeElement.querySelector(`[data-testid="${id}"]`);
const caller = { caller: 'role:4', api: 'orders' };

describe('why somebody gets real values', () => {
  it('fills in nothing, and takes no yes without a reason', () => {
    const yes = jest.fn(() => of({}));
    const fixture = open(DfReasonPageComponent, caller, {
      live$: of(decisions([])),
      yes,
    });
    const field = at(fixture, 'reason-text') as HTMLInputElement;
    expect(field.value).toBe('');
    document.body.append(fixture.nativeElement);
    at(fixture, 'reason-yes').click();
    fixture.detectChanges();
    expect(yes).not.toHaveBeenCalled();
    // It says what is missing, and leads there.
    expect(at(fixture, 'reason-text').getAttribute('aria-invalid')).toBe(
      'true'
    );
    expect(fixture.nativeElement.textContent).toContain(
      'Write down why first.'
    );
    expect(document.activeElement).toBe(field);
    field.value = ' Letters to customers ';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    at(fixture, 'reason-yes').click();
    expect(yes).toHaveBeenCalledWith(
      expect.objectContaining({
        who: 'role:4',
        service: 'orders',
        why: 'Letters to customers',
      })
    );
  });

  it('asks the person who decides, about each kind and its columns', () => {
    const ask = jest.fn(() =>
      of({ id: 1, mailed: false, link: { token: 'once', expiresAt: '' } })
    );
    const fixture = open(DfReasonPageComponent, caller, {
      live$: of(decisions([{ contactId: 3, name: 'Data office' }], 'no')),
      ask,
    });
    at(fixture, 'reason-ask').click();
    fixture.detectChanges();
    at(fixture, 'reason-send').click();
    fixture.detectChanges();
    expect(ask).toHaveBeenCalledWith(
      expect.objectContaining({
        contactId: 3,
        send: false,
        items: expect.arrayContaining([
          {
            who: 'role:4',
            kind: 'person_name',
            columns: ['customer.full_name'],
            ask: 'real',
          },
        ]),
      })
    );
    // Without a mail the link is there to pass on.
    expect(fixture.nativeElement.textContent).toContain('#/ask/once');
  });

  it('says so where the server keeps no reasons', () => {
    const fixture = open(DfReasonPageComponent, caller, { live$: of(null) });
    expect(at(fixture, 'reason-yes')).toBeNull();
    expect(at(fixture, 'reason-headline').textContent).toContain(
      'This server keeps no reasons'
    );
  });

  it('asks about columns that nobody has decided about', () => {
    const fixture = open(
      DfReasonPageComponent,
      { api: 'orders' },
      { live$: of(decisions([])) }
    );
    expect(fixture.nativeElement.textContent).toContain(
      'customer_archive.note'
    );
  });
});

describe('a table of its own', () => {
  it('says for each column how it arrives', () => {
    const fixture = open(
      DfTablePageComponent,
      {},
      { live$: of(decisions([])) }
    );
    fixture.componentRef.setInput('api', 'orders');
    fixture.componentRef.setInput('table', 'customer');
    fixture.detectChanges();
    const rows = Array.from<HTMLElement>(
      fixture.nativeElement.querySelectorAll('tbody tr')
    ).map(row => row.textContent?.replace(/\s+/g, ' ') ?? '');
    expect(rows.find(row => row.includes('full_name'))).toMatch(
      /as stored, not shown here.*no reason yet/
    );
    expect(rows.find(row => row.includes('mail '))).toMatch(/covered/);
  });

  const table = (name: string) => {
    const fixture = open(
      DfTablePageComponent,
      {},
      { live$: of(decisions([])) }
    );
    fixture.componentRef.setInput('api', 'orders');
    fixture.componentRef.setInput('table', name);
    fixture.detectChanges();
    return (fixture.nativeElement.textContent as string).replace(/\s+/g, ' ');
  };

  it('names an agent that comes in with a key, and the administrators', () => {
    whoReads.mockReturnValue(
      of({
        agents: [
          {
            name: 'Helper',
            ways: [
              { by: 'key', name: 'Order dashboard', sight: 'partly' },
              { by: 'admin', name: '', sight: 'clear' },
            ],
          },
          { name: 'Alone', ways: [{ by: 'admin', name: '', sight: 'clear' }] },
        ],
      })
    );
    const text = table('customer');
    expect(whoReads).toHaveBeenLastCalledWith('orders', 'customer');
    expect(text).toContain(
      'Helper reads it too, with the key Order dashboard, with some real values.'
    );
    expect(text).not.toContain('Alone reads');
    expect(text).toContain(
      'First administrator and Second administrator read all of it'
    );
  });

  it.each([
    ['item', '186 calls to this table in 7 days'],
    ['customer', 'no calls to this table in 7 days'],
  ])('counts the calls of %s, not all that the key does', (name, said) => {
    expect(table(name)).toContain(said);
  });

  it('leads to the columns of one caller while some wait for a decision', () => {
    decides = true;
    expect(table('customer_archive')).toContain('Decide for Order dashboard');
    TestBed.resetTestingModule();
    decides = false;
    expect(table('customer_archive')).not.toContain('Decide for');
  });
});
