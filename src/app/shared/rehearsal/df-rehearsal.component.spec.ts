import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { NEVER, Observable, of, throwError } from 'rxjs';
import { answersOf, StatusCodes } from '../access/answers';
import { DfPersonalColumnsService } from '../access/df-personal-columns.service';
import { DfStatusCodesService } from '../access/df-status-codes.service';
import { DfRehearsalComponent } from './df-rehearsal.component';
import { DfRehearsalService } from './df-rehearsal.service';
import { aCaller, aColumn, aRehearsal } from './rehearsal.fixture';
import type { Rehearsal, RehearsalRequest } from './rehearsal.types';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const en = require('../../../assets/i18n/en.json');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const rehearsal = require('../../../assets/i18n/rehearsal/en.json');

@Component({
  standalone: true,
  imports: [DfRehearsalComponent],
  template: `<df-rehearsal [change]="change" [plan]="plan"></df-rehearsal>`,
})
class HostComponent {
  change: RehearsalRequest | null = { stop: [4] };
  plan: Rehearsal | null = null;
}

describe('DfRehearsalComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let codes: StatusCodes = 'classic';
  const rehearse = jest.fn();
  const sample = jest.fn(() =>
    of({ row: { seen_on: '2025-01-04', state: 'CA' }, masked: [] })
  );
  const text = () => fixture.nativeElement.textContent.replace(/\s+/g, ' ');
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
    answer: Observable<Rehearsal | null>,
    plan: Rehearsal | null = null
  ) {
    rehearse.mockReset().mockReturnValue(answer);
    TestBed.configureTestingModule({
      imports: [
        HostComponent,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({
          langs: { en, 'rehearsal/en': rehearsal },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        { provide: DfRehearsalService, useValue: { rehearse, sample } },
        { provide: DfPersonalColumnsService, useValue: {} },
        {
          provide: DfStatusCodesService,
          useValue: { answers: () => answersOf(codes) },
        },
      ],
    });
    fixture = TestBed.createComponent(HostComponent);
    fixture.componentInstance.plan = plan;
    await settle();
  }

  it('says the verdict, and shows a real record now and then', async () => {
    await create(of(aRehearsal()));
    expect(q('verdict')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Web reads seen_on and gets it covered'
    );
    expect(q('line-now')?.textContent).toContain('"2025-01-04"');
    expect(q('line-then')?.textContent).toContain('"••••••••"');
    expect(q('record-rest')?.textContent).toContain('1 field as now: state');
    // Nothing can be chosen where nobody asked for it.
    expect(q('column-menu')).toBeNull();
  });

  it('shows the values at once and says that it still looks', async () => {
    await create(
      NEVER,
      aRehearsal([aCaller({ verdict: 'not_known', kinds: null })])
    );
    expect(text()).toContain('Still looking at its calls.');
    expect(q('line-then')).not.toBeNull();
    expect(q('tell-owner')).toBeNull();
  });

  it('says that it could not look, and can try again', async () => {
    await create(throwError(() => new Error('no')));
    expect(text()).toContain('could not be looked up');
    rehearse.mockReturnValue(of(aRehearsal()));
    fixture.nativeElement.querySelector('[role="alert"] button').click();
    await settle();
    expect(q('verdict')).not.toBeNull();
  });

  it('shows nothing on a server that cannot rehearse', async () => {
    await create(of(null));
    expect(text().trim()).toBe('');
  });

  it('has one line where nobody is concerned', async () => {
    await create(of(aRehearsal([])));
    expect(q('rehearsal-nobody')).not.toBeNull();
    expect(q('record')).toBeNull();
  });

  it('asks the owner before it is decided, without stored values', async () => {
    await create(of(aRehearsal()));
    q('tell-owner')?.click();
    await settle();
    const told = (q('tell-text') as HTMLTextAreaElement).value;
    expect(told).toContain('Nothing is decided yet.');
    expect(told).toContain('What would this break for you?');
    expect(told).not.toMatch(/\b20\d\d on\b/);
    expect(told).toContain(
      'seen_on: "••••••••". Your program gets text here, not a valid date.'
    );
    expect(told).not.toContain('2025-01-04');
  });

  it('opens the first program, the others on request', async () => {
    await create(
      of(
        aRehearsal([
          aCaller(),
          aCaller({ id: '5', name: 'Shop', columns: [aColumn('note')] }),
        ])
      )
    );
    const tables = () =>
      fixture.nativeElement.querySelectorAll('[data-testid="record"]').length;
    expect(tables()).toBe(1);
    const open = () =>
      q('program-key|5')?.querySelector<HTMLElement>(
        '[data-testid="program-open"]'
      );
    open()?.click();
    await settle();
    expect(tables()).toBe(2);
    expect(open()?.getAttribute('aria-expanded')).toBe('true');
  });

  it('starts with what holds for every app, the rest on request', async () => {
    const admins = aCaller({ kind: 'admins', id: '', name: 'Administrators' });
    const canRead = {
      columns: [{ ...aColumn('seen_on'), callers: [], more: 0, scripts: [] }],
      more: 0,
    };
    await create(of(aRehearsal([admins], { canRead })));
    expect(q('conclusion')?.textContent).toContain(
      'No app can read seen_on, so no app changes.'
    );
    expect(q('verdict')).toBeNull();
    expect(q('record')).not.toBeNull();
    q('conclusion-open')?.click();
    await settle();
    expect(q('verdict')?.textContent).toContain('Administrators');
  });

  it('says what breaks beside what holds for every app', async () => {
    const ai = aCaller({ kind: 'agent_as_admin', id: '', name: 'AI' });
    const canRead = {
      columns: [{ ...aColumn('seen_on'), callers: [], more: 0, scripts: [] }],
      more: 0,
    };
    await create(of(aRehearsal([ai], { canRead })));
    expect(q('conclusion')).not.toBeNull();
    expect(q('conclusion-open')?.getAttribute('aria-expanded')).toBe('false');
    expect(q('breaks')?.textContent).toContain(
      'AI: seen_on is no longer a date'
    );
  });

  it('says what can break below the name of the app, without Details', async () => {
    await create(of(aRehearsal()));
    const verdict = q('verdict');
    expect(verdict?.nextElementSibling).toBe(q('breaks'));
    expect(q('breaks')?.textContent?.trim()).toMatch(/^seen_on is no longer/);
    // Nothing on record: then what would break, in the same place.
    TestBed.resetTestingModule();
    const note = aColumn('note', { class: 'national_id' });
    note.now = { ...note.now, jsonType: 'text' };
    await create(
      of(
        aRehearsal([
          aCaller({
            verdict: 'not_known',
            kinds: null,
            columns: [note],
            notKnown: [{ code: 'no_log', calls: null, kinds: null }],
          }),
        ])
      )
    );
    expect(q('program-risk')?.textContent).toContain(
      'If it looks something up by note, it finds nothing.'
    );
  });

  it('keeps the name of an app apart from what it does', async () => {
    const unchanged = [{ name: 'Portal', because: 'same_role' }];
    await create(of(aRehearsal([aCaller()], { unchanged } as never)));
    expect(q('as-today')?.querySelector('h3')?.textContent).toContain(
      'Portal goes on as today'
    );
  });

  it('says the code that this server refuses a call with', async () => {
    const [caller] = aRehearsal().callers;
    const recorded = [
      { ...caller.recorded[0], status: 'changes', codes: ['not_allowed'] },
    ] as typeof caller.recorded;
    for (const [setting, code] of [
      ['classic', '401'],
      ['standard', '403'],
    ] as const) {
      codes = setting;
      await create(of(aRehearsal([aCaller({ recorded })])));
      const { componentInstance } = fixture.debugElement.children[0];
      expect(componentInstance.statusOf(recorded[0])).toBe(code);
      TestBed.resetTestingModule();
    }
    codes = 'classic';
  });

  it('lists the calls of a key that ends only on request', async () => {
    const recorded = [
      {
        ...aRehearsal().callers[0].recorded[0],
        verb: 'GET',
        service: 'crm',
        table: 'visits',
        calls: 5,
        status: 'changes' as const,
        codes: ['key_stopped'],
      },
    ] as Rehearsal['callers'][number]['recorded'];
    const why = [
      { code: 'key_stopped', calls: 5 },
    ] as Rehearsal['callers'][number]['why'];
    await create(of(aRehearsal([aCaller({ why, recorded, columns: [] })])));
    expect(text()).toContain('Web stops');
    expect(q('program-kinds')).toBeNull();
    q('program-calls')?.click();
    await settle();
    expect(q('program-kinds')?.textContent).toContain('403');
  });

  it('asks once for the same change', async () => {
    await create(of(aRehearsal()));
    fixture.componentInstance.change = { stop: [4] };
    await settle();
    expect(rehearse).toHaveBeenCalledTimes(1);
    fixture.componentInstance.change = { stop: [5] };
    await settle();
    expect(rehearse).toHaveBeenCalledTimes(2);
  });
});
