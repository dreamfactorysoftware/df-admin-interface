import { TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { MAT_DIALOG_DATA } from '@angular/material/dialog';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { reads, realValues, valuesCaller } from '../access/real-values.fixture';
import { pictureOf } from './compare.logic';
import { DfCompareService } from './df-compare.service';
import {
  CompareSheetData,
  DfCompareSheetComponent,
} from './df-compare-sheet.component';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const compare = require('src/assets/i18n/compare/en.json');

const api = { read: jest.fn(), forMeeting: jest.fn() };
const row = { id: 1, full_name: 'Maya Lindqvist', plan: 'Gold' };

function open(sample = false, more: Partial<CompareSheetData> = {}) {
  const data = {
    api: 'Claims',
    person: 'Dora Hale',
    sample,
    ...more,
    compared: {
      at: new Date(2026, 11, 26, 9, 5),
      picture: pictureOf(
        [
          {
            id: 'you',
            kind: 'you',
            name: '',
            answer: { status: 200, row, masked: [] },
          },
          {
            id: 'none',
            kind: 'none',
            name: '',
            answer: { status: 400, row: null, masked: [] },
          },
        ],
        ['full_name'],
        true
      ),
    },
    subject: {
      table: 'members',
      personal: ['full_name'],
      scan: null,
      readers: null,
      masking: null,
    },
  } as unknown as CompareSheetData;
  TestBed.configureTestingModule({
    imports: [
      DfCompareSheetComponent,
      NoopAnimationsModule,
      TranslocoTestingModule.forRoot({
        langs: { en: {}, 'compare/en': compare },
        translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
        preloadLangs: true,
      }),
    ],
    providers: [
      { provide: MAT_DIALOG_DATA, useValue: data },
      { provide: DfCompareService, useValue: api },
    ],
  });
  const fixture = TestBed.createComponent(DfCompareSheetComponent);
  fixture.detectChanges();
  return fixture;
}

describe('DfCompareSheetComponent', () => {
  const paper = () => document.querySelector('.compare-paper');
  const print = () => window.dispatchEvent(new Event('beforeprint'));

  it('starts covered, on paper too, until somebody asks', () => {
    const fixture = open();
    const page: HTMLElement = fixture.nativeElement;
    expect(page.innerHTML).not.toContain('Maya');
    expect(page.querySelector('.df-real[role="img"]')).not.toBeNull();
    print();
    expect(paper()!.innerHTML).toContain('Dora Hale');
    expect(paper()!.innerHTML).not.toContain('Maya');
    window.dispatchEvent(new Event('afterprint'));
    expect(paper()).toBeNull();
    page
      .querySelector<HTMLElement>('[data-testid="compare-sheet-values"]')!
      .click();
    fixture.detectChanges();
    expect(page.textContent).toContain('Maya Lindqvist');
  });

  it('shows made-up values from the start', () => {
    const page: HTMLElement = open(true).nativeElement;
    expect(page.textContent).toContain('Maya Lindqvist');
    print();
    expect(paper()!.innerHTML).toContain('Maya Lindqvist');
    window.dispatchEvent(new Event('afterprint'));
    expect(
      page.querySelector('[data-testid="compare-sheet-values"]')
    ).toBeNull();
  });

  it('is about another table of the API when somebody picks it', async () => {
    const fixture = open();
    const page = fixture.componentInstance;
    const { subject, compared } = page.sheet();
    const values = realValues([
      valuesCaller('key', 1, {
        reads: ['members', 'visits'].map(table =>
          reads('crm', table, { full_name: 'real' })
        ),
      }),
    ]);
    page.sheet.update(sheet => ({
      ...sheet,
      subject: { ...subject, service: 'crm', values },
    }));
    expect(page.tables()).toEqual(['members', 'visits']);
    const visits = { ...subject, table: 'visits', own: { status: 200 } };
    api.read.mockReturnValue(of(visits));
    api.forMeeting.mockReturnValue(of(compared));
    await page.chooseTable('visits');
    expect(api.read).toHaveBeenCalledWith('crm', 'visits');
    expect(page.sheet().subject.table).toBe('visits');
    // The page before stays when the other one cannot be read.
    api.read.mockReturnValue(of({ ...visits, own: { status: 500 } }));
    await page.chooseTable('members');
    expect(page.sheet().subject.table).toBe('visits');
    expect(page.failed()).toBe(true);
  });

  it('names the keys that read it and have no line', () => {
    const fixture = open();
    const said = () =>
      fixture.nativeElement.querySelector('[data-testid="compare-not-asked"]');
    expect(said()).toBeNull();
    fixture.componentInstance.sheet.update(sheet => ({
      ...sheet,
      subject: {
        ...sheet.subject,
        readers: { keys: [{ id: 9, name: 'Payout run', ways: [] }] },
      } as never,
    }));
    fixture.detectChanges();
    expect(said().textContent).toContain('Payout run');
  });

  it('says that made-up people are made up', () => {
    const said = 'The people in it are made up.';
    expect(open(true).nativeElement.textContent).toContain(said);
    TestBed.resetTestingModule();
    expect(open().nativeElement.textContent).not.toContain(said);
  });

  it('has the result of the baseline and what to do first', () => {
    const text = open(false, {
      compliance: {
        name: 'HIPAA',
        pass: 3,
        checked: 14,
        open: [{ title: 'Reads are not logged', who: 'server' }],
      },
    }).nativeElement.textContent.replace(/\s+/g, ' ');
    expect(text).toContain('3 of 14 checks pass.');
    expect(text).toContain('Reads are not logged For whoever runs the server');
  });

  it('says what is not known', () => {
    const text = open().nativeElement.textContent;
    expect(text).toContain('No scan has read members.');
    expect(text).toContain('Not known');
  });

  it('names the people who come in with any key', () => {
    const readers = {
      keys: [{ kind: 'key', id: 1, name: 'App', sight: 'clear', ways: [] }],
      agents: [],
      people: [],
      admins: [],
      peopleWithoutRole: ['Paula Reed', 'Tom Olsen'],
    };
    const fixture = open();
    fixture.componentInstance.sheet.update(sheet => ({
      ...sheet,
      subject: { ...sheet.subject, readers } as never,
    }));
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector(
        '[data-testid="compare-sheet-without-role"]'
      ).textContent
    ).toContain('Paula Reed, Tom Olsen.');
  });

  it('goes to another API in place, covered again, and stays when that fails', async () => {
    const read = jest.fn();
    const fixture = open(false, {
      service: 'claims',
      apis: [
        { service: 'claims', label: 'Claims' },
        { service: 'loans', label: 'Loans' },
      ],
      read,
    });
    const sheet = fixture.componentInstance;
    const title = () => {
      fixture.detectChanges();
      return fixture.nativeElement.querySelector('h1').textContent;
    };
    sheet.shown.set(true);
    read.mockResolvedValueOnce({
      ...sheet.sheet(),
      service: 'loans',
      api: 'Loans',
    });
    await sheet.choose('loans');
    expect(title()).toContain('Loans');
    expect(sheet.shown()).toBe(false);
    read.mockRejectedValueOnce(new Error('no'));
    await sheet.choose('claims');
    expect(title()).toContain('Loans');
    expect(sheet.failed()).toBe(true);
    expect(sheet.loading()).toBeNull();
  });

  it('leaves no copy behind when it closes while printing', () => {
    const fixture = open();
    print();
    fixture.destroy();
    expect(paper()).toBeNull();
    expect(document.body.classList).not.toContain('compare-printing');
  });
});
