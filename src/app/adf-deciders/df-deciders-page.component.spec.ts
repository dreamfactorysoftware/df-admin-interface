import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Translation, TranslocoTestingModule } from '@ngneat/transloco';
import { BehaviorSubject, Subject, of } from 'rxjs';
import { DfQuestionsService } from '../adf-rules/questions.service';
import { DfRulesService } from '../shared/rules/df-rules.service';
import { Contact, DfPeopleService } from '../shared/rules/people.service';
import { RULE_FIXTURES, bookOf } from '../shared/rules/rules.fixture';
import { DfPaywallService } from '../shared/services/df-paywall.service';
import { DfDecidersPageComponent } from './df-deciders-page.component';

/* eslint-disable @typescript-eslint/no-var-requires */
const EN: Translation = require('../../assets/i18n/en.json');
const RULES: Translation = require('../../assets/i18n/rules/en.json');
const OWN: Translation = require('../../assets/i18n/deciders/en.json');
/* eslint-enable @typescript-eslint/no-var-requires */

const yes = (id: number, answer: string, kind: string) => ({
  id,
  who: 'role:7',
  service: 'lending',
  kind,
  answer,
  by: 'Ada',
  saidOn: '2026-12-12',
  until: null,
  due: false,
  stillSo: true,
});
const DECISIONS = {
  deciders: [
    {
      service: 'lending',
      deciders: [{ contactId: 3, name: 'Ada', deputy: null }],
    },
  ],
  questions: [
    {
      id: 17,
      service: 'lending',
      contact: { contactId: 3, name: 'Ada', deputy: null },
      state: 'open',
      whatFor: null,
      askedBy: 'Dana',
      askedAt: '2026-12-28T01:00:00Z',
      answerBy: '2027-01-04',
      remindedAt: null,
      openedAt: null,
      answeredBy: null,
      waitsFor: null,
      items: [
        {
          item: 1,
          who: 'role:7',
          role: 'Lending',
          kind: 'email',
          columns: [{ table: 'borrower', column: 'mail' }],
          ask: 'real',
          answer: null,
          why: null,
        },
      ],
    },
  ],
  yes: [yes(1, 'real', 'tax_id'), yes(2, 'covered', 'email')],
  meta: { mail: 'not_set_up' },
};

describe('DfDecidersPageComponent', () => {
  let fixture: ComponentFixture<DfDecidersPageComponent>;
  const setup = (decisions: unknown, missing = false) => {
    const book = bookOf(RULE_FIXTURES.small);
    TestBed.configureTestingModule({
      imports: [
        DfDecidersPageComponent,
        HttpClientTestingModule,
        MatDialogModule,
        MatSnackBarModule,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({
          langs: { en: { ...EN, rules: RULES, deciders: OWN } },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        provideRouter([]),
        {
          provide: DfQuestionsService,
          useValue: { live$: new BehaviorSubject(decisions) },
        },
        {
          provide: DfPeopleService,
          useValue: { live$: of([]), available: () => true },
        },
        {
          provide: DfRulesService,
          useValue: { book: () => book, apis: () => book.apis },
        },
        {
          provide: DfPaywallService,
          useValue: { activatePaywall: () => of(missing) },
        },
      ],
    });
    fixture = TestBed.createComponent(DfDecidersPageComponent);
    fixture.detectChanges();
  };
  const find = (id: string): HTMLElement | null =>
    fixture.nativeElement.querySelector(`[data-testid="${id}"]`);
  /** One of the two that stand in the menu of a question. */
  const fromMenu = (id: string) => {
    find('deciders-more-17')?.click();
    fixture.detectChanges();
    document.querySelector<HTMLElement>(`[data-testid="${id}"]`)?.click();
    fixture.detectChanges();
  };

  it('says who decides, and lists as reasons only what gives real values', () => {
    setup(DECISIONS);
    expect(find('deciders-title')?.textContent).toContain('Ada decides about');
    expect(find('deciders-end-1')).not.toBeNull();
    expect(find('deciders-end-2')).toBeNull();
    // No mail goes out: nothing that would send one.
    expect(find('deciders-remind-17')).toBeNull();
    expect(find('deciders-link-17')).not.toBeNull();
  });

  it('calls a format by what is left to read', () => {
    setup(DECISIONS);
    const page = fixture.componentInstance;
    expect(page.answerText('format:year_month')).toBe('only the month');
    expect(page.answerText('format:redact')).toBe('covered');
  });

  it('takes a question back', () => {
    setup(DECISIONS);
    fromMenu('deciders-withdraw-17');
    const { request } = TestBed.inject(HttpTestingController).expectOne(one =>
      one.url.endsWith('/data_decision/question/17')
    );
    expect(request.method).toBe('DELETE');
  });

  it('says what an answer lacks, and keeps none before it is there', () => {
    setup(DECISIONS);
    const http = TestBed.inject(HttpTestingController);
    const save = () => {
      find('deciders-save')?.click();
      fixture.detectChanges();
      return fixture.nativeElement.querySelector('.wrong')?.textContent.trim();
    };
    fromMenu('deciders-record-17');
    expect(save()).toBe('Choose an answer first.');
    fixture.componentInstance.say(1, 'real');
    expect(save()).toBe('Write down why real values are needed.');
    const why = find('deciders-record-why') as HTMLInputElement;
    expect(why.getAttribute('aria-invalid')).toBe('true');
    http.expectNone(one => one.url.endsWith('/record'));
    why.value = 'Letters to customers';
    save();
    http.expectOne(one => one.url.endsWith('/record'));
  });

  it('removes a person only after a yes', () => {
    setup(DECISIONS);
    const remove = jest.fn(() => of(null));
    Object.assign(TestBed.inject(DfPeopleService), { remove });
    const page = fixture.componentInstance;
    const answered = new Subject<boolean | undefined>();
    const open = jest
      .spyOn(TestBed.inject(MatDialog), 'open')
      .mockReturnValue({ afterClosed: () => answered } as never);
    const ada = { id: 3, name: 'Ada' } as Contact;
    page.removePerson(ada);
    expect(open).toHaveBeenCalled();
    answered.next(undefined);
    expect(remove).not.toHaveBeenCalled();
    answered.next(true);
    expect(remove).toHaveBeenCalledWith(3);
  });

  it('is a plain sentence on a server that keeps no such people', () => {
    setup(null);
    expect(find('deciders-title')?.textContent).toContain('administrator');
    expect(find('deciders-apis')).toBeNull();
  });
});
