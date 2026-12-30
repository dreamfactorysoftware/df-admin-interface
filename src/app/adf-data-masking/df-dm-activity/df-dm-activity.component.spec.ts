import { provideRealValues } from 'src/app/shared/access/real-values.fixture';
import { TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { of } from 'rxjs';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { DataMaskingStore } from '../data-masking.store';
import { DfDataMaskingApiService } from '../data-masking-api.service';
import { dmTransloco } from '../dm-testing';
import { ActivityEvent, ActivityQuery } from '../data-masking.types';
import { DfDmActivityComponent } from './df-dm-activity.component';

/**
 * A busy Preview hour: 250 "would mask" rows on top of three older blocked
 * attempts. The server filters by kind and pages (ActivityHandler).
 */
function server(): ActivityEvent[] {
  const out: ActivityEvent[] = [];
  let id = 1;
  const t0 = Date.parse('2026-10-29T00:00:00Z');
  for (let i = 0; i < 3; i++) {
    out.push({
      id: id++,
      at: new Date(t0 + i * 1000).toISOString(),
      actor: 'MCP: crm_mcp',
      kind: 'blocked',
      text: 'Blocked an attempt to change the masking mode',
    });
  }
  for (let i = 0; i < 250; i++) {
    out.push({
      id: id++,
      at: new Date(t0 + 60_000 + i * 1000).toISOString(),
      actor: 'mobile-app',
      kind: 'preview',
      text: 'Would mask 3 columns',
      target: `sports.t${i}`,
    });
  }
  return out;
}

function serve(q: ActivityQuery = {}) {
  const all = server()
    .filter(e => !q.kinds?.length || q.kinds.includes(e.kind))
    .filter(e => !q.before || e.id < q.before)
    .sort((a, b) => b.id - a.id);
  const limit = q.limit ?? 200;
  return { events: all.slice(0, limit), hasMore: all.length > limit };
}

describe('DfDmActivityComponent', () => {
  let api: { activity: jest.Mock; undoActivity: jest.Mock };

  function create(events?: ActivityEvent[]) {
    api = {
      undoActivity: jest.fn(() => of({})),
      activity: jest.fn((q: ActivityQuery) =>
        of(events ? { events, hasMore: false } : serve(q))
      ),
    };
    TestBed.configureTestingModule({
      imports: [DfDmActivityComponent, NoopAnimationsModule, dmTransloco()],
      providers: [
        provideRealValues(),
        DataMaskingStore,
        { provide: DfDataMaskingApiService, useValue: api },
        {
          provide: DfSnackbarService,
          useValue: { openSnackBar: jest.fn(), openError: jest.fn() },
        },
      ],
    });
    const fixture = TestBed.createComponent(DfDmActivityComponent);
    fixture.detectChanges();
    return fixture;
  }

  it('the Blocked filter shows the blocked events the server holds', () => {
    const fixture = create();
    fixture.componentInstance.setFilter('blocked');
    fixture.detectChanges();
    const blocked = fixture.componentInstance.groups.flatMap(g => g.events);
    expect(blocked.length).toBe(3);
    expect(api.activity).toHaveBeenLastCalledWith({
      kinds: ['blocked'],
      limit: 200,
    });
  });

  it('takes back only what the server still can', () => {
    const [one] = server();
    const fixture = create([
      { ...one, id: 9, kind: 'access', undo: { possible: true } },
      { ...one, id: 8, kind: 'access', undo: { possible: false } },
      { ...one, id: 7 },
    ]);
    const store = TestBed.inject(DataMaskingStore);
    const undo = jest.spyOn(store, 'undoActivity').mockImplementation();
    const buttons = fixture.nativeElement.querySelectorAll(
      '[data-testid="dm-activity-undo"]'
    );
    expect(buttons).toHaveLength(1);
    buttons[0].click();
    fixture.detectChanges();
    const found = (id: string) =>
      fixture.nativeElement.querySelector(`[data-testid="${id}"]`);
    found('dm-activity-undo-why').value = 'wrong column';
    found('dm-activity-undo-send').click();
    expect(undo).toHaveBeenCalledWith(
      expect.objectContaining({ id: 9 }),
      'wrong column'
    );
  });

  it('All pages back with Load older', () => {
    const fixture = create();
    const el = fixture.nativeElement as HTMLElement;
    const count = () =>
      fixture.componentInstance.groups.flatMap(g => g.events).length;
    expect(count()).toBe(200);
    const older = el.querySelector(
      '[data-testid="dm-activity-older"]'
    ) as HTMLButtonElement;
    expect(older).toBeTruthy();
    older.click();
    fixture.detectChanges();
    expect(count()).toBe(253);
    expect(el.querySelector('[data-testid="dm-activity-older"]')).toBeNull();
  });

  it('a rule event reads its pattern as the rule; others keep the code target', () => {
    const at = '2026-10-29T00:00:00Z';
    const ev = (id: number, e: Partial<ActivityEvent>): ActivityEvent => ({
      id,
      at,
      actor: 'Alex Rivera',
      kind: 'rule',
      text: '',
      ...e,
    });
    const fixture = create([
      ev(4, {
        text: 'Added a value rule for National ID',
        target: '^\\d{3}-\\d{2}-\\d{4}$',
        match: 'value',
      }),
      ev(3, {
        text: 'Deleted a column name rule for National ID',
        target: '^(?:ssn|tax_id)$',
        match: 'name',
      }),
      // Logged before rule rows carried their match.
      ev(2, { text: 'Deleted a rule', target: '_email$' }),
      ev(1, {
        kind: 'decision',
        text: 'Kept masked as Username',
        target: 'crm.a.ssn',
      }),
    ]);
    const rows = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('.event .text')
    ).map(r => ({
      sentence: r
        .querySelector('df-dm-rule-sentence')
        ?.textContent?.replace(/\s+/g, ' ')
        .trim(),
      code: r.querySelector('.target')?.textContent,
    }));
    expect(rows).toEqual([
      { sentence: 'Column values look like ###-##-####', code: undefined },
      { sentence: 'Column name is ssn or tax_id', code: undefined },
      { sentence: undefined, code: '_email$' },
      { sentence: undefined, code: 'crm.a.ssn' },
    ]);
  });

  it('has one line for a press, and says who took it back', () => {
    const at = '2026-12-27T10:00:00Z';
    const press = {
      id: 8,
      at,
      actor: 'Ada',
      kind: 'access' as const,
      text: 'Masked ssn',
      entries: [{ id: 8 }, { id: 7 }],
      undo: { possible: false },
      undone: { at, actor: 'Ben', note: 'wrong column' },
    };
    const back = {
      ...press,
      id: 9,
      text: 'Took it back',
      entries: [{ id: 9 }],
      undo: { possible: true },
      undone: null,
      undoes: 7,
    };
    const el = create([back, press]).nativeElement as HTMLElement;
    expect(el.querySelectorAll('.event')).toHaveLength(1);
    expect(
      el.querySelector('[data-testid="dm-activity-undone"]')?.textContent
    ).toMatch(/Undone by Ben.*"wrong column"/s);
    expect(el.querySelector('[data-testid="dm-activity-undo"]')).toBeNull();
  });
});
