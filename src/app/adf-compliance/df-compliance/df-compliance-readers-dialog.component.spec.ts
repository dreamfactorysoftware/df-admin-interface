import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { Observable, of, throwError } from 'rxjs';
import { DfRehearsalService } from 'src/app/shared/rehearsal/df-rehearsal.service';
import { FindingReader, FindingReaders } from '../finding-readers';
import { valuesCaller } from 'src/app/shared/access/real-values.fixture';
import {
  ChecksAfter,
  DfComplianceReadersDialogComponent,
  ReadersDialogData,
} from './df-compliance-readers-dialog.component';

/* eslint-disable @typescript-eslint/no-var-requires */
const EN = {
  ...require('../../../assets/i18n/en.json'),
  compliance: require('../../../assets/i18n/compliance/en.json'),
  dataMasking: require('../../../assets/i18n/dataMasking/en.json'),
};

describe('DfComplianceReadersDialogComponent', () => {
  const reader = (kind: string, name: string) =>
    ({
      kind,
      id: name,
      name,
      people: [],
      sharedWith: [],
      reads: 0,
      notKnown: 0,
      tables: [],
    }) as unknown as FindingReader;
  const found: FindingReaders = {
    readers: [
      reader('admins', 'Administrators'),
      reader('key', 'Billing'),
      reader('agent_as_admin', 'AI signed in as an administrator'),
    ],
    newKeys: 'real',
    stillOpen: 'One database was never scanned.',
    since: null,
    days: 30,
    version: '1',
  };
  const close = jest.fn();

  async function create(
    after?: ReadersDialogData['after'],
    more: Partial<ReadersDialogData> = {}
  ) {
    TestBed.configureTestingModule({
      imports: [
        DfComplianceReadersDialogComponent,
        TranslocoTestingModule.forRoot({
          langs: { en: EN },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        { provide: MatDialogRef, useValue: { close } },
        { provide: DfRehearsalService, useValue: { now: () => null } },
        {
          provide: MAT_DIALOG_DATA,
          useValue: {
            title: 'Personal data is returned as real values',
            adminsOnly: false,
            read: () => of(found),
            after,
            ...more,
          } as ReadersDialogData,
        },
      ],
    });
    const fixture = TestBed.createComponent(DfComplianceReadersDialogComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return (id: string) =>
      el
        .querySelector(`[data-testid="${id}"]`)
        ?.textContent?.replace(/\s+/g, ' ')
        .trim();
  }

  it('starts from today and says that no key gets anything else', async () => {
    const said = await create(() => of({ open: null, passes: [] }));
    expect(said('cp-readers-affected')).toBe(
      'No key that exists gets anything else. Stored data does not change. You can undo this.'
    );
  });

  it('calls a check open only when the server says so', async () => {
    const after = jest.fn(
      (): Observable<ChecksAfter> =>
        of({ open: null, passes: ['Covered', 'AI'] })
    );
    const said = await create(after);
    expect(after).toHaveBeenCalledWith(
      expect.objectContaining({ newKeys: 'masked' })
    );
    expect(said('cp-still-open')).toBe(
      'Then these checks pass: Covered; AI. Real values stay for Administrators, Billing.'
    );
  });

  it('names everybody with real values, also whom the check is not about', async () => {
    const real = [
      valuesCaller('key', 'Billing', { name: 'Billing' }),
      valuesCaller('key', 9, { name: 'Desk' }),
      valuesCaller('agent', 'b', { name: 'Bot' }),
    ];
    const readers = [
      { ...reader('key', 'Billing'), withoutReason: 0 },
      { ...reader('agent_as_admin', 'AI as admin'), sharedWith: ['Bot'] },
    ];
    const said = await create(() => of({ open: null, passes: [] }), {
      real,
      read: () => of({ ...found, readers }),
    });
    expect(said('cp-still-open')).toBe(
      'No check passes with this alone. Real values stay for Billing (reason recorded), Desk.'
    );
  });

  it('names new keys where the check does not ask about them', async () => {
    const said = await create(() => of({ open: null, passes: ['AI'] }), {
      real: [],
      keysReal: true,
      read: () => of({ ...found, readers: [], newKeys: 'masked' }),
    });
    expect(said('cp-after-left')).toBe('Real values stay for New keys.');
  });

  it('says nobody only where no undecided column goes out', async () => {
    const readers = [reader('agent_as_admin', 'AI as admin')];
    const more = { real: [], read: () => of({ ...found, readers }) };
    const after = () => of({ open: null, passes: ['AI'] });
    let said = await create(after, { ...more, undecided: false });
    expect(said('cp-after-left')).toBe('Then nobody gets real values.');
    TestBed.resetTestingModule();
    said = await create(after, { ...more, undecided: true });
    expect(said('cp-after-left')).toBeUndefined();
  });

  it('adds what the check says after this change', async () => {
    const said = await create(() =>
      of({ open: '1 role gets real values.', passes: null })
    );
    expect(said('cp-still-open')).toBe(
      'Real values stay for Administrators, Billing. Still open afterwards: 1 role gets real values.'
    );
  });

  it('claims nothing about the check without an answer', async () => {
    const said = await create(() => throwError(() => new Error()));
    expect(said('cp-still-open')).toBe(
      'Real values stay for Administrators, Billing.'
    );
  });
});
