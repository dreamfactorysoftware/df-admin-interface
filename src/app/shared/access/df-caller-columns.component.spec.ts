import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { CallerColumn } from './caller-columns';
import {
  Chosen,
  DfCallerColumnsComponent,
} from './df-caller-columns.component';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const rules = require('../../../assets/i18n/rules/en.json');

const REAL = { gets: 'real', format: null, example: null } as const;
const HELD = { gets: 'held', format: 'held', example: '***' } as const;
const column = (name: string, more: Partial<CallerColumn>): CallerColumn => ({
  id: name,
  name,
  kind: null,
  undecided: false,
  why: '',
  choices: [REAL, HELD],
  gets: 'real',
  now: null,
  chosen: false,
  ...more,
});

describe('DfCallerColumnsComponent', () => {
  let fixture: ComponentFixture<DfCallerColumnsComponent>;
  let chosen: Chosen[];

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        DfCallerColumnsComponent,
        TranslocoTestingModule.forRoot({
          langs: { en: { rules } },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
    });
    fixture = TestBed.createComponent(DfCallerColumnsComponent);
    chosen = [];
    fixture.componentInstance.chosen.subscribe(one => chosen.push(one));
    fixture.componentRef.setInput('who', 'Dashboard');
    fixture.componentRef.setInput('table', 'claims');
  });
  const show = (
    columns: CallerColumn[],
    more: Record<string, unknown> = {}
  ) => {
    fixture.componentRef.setInput('columns', columns);
    for (const [name, value] of Object.entries(more)) {
      fixture.componentRef.setInput(name, value);
    }
    fixture.detectChanges();
  };
  const at = (id: string): HTMLElement | null =>
    fixture.nativeElement.querySelector(`[data-testid="${id}"]`);

  it('says of each column why it is asked, what comes, and the choice', () => {
    show([
      column('status', {}),
      column('born', {
        undecided: true,
        gets: 'held',
        why: 'looks like a date of birth',
      }),
    ]);
    const row = at('column-born') as HTMLElement;
    expect(row.textContent).toContain('looks like a date of birth');
    expect(row.textContent).toContain('undecided');
    // Nobody has chosen yet, so no choice is pressed.
    const pressed = () =>
      row.querySelector('[aria-pressed=true]')?.textContent?.trim();
    expect(pressed()).toBeUndefined();
    row.querySelector<HTMLElement>('[data-testid=gets-stored]')?.click();
    expect(chosen).toEqual([{ names: ['born'], way: 'stored' }]);
    // The plain one is counted, and there on a press.
    expect(at('column-status')).toBeNull();
    at('columns-rest')?.click();
    fixture.detectChanges();
    expect(at('column-status')).not.toBeNull();
  });

  it('decides about all undecided ones at once, or asks somebody', () => {
    const open = { undecided: true, gets: 'held' } as const;
    const asked = jest.fn();
    fixture.componentInstance.ask.subscribe(asked);
    show([column('a', open), column('b', open)], { canAsk: true });
    expect(at('columns-open')?.textContent).toContain(
      'whether a and b are personal'
    );
    at('columns-give-open')?.click();
    expect(chosen).toEqual([{ names: ['a', 'b'], way: 'stored' }]);
    at('columns-ask')?.click();
    expect(asked).toHaveBeenCalled();
    show([column('a', { ...open, chosen: true })]);
    expect(at('columns-open')).toBeNull();
  });

  it('names a few undecided columns and counts many', () => {
    const of = (...names: string[]) => {
      show(names.map(name => column(name, { undecided: true })));
      return at('columns-open')?.querySelector('p')?.textContent?.trim();
    };
    expect(of('id')).toBe(
      'Nobody has decided whether id is personal. Dashboard gets it as stored.'
    );
    expect(of('a', 'b', 'c', 'd')).toBe(
      'Nobody has decided whether 4 columns are personal. Dashboard gets them as stored.'
    );
  });

  it('gives back what keeps new rows from being added', () => {
    show([column('a', { gets: 'held' }), column('b', {})], { blocked: 1 });
    at('columns-blocked')?.querySelector('button')?.click();
    expect(chosen).toEqual([{ names: ['a'], way: 'stored' }]);
  });

  it('says what becomes of personal columns that are added later', () => {
    const covered = { role: 'r1', gets: 'covered', like: null };
    const like = { service: 'shop', table: 'claims', column: 'email' };
    const said = (later: object | null, more = {}) => {
      show([column('email', { kind: 'email' })], {
        api: 'shop',
        later,
        ...more,
      });
      return at('columns-later')?.textContent?.trim();
    };
    // A server without this rule says nothing of them.
    expect(said(null)).toBeUndefined();
    expect(said(covered)).toBe('Personal columns added later are covered too.');
    expect(said({ ...covered, gets: 'real', like })).toBe(
      'Personal columns added later arrive as stored, like email.'
    );
    expect(
      said({ ...covered, gets: 'real', like: { ...like, table: 'orders' } })
    ).toBe('Personal columns added later arrive as stored, like orders.email.');
    expect(said({ ...covered, gets: 'real' })).toBe(
      'Personal columns added later arrive as stored.'
    );
    // Said of an earlier choice: it keeps its place and is not read.
    said(covered, { laterWaits: true });
    expect(at('columns-later')?.classList).toContain('waits');
  });

  it('asks why for personal data that comes as stored from now on', () => {
    show([column('born', { kind: 'date_of_birth', now: 'covered' })]);
    expect(at('columns-why')).not.toBeNull();
    show([column('born', { kind: 'date_of_birth', now: 'real' })]);
    expect(at('columns-why')).toBeNull();
  });
});
