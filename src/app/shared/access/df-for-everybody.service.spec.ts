import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of, throwError } from 'rxjs';
import { DfRehearsalService } from '../rehearsal/df-rehearsal.service';
import { DfRealValuesService } from './df-real-values.service';
import { DfForEverybodyService } from './df-for-everybody.service';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const en = require('../../../assets/i18n/en.json');
const COLUMN = { service: 'shop', table: 'claims', column: 'born' };

describe('a decision for everybody', () => {
  const rehearse = jest.fn();
  const open = jest.fn();
  let gets = 'masked';
  const ask = () => {
    const done = jest.fn();
    TestBed.inject(DfForEverybodyService).mayClear([COLUMN]).subscribe(done);
    return done.mock.calls[0][0];
  };
  const said = (now: string) => ({
    callers: [{ kind: 'key', id: '2', calls: 1200 }],
    callsDays: 30,
    canRead: {
      columns: [
        {
          ...COLUMN,
          callers: [{ kind: 'key', id: '2', name: 'Batch', now, then: 'real' }],
          more: 0,
        },
      ],
      more: 0,
    },
  });

  beforeEach(() => {
    rehearse.mockReset();
    open.mockReset().mockReturnValue({ afterClosed: () => of(undefined) });
    TestBed.configureTestingModule({
      imports: [
        TranslocoTestingModule.forRoot({
          langs: { en },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        { provide: DfRehearsalService, useValue: { rehearse } },
        { provide: MatDialog, useValue: { open } },
        {
          provide: DfRealValuesService,
          useValue: {
            read: () =>
              of({
                callers: [
                  {
                    reads: [
                      {
                        service: 'shop',
                        table: 'claims',
                        columns: [{ name: 'born', gets }],
                      },
                    ],
                  },
                ],
              }),
          },
        },
      ],
    });
  });

  it('names who gets more, with the calls, and stops without a yes', () => {
    rehearse.mockReturnValue(of(said('masked')));
    expect(ask()).toBe(false);
    expect(rehearse).toHaveBeenCalledWith({
      columns: [{ ...COLUMN, class: null }],
    });
    expect(open.mock.calls[0][1].data.params.who).toBe(
      'Batch gets claims.born as stored, 1,200 calls in 30 days.'
    );
  });

  it('asks nothing where nobody gets more, or nobody can say', () => {
    rehearse.mockReturnValue(of(said('real')));
    expect(ask()).toBe(true);
    rehearse.mockReturnValue(of(null));
    expect(ask()).toBe(true);
    rehearse.mockReturnValue(throwError(() => new Error('no')));
    expect(ask()).toBe(true);
    expect(open).not.toHaveBeenCalled();
  });

  it('names who can read a text that was held, once it is personal', () => {
    const personal = () => {
      const done = jest.fn();
      TestBed.inject(DfForEverybodyService)
        .may([{ ...COLUMN, class: 'free_text_pii' }])
        .subscribe(done);
      return done.mock.calls[0][0];
    };
    const answer = said('masked');
    Object.assign(answer.canRead.columns[0].callers[0], {
      then: 'masked',
      opens: true,
    });
    const [reader] = answer.canRead.columns[0].callers;
    answer.canRead.columns[0].callers.push({ ...reader, id: '3', name: 'Web' });
    rehearse.mockReturnValue(of(answer));
    gets = 'masked';
    expect(personal()).toBe(true);
    expect(rehearse).not.toHaveBeenCalled();
    gets = 'held';
    expect(personal()).toBe(false);
    expect(open.mock.calls[0][1].data).toMatchObject({
      params: {
        who: 'Batch and Web can read claims.born, held back so far. Names in it stay readable.',
      },
      confirm: 'giveAccess.everybody.personal',
    });
  });
});
