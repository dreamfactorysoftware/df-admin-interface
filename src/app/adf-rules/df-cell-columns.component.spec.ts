import {
  ComponentFixture,
  TestBed,
  fakeAsync,
  tick,
} from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of, throwError } from 'rxjs';
import { DfUndoToastService } from '../shared/components/df-undo-toast/df-undo-toast.component';
import {
  CallerColumnsService,
  Kept,
  Looked,
} from '../shared/rules/caller-columns.service';
import { DfSnackbarService } from '../shared/services/df-snackbar.service';
import { DfCellColumnsComponent } from './df-cell-columns.component';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const rules = require('../../assets/i18n/rules/en.json');

const PLACE = {
  role: 4,
  service: 'shop',
  table: 'claims',
  callers: ['key:9'],
  ai: false,
};
const looked = (more: Partial<Looked> = {}): Looked => ({
  seen: 'one',
  columns: [
    {
      role: 'r1',
      service: 'shop',
      table: 'claims',
      column: 'born',
      id: 'shop.claims.born',
      class: 'date_of_birth',
      undecided: false,
      why: null,
      now: 'covered',
      gets: 'covered',
      decided: false,
      choices: [
        { gets: 'real', format: null, example: null },
        { gets: 'covered', format: 'token', example: 'x' },
      ],
    },
  ],
  more: 0,
  others: [],
  blocked: null,
  later: null,
  needsMore: false,
  ...more,
});

