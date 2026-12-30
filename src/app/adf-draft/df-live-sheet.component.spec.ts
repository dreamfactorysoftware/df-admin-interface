import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { DfSystemConfigDataService } from '../shared/services/df-system-config-data.service';
import { DfLiveSheetComponent } from './df-live-sheet.component';
import { LiveSheet, LiveSheetsService } from './live-sheets.service';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const DRAFT = require('../../assets/i18n/draft/en.json');

const ANSWER = {
  changeId: 'c1',
  name: 'Prepared by Claude: Partner',
  at: '2026-12-29T22:45:39Z',
  by: 'Dana',
  notes: [
    { about: 'stays', text: 'Scores.' },
    { about: 'leaves', text: 'Orders.' },
    { about: 'not_enforced', text: 'What Partner does with it.' },
    { about: null, text: 'Ask before Friday.' },
    { about: 'another', text: 'Of a later version.' },
  ],
  madeBy: { name: 'Sam', client: 'Claude', ai: true },
  undone: null,
};

describe('the page of what was decided', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<DfLiveSheetComponent>;
  const open = (change: string, keeps = true, held?: LiveSheet) => {
    TestBed.configureTestingModule({
      imports: [
        DfLiveSheetComponent,
        HttpClientTestingModule,
        RouterTestingModule,
        TranslocoTestingModule.forRoot({
          langs: { en: { draft: DRAFT } },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: { paramMap: of(convertToParamMap({ change })) },
        },
        {
          provide: DfSystemConfigDataService,
          useValue: {
            environment: { platform: { rules: { draftNotes: keeps } } },
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    if (held) TestBed.inject(LiveSheetsService).hold(held);
    fixture = TestBed.createComponent(DfLiveSheetComponent);
    fixture.detectChanges();
  };
  const asked = () =>
    http.expectOne(({ url }) => url.endsWith('/system/rule_draft/live'));
  const text = () => {
    fixture.detectChanges();
    return (fixture.nativeElement as HTMLElement).textContent ?? '';
  };
  const q = (id: string) =>
    fixture.nativeElement.querySelector(`[data-testid=${id}]`);
  afterEach(() => http.verify());

  it('has what the server kept, in one order, with who and when', () => {
    open('c1');
    const request = asked();
    expect(request.request.params.get('change_id')).toBe('c1');
    request.flush({ resource: [ANSWER] });
    expect(text()).toContain('What Partner gets');
    expect(text()).toMatch(/Made live by Dana on Dec \d+, 2026/);
    expect(text()).toContain('Prepared by Claude.');
    const page: HTMLElement = fixture.nativeElement;
    const parts = Array.from(page.querySelectorAll('section')).map(one =>
      Array.from(one.querySelectorAll('h2, li')).map(line =>
        line.textContent?.trim()
      )
    );
    expect(parts).toEqual([
      ['What leaves this server', 'Orders.'],
      ['What does not', 'Scores.'],
      ['What no rule checks', 'What Partner does with it.'],
      [
        'Notes of whoever prepared it',
        'Ask before Friday.',
        'Of a later version.',
      ],
    ]);
    expect(q('sheet-undone')).toBeNull();
    expect(q('sheet-not-kept')).toBeNull();
  });

  it('says that it was taken back', () => {
    open('c1');
    const undone = { at: '2026-12-30T08:00:00Z', actor: 'Dana' };
    asked().flush({ resource: [{ ...ANSWER, undone }] });
    text();
    expect(q('sheet-undone').textContent).toContain('taken back on Dec');
  });

  it('says that nothing was written down, or that it could not be read', () => {
    open('c1');
    asked().flush({ resource: [] });
    expect(text()).toContain('Nothing was written down for this change');
    TestBed.resetTestingModule();
    open('c1');
    asked().flush({}, { status: 500, statusText: 'x' });
    expect(text()).toContain('This page could not be read');
  });

  it('has what this window knows on a server that keeps nothing', () => {
    open('now', false, {
      change: null,
      name: 'Partner',
      at: new Date(),
      by: '',
      notes: [{ about: 'leaves', text: 'Orders.' }],
      prepared: null,
      undone: null,
      kept: false,
    });
    expect(text()).toContain('Orders.');
    expect(q('sheet-not-kept').textContent).toContain('print it');
  });

  it('prints the paper alone', () => {
    open('c1');
    asked().flush({ resource: [ANSWER] });
    text();
    window.dispatchEvent(new Event('beforeprint'));
    const copy = document.querySelector('.df-paper-copy');
    expect(copy?.textContent).toContain('Orders.');
    expect(copy?.querySelector('button')).toBeNull();
    window.dispatchEvent(new Event('afterprint'));
    expect(document.querySelector('.df-paper-copy')).toBeNull();
  });
});
