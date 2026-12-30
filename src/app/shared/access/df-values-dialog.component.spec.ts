import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { NEVER, of } from 'rxjs';
import { DfDataMaskingApiService } from 'src/app/adf-data-masking/data-masking-api.service';
import {
  DfValuesDialogComponent,
  ValuesDialogData,
} from './df-values-dialog.component';
import { DfRehearsalService } from '../rehearsal/df-rehearsal.service';
import { aCaller, aColumn } from '../rehearsal/rehearsal.fixture';
import { answersOf } from './answers';
import { DfPersonalColumnsService } from './df-personal-columns.service';
import { DfStatusCodesService } from './df-status-codes.service';
import {
  provideRealValues,
  reads,
  realValues,
  valuesCaller,
} from './real-values.fixture';
import type { RealValues } from './real-values';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const en = require('../../../assets/i18n/en.json');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const rehearsal = require('../../../assets/i18n/rehearsal/en.json');

describe('DfValuesDialogComponent', () => {
  let fixture: ComponentFixture<DfValuesDialogComponent>;
  let close: jest.Mock;
  let preview: jest.Mock;
  let scanned: unknown[] = [];
  const web = valuesCaller('key', 4, {
    name: 'Web',
    roleId: 7,
    reads: [reads('crm', 'users', { ssn: 'real', email: 'real' })],
  });
  const answer = {
    callers: [],
    more: 0,
    unchanged: [],
    allowed: true,
    version: '7',
  };
  const q = (id: string) =>
    (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      `[data-testid="${id}"]`
    );

  async function settle() {
    fixture.detectChanges();
    await Promise.resolve();
    fixture.detectChanges();
  }
  async function create(
    data: ValuesDialogData,
    values: Partial<RealValues> = {},
    callers = [web]
  ) {
    close = jest.fn();
    TestBed.configureTestingModule({
      imports: [
        DfValuesDialogComponent,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({
          langs: { en, 'rehearsal/en': rehearsal },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        provideRealValues(
          realValues(callers, {
            byColumn: true,
            byCaller: true,
            canGrant: true,
            ...values,
          })
        ),
        {
          provide: DfRehearsalService,
          useValue: {
            rehearse: preview,
            sample: () => of(null),
            now: () => '2026-12-27T00:00:00Z',
          },
        },
        {
          provide: DfStatusCodesService,
          useValue: { answers: () => answersOf('classic') },
        },
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: { close } },
        {
          provide: DfDataMaskingApiService,
          useValue: {
            columns: () => of(scanned),
            tables: () => of([]),
          },
        },
        {
          provide: DfPersonalColumnsService,
          useValue: { decisions: () => of(null) },
        },
      ],
    });
    fixture = TestBed.createComponent(DfValuesDialogComponent);
    await settle();
  }
  beforeEach(() => (preview = jest.fn(() => of(answer))));
  const caller = { kind: 'key' as const, id: '4', name: 'Web' };
  const confirm = () => q('values-preview-confirm');

  const seen = {
    id: 'crm.users.seen_on',
    service: 'crm',
    table: 'users',
    column: 'seen_on',
    class: 'special_category',
    verdict: 'masked',
    format: 'redact',
    ownFormat: null,
    example: '••••••••',
    type: 'date',
    formats: [
      { format: 'redact', label: '', example: '••••••••' },
      { format: 'year_month', label: '', example: '2024-03' },
    ],
  };
  const visits = valuesCaller('key', 4, {
    name: 'Web',
    roleId: 7,
    reads: [reads('crm', 'users', { seen_on: 'real' })],
  });

  it('has a button to save only once there is something to save', async () => {
    const asks = valuesCaller('key', 4, {
      name: 'Web',
      reads: [reads('crm', 'users', { note: 'real', email: 'masked' })],
      waiting: [{ service: 'crm', table: 'users', column: 'note' }],
    });
    await create({ caller }, {}, [asks]);
    expect(q('values-to-check')).not.toBeNull();
    expect(confirm()).toBeNull();
    expect(q('values-foot')?.textContent).toContain('saved at once');
    fixture.componentInstance.answered.set(true);
    await settle();
    expect(q('values-foot')?.textContent?.trim()).toBe('Saved');
    fixture.componentInstance.setGeneral('masked');
    await settle();
    expect(confirm()).not.toBeNull();
  });

  it('says beside a mask what else goes out, before it is saved', async () => {
    const column = { service: 'crm', table: 'users', column: 'ssn' };
    await create({ column, to: 'masked', note: 'The tax number stays.' });
    expect(q('values-note')?.textContent).toContain('The tax number stays.');
  });

  it('saves the form with the month together with the mask', async () => {
    scanned = [seen];
    preview = jest.fn(() => of(null));
    await create({ caller, to: 'masked' }, {}, [visits]);
    expect(q('column-use')?.textContent).toContain('"2024-03"');
    q('column-use')?.click();
    await settle();
    expect(preview).toHaveBeenLastCalledWith(
      expect.objectContaining({
        columns: [expect.objectContaining({ format: 'year_month' })],
      })
    );
    expect(q('column-use')).toBeNull();
    expect(close).not.toHaveBeenCalled();
    confirm()?.click();
    expect(close).toHaveBeenCalledWith(
      expect.objectContaining({
        changes: [{ kind: 'key', id: '4', values: 'masked' }],
        formats: [
          {
            service: 'crm',
            table: 'users',
            column: 'seen_on',
            id: 'crm.users.seen_on',
            format: 'year_month',
            was: null,
          },
        ],
      })
    );
    scanned = [];
  });

  it('says that others with the same role are meant as well', async () => {
    const desk = valuesCaller('key', 5, {
      name: 'Desk',
      roleId: 7,
      reads: visits.reads,
      sharedWith: ['Web'],
    });
    const column = aColumn('seen_on', { table: 'users' });
    preview = jest.fn(() =>
      of({ ...answer, callers: [aCaller({ columns: [column] })] })
    );
    await create({ caller, to: 'masked' }, {}, [
      { ...visits, sharedWith: ['Desk'] },
      desk,
    ]);
    expect(fixture.nativeElement.querySelector('h2')?.textContent?.trim()).toBe(
      'Mask personal data for Web and 1 more'
    );
    expect(confirm()?.textContent?.trim()).toBe('Mask for Web and 1 more');
  });

  it('names whom the button is for, and whose calls it will watch', async () => {
    const column = aColumn('seen_on', { table: 'users' });
    preview = jest.fn(() =>
      of({ ...answer, callers: [aCaller({ columns: [column] })] })
    );
    await create({ caller, to: 'masked' }, {}, [visits]);
    expect(confirm()?.textContent?.trim()).toBe('Mask for Web');
    confirm()?.click();
    expect(close.mock.calls[0][0].watch).toEqual({
      at: '2026-12-27T00:00:00Z',
      callers: [{ id: 'key|4', name: 'Web' }],
    });
  });

  it('does not wait for the calls to be looked at', async () => {
    preview = jest.fn(() => NEVER);
    await create({ caller, to: 'masked' });
    expect(confirm()?.hasAttribute('aria-disabled')).toBe(false);
    expect(fixture.nativeElement.textContent).toContain('Still looking');
  });

  it('shows the values without a verdict on a server without rehearsal', async () => {
    preview = jest.fn(() => of(null));
    await create({ caller, to: 'masked' });
    expect(q('record')).not.toBeNull();
    confirm()?.click();
    expect(close).toHaveBeenCalledWith(
      expect.objectContaining({ version: '1' })
    );
  });

  it('has the way to cover what a caller gets as stored', async () => {
    await create({ caller });
    expect(q('values-stored')?.textContent).toContain('as they are stored');
    q('values-cover')?.click();
    await settle();
    // Shown first, saved with the button below.
    expect(q('values-stored')).toBeNull();
    expect(close).not.toHaveBeenCalled();
    expect(confirm()?.getAttribute('aria-disabled')).toBeNull();
    confirm()?.click();
    expect(close).toHaveBeenCalledWith(
      expect.objectContaining({
        changes: [expect.objectContaining({ id: '4', values: 'masked' })],
      })
    );
  });

  it('answers a press on Save while nothing is changed', async () => {
    await create({ caller });
    const foot = () => q('values-foot')?.textContent;
    expect(foot()).toContain('You can undo this');
    confirm()?.click();
    await settle();
    expect(foot()).toContain('Nothing is changed yet');
    expect(close).not.toHaveBeenCalled();
  });

  it('starts on Cancel where real values are asked for', async () => {
    await create({ caller, to: 'real' });
    expect(confirm()?.hasAttribute('cdkFocusInitial')).toBe(false);
    TestBed.resetTestingModule();
    await create({ caller, to: 'masked' });
    expect(confirm()?.hasAttribute('cdkFocusInitial')).toBe(true);
  });

  it('says that all columns were seen', async () => {
    await create({ caller, to: 'masked' });
    confirm()?.click();
    expect(close).toHaveBeenCalledWith({
      changes: [{ kind: 'key', id: '4', values: 'masked' }],
      version: '7',
      seenAll: true,
    });
  });

  it('names the scripts and tasks that change with new keys', async () => {
    preview = jest.fn(() =>
      of({
        ...answer,
        scripts: {
          known: true,
          more: 0,
          list: [
            {
              kind: 'scheduled_task',
              id: 1,
              name: 'Nightly',
              known: true,
              tables: [{ service: 'crm', table: 'users' }],
            },
          ],
        },
      })
    );
    await create({ defaults: 'newKeys', to: 'masked' }, { ask: true });
    expect(q('values-scripts')?.textContent).toMatch(
      /Nightly\s+scheduled task, crm\.users/
    );
    confirm()?.click();
    expect(close).toHaveBeenCalledWith({
      newKeys: 'masked',
      defaultsAnswered: true,
      version: '7',
    });
  });

  it('changes one column and nothing about new keys', async () => {
    const column = { service: 'crm', table: 'users', column: 'ssn' };
    scanned = [
      { ...seen, id: 'crm.users.ssn', column: 'ssn', class: 'national_id' },
    ];
    await create({ column, to: 'masked' }, { newKeys: 'real' });
    // It cannot cover them, so it says so and names only who is covered.
    expect(fixture.nativeElement.querySelector('mat-checkbox')).toBeNull();
    expect(q('values-new-keys-real')).not.toBeNull();
    expect(confirm()?.textContent?.trim()).toBe('Mask for Web');
    confirm()?.click();
    expect(close).toHaveBeenLastCalledWith({
      column: { ...column, values: 'masked' },
      version: '7',
    });
    scanned = [];
  });

  it('covers new keys and scripts only when asked to', async () => {
    const column = { service: 'crm', table: 'users', column: 'ssn' };
    await create({ column, to: 'masked' }, { columnNewKeys: true }, [
      web,
      { ...web, id: '5', name: 'Shop' },
    ]);
    expect(confirm()?.textContent?.trim()).toBe('Mask for Web and 1 more');
    confirm()?.click();
    expect(close.mock.calls[0][0].column).toEqual({
      ...column,
      values: 'masked',
    });
    q('values-new-keys')?.querySelector('input')?.click();
    await settle();
    confirm()?.click();
    expect(close.mock.calls[1][0].column).toEqual({
      ...column,
      values: 'masked',
      newKeys: true,
    });
    TestBed.resetTestingModule();
    await create(
      { column, to: 'masked' },
      { columnNewKeys: true, newKeysColumns: [{ ...column, values: 'masked' }] }
    );
    expect(q('values-new-keys')).toBeNull();
    expect(q('values-new-keys-real')).toBeNull();
    // Whoever reads it gets it masked already: then only they are left.
    TestBed.resetTestingModule();
    await create({ column }, { columnNewKeys: true }, [
      { ...web, reads: [reads('crm', 'users', { ssn: 'masked' })] },
    ]);
    q('values-new-keys')?.querySelector('input')?.click();
    await settle();
    expect(confirm()?.textContent?.trim()).toBe('Mask for new keys');
    confirm()?.click();
    expect(close.mock.calls[0][0].newKeysColumns).toEqual([
      { ...column, values: 'masked' },
    ]);
  });

  it('covers new keys from the start for kinds no key gets by chance', async () => {
    const column = { service: 'crm', table: 'users', column: 'ssn' };
    scanned = [
      { ...seen, id: 'crm.users.ssn', column: 'ssn', class: 'national_id' },
    ];
    await create({ column, to: 'masked' }, { columnNewKeys: true });
    const box = () =>
      q('values-new-keys')?.querySelector<HTMLInputElement>('input');
    expect(box()?.checked).toBe(true);
    expect(q('values-new-keys-left')).toBeNull();
    confirm()?.click();
    expect(close.mock.calls[0][0].column.newKeys).toBe(true);
    // Leaving them out is a choice, and says what follows.
    box()?.click();
    await settle();
    expect(q('values-new-keys-left')?.textContent).toContain('as it is stored');
    confirm()?.click();
    expect(close.mock.calls[1][0].column.newKeys).toBeUndefined();
    scanned = [];
  });

  it.each([
    ['national_id', true],
    ['tax_id', true],
    ['passport_number', true],
    ['drivers_license', true],
    ['email', false],
  ])('offers new keys the same start for %s', async (kind, checked) => {
    const column = { service: 'crm', table: 'users', column: 'ssn' };
    scanned = [{ ...seen, id: 'crm.users.ssn', column: 'ssn', class: kind }];
    await create({ column, to: 'masked' }, { columnNewKeys: true });
    expect(
      q('values-new-keys')?.querySelector<HTMLInputElement>('input')?.checked
    ).toBe(checked);
    scanned = [];
  });

  it('says that an agent follows its key', async () => {
    const bot = valuesCaller('agent', 'mcp:1:key:4', {
      name: 'Bot',
      roleId: 7,
      values: 'masked',
      reads: [reads('crm', 'users', { ssn: 'masked' })],
    });
    await create(
      { caller: { kind: 'agent', id: bot.id, name: 'Bot' }, to: 'real' },
      {},
      [bot, { ...web, values: 'masked' }]
    );
    const alert = fixture.nativeElement.querySelector('[role="alert"]');
    expect(alert.textContent).toContain('Give Web real values first');
    confirm()?.click();
    expect(close).not.toHaveBeenCalled();
  });
});
