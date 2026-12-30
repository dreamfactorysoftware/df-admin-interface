import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { Translation, TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { DfAskPageComponent } from './df-ask-page.component';

/* eslint-disable @typescript-eslint/no-var-requires */
const EN: Translation = require('../../assets/i18n/en.json');
const RULES: Translation = require('../../assets/i18n/rules/en.json');
const OWN: Translation = require('../../assets/i18n/deciders/en.json');
/* eslint-enable @typescript-eslint/no-var-requires */

const QUESTION = {
  for: 'Ada',
  asked_by: 'Dana',
  server: null,
  api: 'Shop',
  what_for: 'Letters',
  asked_at: '2026-12-28T01:00:00Z',
  answer_by: '2027-01-04',
  items: [
    {
      item: 1,
      caller: 'Mailer',
      callers: ['Mailer'],
      kind: 'person_name',
      columns: [{ table: 'people', column: 'name' }],
      today: 'covered',
      ask: 'real',
      answers: [
        { answer: 'real', example: 'Jane Doe' },
        { answer: 'covered', example: '••••' },
      ],
      calls_7_days: 1,
    },
  ],
  asked_again: '2027-12-28',
};

describe('DfAskPageComponent', () => {
  const before = window.fetch;
  const ask = jest.fn();
  let fixture: ComponentFixture<DfAskPageComponent>;
  const answers = (status: number, body: unknown) =>
    ask.mockResolvedValueOnce({
      ok: status === 200,
      status,
      headers: { get: () => null },
      json: () => Promise.resolve(body),
    });
  const find = (id: string): HTMLElement | null =>
    fixture.nativeElement.querySelector(`[data-testid="${id}"]`);
  const press = async (id: string) => {
    find(id)?.click();
    for (let i = 0; i < 5; i++) await Promise.resolve();
    fixture.detectChanges();
  };

  beforeEach(() => {
    ask.mockReset();
    window.fetch = ask;
    TestBed.configureTestingModule({
      imports: [
        DfAskPageComponent,
        TranslocoTestingModule.forRoot({
          langs: { en: { ...EN, rules: RULES, deciders: OWN } },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: { paramMap: of(convertToParamMap({ token: 'T0ken' })) },
        },
      ],
    });
    fixture = TestBed.createComponent(DfAskPageComponent);
    fixture.detectChanges();
  });
  afterEach(() => (window.fetch = before));

  it('asks the server nothing before a press', async () => {
    expect(ask).not.toHaveBeenCalled();
    answers(200, QUESTION);
    await press('ask-open');
    expect(find('ask-title')?.textContent?.trim()).toBe(
      'May Mailer see real names of Shop?'
    );
    expect(find('ask-who')?.textContent).toContain('is a no');
  });

  it('sends real values only with a reason', async () => {
    answers(200, QUESTION);
    await press('ask-open');
    await press('ask-1-real');
    await press('ask-send');
    expect(ask).toHaveBeenCalledTimes(1);
    const why = find('ask-why-1') as HTMLInputElement;
    why.value = 'Letters have a name';
    why.dispatchEvent(new Event('input'));
    answers(200, {
      applied: false,
      waits_for: 'administrator',
      items: [{ item: 1, from: 'covered', to: 'real', applied: false }],
    });
    await press('ask-send');
    expect(JSON.parse(ask.mock.calls[1][1].body)).toEqual({
      token: 'T0ken',
      answers: [
        {
          item: 1,
          answer: 'real',
          why: 'Letters have a name',
          until: '2027-12-28',
        },
      ],
    });
    expect(find('ask-title')?.textContent).toContain('administrator');
    expect(find('ask-done')).not.toBeNull();
  });

  it('leads to the first question when nothing is chosen', async () => {
    document.body.append(fixture.nativeElement);
    answers(200, QUESTION);
    await press('ask-open');
    await press('ask-send');
    expect(ask).toHaveBeenCalledTimes(1);
    expect(find('ask-item-1')?.textContent).toContain('Choose an answer.');
    expect(find('ask-item-1')?.contains(document.activeElement)).toBe(true);
  });

  it('asks for at least one answer about columns nobody has decided', async () => {
    answers(200, {
      ...QUESTION,
      items: [{ ...QUESTION.items[0], caller: null, callers: [], kind: null }],
    });
    await press('ask-open');
    await press('ask-send');
    expect(ask).toHaveBeenCalledTimes(1);
    expect(find('ask-nothing')?.textContent?.trim()).toBe(
      'Choose at least one answer first.'
    );
  });

  it('says that a question is out of date, without another try', async () => {
    answers(200, QUESTION);
    await press('ask-open');
    await press('ask-1-covered');
    answers(409, { error: { context: { code: 'changed' } } });
    await press('ask-send');
    expect(find('ask-title')?.textContent).toContain('out of date');
    expect(find('ask-wrong')?.textContent).toContain('Dana');
    expect(find('ask-open')).toBeNull();
  });
});
