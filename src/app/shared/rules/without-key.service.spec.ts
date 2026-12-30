import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import * as ask from '../live/ask-as';
import { DfPaidReadsService } from '../live/paid-reads.service';
import type { RuleBook } from './rule-book';
import type { Api, Proof } from './rules.types';
import { DfWithoutKeyService } from './without-key.service';

jest.mock('../live/ask-as', () => ({ askAs: jest.fn() }));

const api = (name: string, over: Partial<Api> = {}): Api => ({
  id: 1,
  name,
  label: name,
  type: 'mysql',
  kind: 'tables',
  on: true,
  tables: 1,
  ...over,
});
const bookWith = (daily: Proof | null) =>
  ({ withoutKey: () => daily }) as unknown as RuleBook;

describe('DfWithoutKeyService', () => {
  let service: DfWithoutKeyService;
  const crm = api('crm');

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: DfPaidReadsService, useValue: { isAgreed: () => false } },
      ],
    });
    service = TestBed.inject(DfWithoutKeyService);
  });

  it('says the newest try, whoever made it', () => {
    const daily: Proof = { at: '2026-12-28T04:00:00Z', result: 'not-refused' };
    expect(service.proofOf(bookWith(null), crm)).toBeNull();
    expect(service.proofOf(bookWith(daily), crm)).toBe(daily);
    service.note('crm', 401, new Date('2026-12-28T10:00:00Z'));
    expect(service.proofOf(bookWith(daily), crm)?.result).toBe('as-said');
    service.note('crm', 200, new Date('2026-12-28T03:00:00Z'));
    expect(service.proofOf(bookWith(daily), crm)).toBe(daily);
  });

  it('takes no answer, or a broken one, for a try', () => {
    service.note('crm', 0);
    service.note('crm', 500);
    expect(service.proofOf(bookWith(null), crm)).toBeNull();
  });

  it('asks for no row, and nothing where each use costs money', () => {
    const asked = (ask.askAs as jest.Mock)
      .mockReturnValueOnce(
        throwError(() => new HttpErrorResponse({ status: 401 }))
      )
      .mockReturnValueOnce(of({ status: 200 }));
    service
      .tryAll(
        [crm, api('bill', { charged: true }), api('off', { on: false })],
        () => ['people']
      )
      .subscribe();
    // Without a key in either.
    expect(asked.mock.calls).toEqual([
      [expect.stringMatching(/\/crm\/_table$/)],
      [expect.stringMatching(/\/crm\/_table\/people\?count_only=true$/)],
    ]);
    // One of them that lets somebody in is what one has to know.
    expect(service.proofOf(bookWith(null), crm)?.result).toBe('not-refused');
  });
});
