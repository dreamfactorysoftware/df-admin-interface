import { CUSTOM_ELEMENTS_SCHEMA, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoPipe, TranslocoTestingModule } from '@ngneat/transloco';
import { NgFor, NgIf } from '@angular/common';
import { Observable, of } from 'rxjs';
import { DfCallsService } from '../shared/calls/df-calls.service';
import { DfRulesService } from '../shared/rules/df-rules.service';
import { SaveDraftService } from './save-draft';
import { DfLivePageComponent } from './df-live-page.component';
import { LiveNotes } from './live-notes';
import { LiveSheet, LiveSheetsService } from './live-sheets.service';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const DRAFT = require('../../assets/i18n/draft/en.json');

const NOTES = {
  saved: { made: [], failed: [], notMade: [], servers: {}, question: null },
  keys: [7],
  asked: '',
  receiver: { name: '', email: '' },
};

describe('the page of what was made live', () => {
  let held: LiveSheet | null = null;
  const ifAny = jest.fn((_: object): Observable<LiveSheet | null> => of(null));
  beforeEach(() => {
    held = null;
    ifAny.mockClear();
    ifAny.mockReturnValue(of(null));
  });
  const open = (action: string, change: string | null = 'c1') => {
    const press = {
      actionId: 'c1',
      undo: { possible: true },
      entries: [{ type: 'key', action, recordId: 7 }],
    };
    const paths = { keyId: '7' };
    const book = {
      facts: {
        sheet: { roles: [{ callers: [{ id: 'key:7', name: 'Web' }] }] },
      },
    };
    TestBed.configureTestingModule({
      imports: [
        DfLivePageComponent,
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
          useValue: {
            paramMap: of(convertToParamMap(paths)),
            queryParamMap: of(convertToParamMap(change ? { change } : {})),
          },
        },
        { provide: DfRulesService, useValue: { book: signal(book) } },
        {
          provide: DfCallsService,
          useValue: { presses: () => of({ rows: [press] }) },
        },
        { provide: SaveDraftService, useValue: {} },
        {
          provide: LiveSheetsService,
          useValue: { held: () => held, ifAny },
        },
        { provide: LiveNotes, useValue: { of: () => held && NOTES } },
      ],
    }).overrideComponent(DfLivePageComponent, {
      set: {
        imports: [NgFor, NgIf, TranslocoPipe],
        schemas: [CUSTOM_ELEMENTS_SCHEMA],
      },
    });
    const fixture = TestBed.createComponent(DfLivePageComponent);
    fixture.detectChanges();
    return fixture;
  };
  const question = async (action: string) => {
    const fixture = open(action);
    const page: HTMLElement = fixture.nativeElement;
    page.querySelector<HTMLElement>('[data-testid="live-undo"]')?.click();
    fixture.detectChanges();
    return page.querySelector('.undo [role="alert"]')?.textContent?.trim();
  };

  it('says that a key ends only where one was made', async () => {
    expect(await question('changed')).toBe(
      'Web has what it had before, at once.'
    );
    TestBed.resetTestingModule();
    expect(await question('created')).toBe(
      'What this made is gone at once, the key too.'
    );
  });

  const door = () => {
    const page = open('changed').nativeElement as HTMLElement;
    return page.querySelector<HTMLElement & { routerLink: string }>(
      '[data-testid=live-sheet-door]'
    )?.routerLink;
  };
  const SHEET: LiveSheet = {
    change: 'c1',
    name: 'Web',
    at: null,
    by: '',
    notes: [{ about: 'leaves', text: 'Claims.' }],
    prepared: null,
    undone: null,
    kept: true,
  };

  it('leads to what was said of the change that led here', () => {
    ifAny.mockReturnValue(of(SHEET));
    expect(door()).toBe('/home/live/sheet/c1');
    expect(ifAny).toHaveBeenCalledWith({ change: 'c1' });
  });

  it('asks for the newest of the key where it is opened later', () => {
    open('changed', null);
    expect(ifAny).toHaveBeenCalledWith({ key: 7 });
  });

  it('has what this window knows, and nothing where nothing was said', () => {
    expect(door()).toBeUndefined();
    TestBed.resetTestingModule();
    held = { ...SHEET, kept: false };
    ifAny.mockClear();
    expect(door()).toBe('/home/live/sheet/c1');
    expect(ifAny).not.toHaveBeenCalled();
  });
});