describe('the columns of an opened cell', () => {
  let fixture: ComponentFixture<DfCellColumnsComponent>;
  const service = {
    read: jest.fn(),
    look: jest.fn(),
    save: jest.fn(),
    takeBack: jest.fn(() => of(null)),
    keep: jest.fn(),
    leftAt: jest.fn((): Kept | null => null),
  };
  const undo = { open: jest.fn() };

  beforeEach(fakeAsync(() => {
    jest.clearAllMocks();
    service.read.mockReturnValue(
      of({ known: [], also: new Map(), looked: looked() })
    );
    service.look.mockReturnValue(of(looked({ seen: 'two' })));
    service.save.mockReturnValue(of('change'));
    TestBed.configureTestingModule({
      imports: [
        DfCellColumnsComponent,
        RouterTestingModule,
        TranslocoTestingModule.forRoot({
          langs: { en: { rules } },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        { provide: CallerColumnsService, useValue: service },
        { provide: DfUndoToastService, useValue: undo },
        { provide: DfSnackbarService, useValue: {} },
      ],
    });
    fixture = TestBed.createComponent(DfCellColumnsComponent);
    fixture.componentRef.setInput('who', 'Dashboard');
    fixture.componentRef.setInput('place', PLACE);
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
  }));
  const at = (id: string): HTMLElement | null =>
    fixture.nativeElement.querySelector(`[data-testid="${id}"]`);
  const give = (way = 'stored') => {
    at(`gets-${way}`)?.click();
    tick(1_000);
    fixture.detectChanges();
  };
  const say = (why: string) => {
    const box = at('columns-why') as HTMLInputElement;
    box.value = why;
    box.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };

  it('saves nothing before a reason, and can take it back', fakeAsync(() => {
    expect(at('columns-save')).toBeNull();
    give();
    at('columns-save')?.click();
    expect(service.save).not.toHaveBeenCalled();
    expect(at('columns-no-reason')).not.toBeNull();
    say('Letters');
    tick(1_000);
    at('columns-save')?.click();
    expect(service.save).toHaveBeenCalledWith(
      PLACE,
      [{ column: 'born', gets: 'real', why: 'Letters' }],
      'two'
    );
    undo.open.mock.calls[0][2]();
    expect(service.takeBack).toHaveBeenCalledWith('change');
  }));

  it('says that nobody else is hit only where the server knows it', fakeAsync(() => {
    give();
    expect(at('columns-others')?.textContent).toContain('Nobody else');
    service.look.mockReturnValue(of(looked({ others: null })));
    give('covered');
    expect(at('columns-others')?.textContent).not.toContain('Nobody else');
    service.look.mockReturnValue(
      of(
        looked({
          others: [
            {
              caller: 'key:5',
              name: 'Batch',
              tables: [],
              columns: [
                {
                  service: 'shop',
                  table: 'claims',
                  column: 'born',
                  was: 'covered',
                  is: 'real',
                },
              ],
            },
          ],
        })
      )
    );
    give();
    expect(at('columns-others')?.textContent).toContain('Batch: born');
  }));

  it('says what becomes of later columns, as soon as the server has answered the choice', fakeAsync(() => {
    const later = (gets: 'covered' | 'real') => ({
      role: 'r1',
      gets,
      like:
        gets === 'real'
          ? { service: 'shop', table: 'claims', column: 'born' }
          : null,
    });
    const said = () => at('columns-later');
    expect(said()).toBeNull();
    service.look.mockReturnValue(of(looked({ later: later('real') })));
    give();
    expect(said()?.textContent?.trim()).toBe(
      'Personal columns added later arrive as stored, like born.'
    );
    service.look.mockReturnValue(of(looked({ later: later('covered') })));
    at('gets-covered')?.click();
    fixture.detectChanges();
    // Not the answer to this choice.
    expect(said()?.classList).toContain('waits');
    tick(1_000);
    fixture.detectChanges();
    expect(said()?.classList).not.toContain('waits');
    expect(said()?.textContent?.trim()).toBe(
      'Personal columns added later are covered too.'
    );
  }));

  it('keeps what was chosen when it is closed by something else', fakeAsync(() => {
    give();
    fixture.destroy();
    const [[place, kept]] = service.keep.mock.calls;
    expect(place).toBe(PLACE);
    expect([...kept.ways]).toEqual([['shop.claims.born', 'stored']]);

    // Coming back to it.
    service.keep.mockClear();
    service.leftAt.mockReturnValueOnce(kept);
    const again = TestBed.createComponent(DfCellColumnsComponent);
    again.componentRef.setInput('who', 'Dashboard');
    again.componentRef.setInput('place', PLACE);
    again.detectChanges();
    tick(1_000);
    again.detectChanges();
    const box = again.nativeElement as HTMLElement;
    expect(box.querySelector('[data-testid=columns-save]')).not.toBeNull();
    // Left as it is on purpose, nothing is kept.
    box.querySelector<HTMLElement>('[data-testid=columns-cancel]')?.click();
    again.destroy();
    expect(service.keep.mock.calls).toEqual([[PLACE, null]]);
  }));

  it('answers for an id in all tables with one choice', fakeAsync(() => {
    const place = {
      ...PLACE,
      also: [{ service: 'shop', table: 'visits' }],
    };
    const [born] = looked().columns;
    const id = (table: string) => ({
      ...born,
      table,
      column: 'member_id',
      id: `shop.${table}.member_id`,
      class: null,
      undecided: true,
      now: 'held' as const,
      gets: 'held' as const,
      choices: [
        { gets: 'real' as const, format: null, example: null },
        { gets: 'held' as const, format: 'number', example: '-48213' },
      ],
      nothing: {
        gets: 'format:nothing' as const,
        format: 'number',
        example: '-48213',
      },
    });
    service.read.mockReturnValue(
      of({
        known: [],
        also: new Map(),
        looked: looked({ columns: [id('claims'), id('visits')] }),
      })
    );
    const both = TestBed.createComponent(DfCellColumnsComponent);
    both.componentRef.setInput('who', 'Dashboard');
    both.componentRef.setInput('place', place);
    both.detectChanges();
    tick();
    both.detectChanges();
    const box = both.nativeElement as HTMLElement;
    expect(box.querySelectorAll('[data-testid=column-member_id]')).toHaveLength(
      1
    );
    expect(
      box.querySelector('[data-testid=column-tables]')?.textContent
    ).toContain('claims and visits');
    box.querySelector<HTMLElement>('[data-testid=gets-covered]')?.click();
    tick(1_000);
    both.detectChanges();
    box.querySelector<HTMLElement>('[data-testid=columns-save]')?.click();
    expect(service.save).toHaveBeenCalledWith(
      place,
      [
        { column: 'member_id', gets: 'format:nothing' },
        {
          service: 'shop',
          table: 'visits',
          column: 'member_id',
          gets: 'format:nothing',
        },
      ],
      'two'
    );
  }));

  it('reads again when somebody changed something meanwhile', fakeAsync(() => {
    give();
    say('Letters');
    tick(1_000);
    service.save.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status: 409 }))
    );
    at('columns-save')?.click();
    tick(1_000);
    fixture.detectChanges();
    expect(service.read).toHaveBeenCalledTimes(2);
    // What was chosen is still there.
    expect(at('columns-save')).not.toBeNull();
  }));
});
