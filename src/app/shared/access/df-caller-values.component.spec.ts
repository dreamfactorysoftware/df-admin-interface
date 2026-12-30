import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of, throwError } from 'rxjs';
import { DfCallerValuesComponent } from './df-caller-values.component';
import { DfRehearsalService } from '../rehearsal/df-rehearsal.service';
import { aCaller, aRehearsal } from '../rehearsal/rehearsal.fixture';
import { DfValuesDialogComponent } from './df-values-dialog.component';
import {
  provideRealValues,
  reads,
  realValues,
  valuesCaller,
} from './real-values.fixture';
import type { Values, ValuesCaller, ValuesRequest } from './real-values';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const en = require('../../../assets/i18n/en.json');

describe('DfCallerValuesComponent', () => {
  let fixture: ComponentFixture<DfCallerValuesComponent>;
  let set: jest.Mock;
  let takeBack: jest.Mock;
  let open: jest.Mock;
  let answer: ValuesRequest | undefined;
  const rehearse = jest.fn();

  const agent = valuesCaller('agent', 'mcp:1:key:4', { name: 'Bot' });
  const key = (over: Partial<ValuesCaller> = {}) =>
    valuesCaller('key', 4, {
      name: 'Web',
      sharedWith: ['Bot'],
      reads: [reads('crm', 'users', { ssn: 'real' })],
      ...over,
    });
  const q = (id: string) =>
    (fixture.nativeElement as HTMLElement).querySelector(
      `[data-testid="${id}"]`
    );

  function create(callers: ValuesCaller[], canGrant = true, byColumn = false) {
    answer = {
      changes: [{ kind: 'key', id: '4', values: 'masked' }],
      version: '7',
    };
    set = jest.fn(() =>
      of({ previous: { version: '1' }, alsoChanged: [agent] })
    );
    takeBack = jest.fn(() => of({ previous: null, alsoChanged: [] }));
    open = jest.fn(() => ({ afterClosed: () => of(answer) }));
    TestBed.configureTestingModule({
      imports: [
        DfCallerValuesComponent,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({
          langs: { en },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        provideRealValues(realValues(callers, { canGrant, byColumn }), {
          set,
          takeBack,
        }),
        {
          provide: DfRehearsalService,
          useValue: { rehearse, since: () => of([]), now: () => '' },
        },
      ],
    });
    TestBed.overrideProvider(MatDialog, { useValue: { open } });
    fixture = TestBed.createComponent(DfCallerValuesComponent);
    fixture.componentRef.setInput('who', { key: 4 });
    fixture.detectChanges();
  }
  const change = async (caller: ValuesCaller, values?: Values) => {
    fixture.componentInstance.change(caller, values);
    // The preview is loaded when it is needed.
    await import('./df-values-dialog.component');
    await fixture.whenStable();
    fixture.detectChanges();
  };

  it('names those that get the same, and only those', () => {
    create([key(), agent]);
    expect(q('values-shared')?.textContent).toContain('Bot');
    TestBed.resetTestingModule();
    create([key({ values: 'masked' }), agent]);
    expect(q('values-shared')).toBeNull();
  });

  it('says how many they are where the question before a change has them', () => {
    const others = ['Bot', 'Shop', 'Desk'];
    const callers = [
      key({ sharedWith: others }),
      ...others.map((name, i) =>
        valuesCaller('key', 10 + i, { ...agent, kind: 'key', name })
      ),
    ];
    create(callers, true, true);
    expect(q('values-shared')?.textContent).toContain('Bot, +2');
  });

  it('shows what masking changes before it is saved', async () => {
    create([key(), agent]);
    await change(key(), 'masked');
    expect(open).toHaveBeenCalledWith(
      DfValuesDialogComponent,
      expect.objectContaining({
        data: {
          caller: { kind: 'key', id: '4', name: 'Web' },
          to: 'masked',
        },
      })
    );
    expect(set).toHaveBeenCalledWith(
      [{ kind: 'key', id: '4', values: 'masked' }],
      { version: '7' }
    );
    (q('values-undo') as HTMLElement).click();
    expect(takeBack).toHaveBeenCalledWith({ version: '1' });
  });

  it('has only the way to cover them beside a sentence about the values', async () => {
    const only = (caller: ValuesCaller) => {
      TestBed.resetTestingModule();
      create([caller], true, true);
      fixture.componentRef.setInput('cover', true);
      fixture.detectChanges();
    };
    only(key({ reads: [reads('crm', 'users', { ssn: 'masked' })] }));
    expect(q('values-stored')).toBeNull();
    only(key());
    expect(q('values-stored')?.textContent).toContain('as they are stored');
    rehearse.mockReturnValue(
      of(aRehearsal([aCaller({ verdict: 'unused' })], { version: '9' }))
    );
    (q('values-cover') as HTMLElement).click();
    await import('./df-values-dialog.component');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(set).toHaveBeenCalledWith(
      [{ kind: 'key', id: '4', values: 'masked' }],
      { version: '9' }
    );
    expect(q('values-undo')).not.toBeNull();
  });

  it('masks at once what no program would notice', async () => {
    create([key()], true, true);
    rehearse.mockReturnValue(
      of(aRehearsal([aCaller({ verdict: 'unused' })], { version: '9' }))
    );
    await change(key(), 'masked');
    expect(open).not.toHaveBeenCalled();
    expect(set).toHaveBeenCalledWith(
      [{ kind: 'key', id: '4', values: 'masked' }],
      { version: '9' }
    );
    expect(q('values-undo')).not.toBeNull();
  });

  it.each(['changes', 'not_known'] as const)(
    'asks where the answer is: %s',
    async verdict => {
      create([key()], true, true);
      rehearse.mockReturnValue(of(aRehearsal([aCaller({ verdict })])));
      await change(key(), 'masked');
      expect(open).toHaveBeenCalled();
    }
  );

  it('changes nothing when that is not agreed to', async () => {
    create([key()]);
    answer = undefined;
    await change(key(), 'masked');
    expect(set).not.toHaveBeenCalled();
    expect(q('values-undo')).toBeNull();
  });

  it('names the columns that it gets otherwise', () => {
    const except = (column: string, forLink = false) => ({
      service: 'crm',
      table: 'users',
      column,
      class: null,
      values: 'real' as const,
      forLink,
    });
    const caller = key({
      values: 'masked',
      exceptions: [except('service_date'), except('user_id', true)],
      reads: [
        reads('crm', 'users', {
          ssn: 'masked',
          name: 'masked',
          service_date: 'real',
        }),
      ],
    });
    create([caller]);
    expect(q('values-exceptions')?.textContent?.trim()).toBe(
      'Only service_date.'
    );
    // Only where the server can set them.
    expect(q('values-columns')).toBeNull();
  });

  it('counts what nobody has decided about beside its columns', () => {
    const wait = { service: 'crm', table: 'users', column: 'user_id' };
    const waiting = [wait, { ...wait, table: 'orders' }];
    const caller = key({
      values: 'masked',
      reads: [reads('crm', 'users', { ssn: 'masked' })],
      waiting,
    });
    create([caller], true, true);
    expect(q('values-columns')?.textContent?.trim()).toBe('2 to check');
  });

  it('is on the side of what its columns give', () => {
    const masked = (column: string) => ({
      service: 'crm',
      table: 'users',
      column,
      class: null,
      values: 'masked' as const,
      forLink: false,
    });
    create([
      key({
        exceptions: [masked('ssn'), masked('email')],
        reads: [reads('crm', 'users', { ssn: 'masked', email: 'masked' })],
      }),
    ]);
    expect(q('values-masked')?.getAttribute('aria-pressed')).toBe('true');
    expect(q('values-exceptions')).toBeNull();
  });

  it('says why it was not saved', async () => {
    create([key({ values: 'masked' })]);
    set.mockReturnValue(throwError(() => new Error('Only the owner can.')));
    await change(key({ values: 'masked' }), 'real');
    expect(open).toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('.wrong')).toBeTruthy();
  });

  it('has no switch for a key without personal data where that is asked for', () => {
    create([key({ reads: [], values: 'real' })]);
    expect(q('values-said')).toBeNull();
    fixture.componentRef.setInput('onlyPersonal', true);
    fixture.detectChanges();
    expect(q('values-said')?.textContent).toBe('No personal data');
    // Nobody has looked in all of it.
    fixture.componentRef.setInput('unsearched', 'Warehouse');
    fixture.detectChanges();
    expect(q('values-said')?.textContent).toBe(
      'Nobody has looked for personal data in Warehouse yet'
    );
  });

  it('says that columns are held back rather than that none is personal', () => {
    const at = { service: 'claims', table: 'claim', column: 'id' };
    create([
      key({
        reads: [],
        values: 'real',
        exceptions: [
          { ...at, values: 'held' },
        ] as unknown as ValuesCaller['exceptions'],
      }),
    ]);
    fixture.componentRef.setInput('onlyPersonal', true);
    fixture.detectChanges();
    expect(q('values-said')?.textContent).toBe(
      'Some columns are held back until somebody decides'
    );
  });

  it('names the columns of which nothing arrives', () => {
    const users = reads('crm', 'users', { ssn: 'masked', mail: 'masked' });
    Object.assign(users.columns[0], { format: 'null', example: null });
    create([key({ reads: [users] })]);
    expect(q('values-nothing')?.textContent?.trim()).toBe(
      'Nothing of ssn arrives.'
    );
    TestBed.resetTestingModule();
    create([key()]);
    expect(q('values-nothing')).toBeNull();
  });

  it('only says it where it cannot be set', () => {
    create([key({ fixed: true })]);
    expect(q('values-said')?.textContent?.trim()).toBe('Real values');
    expect(fixture.nativeElement.querySelector('df-values-choice')).toBeNull();
  });
});
