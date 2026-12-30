import { once, triedApart } from './report-parts';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { NEVER, Observable, defer, of, throwError } from 'rxjs';
import {
  provideRealValues,
  reads,
  realValues,
  valuesCaller,
} from 'src/app/shared/access/real-values.fixture';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { DfDataMaskingApiService } from 'src/app/adf-data-masking/data-masking-api.service';
import { DfMaskingImpactService } from 'src/app/adf-data-masking/masking-impact.service';
import { TableReadersService } from 'src/app/adf-data-explorer/services/table-readers.service';
import * as fileUtils from 'src/app/shared/utilities/file';
import { DfComplianceApiService } from './compliance-api.service';
import { ComplianceStore } from './compliance.store';
import { cpTransloco, detail, overview, summary } from './compliance-testing';

jest.mock('src/app/shared/utilities/file', () => ({
  saveRawAsFile: jest.fn(),
}));

/** Answers one after the other; the last one stays. */
const inTurn = (...answers: Array<Observable<unknown>>) => {
  let i = 0;
  return defer(() => answers[Math.min(i++, answers.length - 1)]);
};
const failed = throwError(() => ({ status: 500 }));
const LONG = 200_000;

describe('The parts of the compliance report', () => {
  const values = realValues([
    valuesCaller('person', '5:2', {
      reads: [reads('crm', 'people', { name: 'real' })],
    }),
  ]);
  const sources = {
    keys: [],
    roles: [],
    people: [],
    admins: [],
    agents: [],
    servers: [],
    values,
  };
  const facts = {
    overview: overview('preview'),
    services: [],
    all: [],
    access: null,
    values,
    impact: { columns: [] },
  };
  const whole = { reads: { real: 1 }, incomplete: [] };
  let api: Record<string, jest.Mock>;
  let readers: jest.Mock;
  let columns: jest.Mock;
  let masking: Record<string, jest.Mock>;
  let snack: { openSnackBar: jest.Mock; openError: jest.Mock };

  function open(): ComplianceStore {
    const store = TestBed.inject(ComplianceStore);
    store.load('hipaa');
    store.loadFacts();
    store.loadRecords();
    store.loadReaders();
    return store;
  }

  beforeEach(() => {
    (fileUtils.saveRawAsFile as jest.Mock).mockClear();
    api = {
      list: jest.fn(() => of([summary()])),
      get: jest.fn(() => of(detail())),
      reads: jest.fn(() => of(whole)),
      reach: jest.fn(() => of({ lastSignIn: null, keys: [] })),
      requestLog: jest.fn(() => of({ since: null, days: 90 })),
      asked: jest.fn(() => of([])),
      report: jest.fn(() => of('{"controls":[],"incomplete":[]}')),
    };
    readers = jest.fn(() => of(sources));
    columns = jest.fn(() => of(facts));
    masking = {
      overview: jest.fn(() =>
        of({ ...overview('preview'), features: ['report_reads', 'callers'] })
      ),
      activity: jest.fn(() => of({ events: [], hasMore: false })),
    };
    snack = { openSnackBar: jest.fn(), openError: jest.fn() };
    TestBed.configureTestingModule({
      imports: [cpTransloco()],
      providers: [
        provideRealValues(values),
        ComplianceStore,
        { provide: DfComplianceApiService, useValue: api },
        { provide: DfDataMaskingApiService, useValue: masking },
        { provide: DfSnackbarService, useValue: snack },
        { provide: TableReadersService, useValue: { sources: readers } },
        { provide: DfMaskingImpactService, useValue: { load: columns } },
        { provide: DfUserDataService, useValue: { userData: null } },
      ],
    });
  });

  it('is complete when every part has answered', fakeAsync(() => {
    const store = open();
    tick(LONG);
    expect(store.reportRead).toBe(true);
    expect(store.reportMissing).toEqual([]);
  }));

  it('asks once more by itself for a part that did not come', fakeAsync(() => {
    readers.mockReturnValue(inTurn(NEVER, of(sources)));
    columns.mockReturnValue(inTurn(failed, of(facts)));
    api['reads'].mockReturnValue(
      inTurn(of({ reads: null, incomplete: ['reads'] }), of(whole))
    );
    const store = open();
    tick(LONG);
    expect(store.reportMissing).toEqual([]);
    expect(store.reads).toEqual(whole.reads);
    expect(store.whoReads).not.toBeNull();
  }));

  it('one part that fails does not take the others with it', fakeAsync(() => {
    readers.mockReturnValue(NEVER);
    const store = open();
    tick(LONG);
    expect(store.reportRead).toBe(true);
    expect(store.reportMissing).toEqual(['readers']);
    expect(store.reads).toEqual(whole.reads);
  }));

  it('names what the server itself could not read, and what is there in part', fakeAsync(() => {
    api['reads'].mockReturnValue(
      of({ reads: null, incomplete: ['decisions', 'reads'] })
    );
    readers.mockReturnValue(of({ ...sources, roles: null }));
    api['reach'].mockReturnValue(failed);
    const store = open();
    tick(LONG);
    expect(store.reportMissing).toEqual([
      'readers',
      'people',
      'decisions',
      'reads',
    ]);
  }));

  it('Try again reads only what is missing', fakeAsync(() => {
    readers.mockReturnValue(failed);
    const store = open();
    tick(LONG);
    readers.mockReturnValue(of(sources));
    api['reads'].mockClear();
    store.readMissing();
    expect(store.reportMissing).toEqual([]);
    tick(LONG);
    expect(store.reportMissing).toEqual([]);
    expect(api['reads']).not.toHaveBeenCalled();
  }));

  it('waits for what the server can do before it asks for the reads', fakeAsync(() => {
    let answer!: (value: unknown) => void;
    const late = new Observable(o => {
      answer = value => {
        o.next(value);
        o.complete();
      };
    });
    masking['overview'].mockReturnValueOnce(late);
    const store = open();
    expect(store.reportRead).toBe(false);
    answer({ ...overview('preview'), features: ['report_reads'] });
    tick(LONG);
    expect(store.reads).toEqual(whole.reads);
  }));

  it('names the changes to masking when they do not come', fakeAsync(() => {
    masking['activity'].mockReturnValue(throwError(() => ({ status: 500 })));
    const store = open();
    tick(LONG);
    expect(store.reportMissing).toEqual(['activity']);
    masking['activity'].mockReturnValue(
      of({ events: [{ id: 1 }], hasMore: false })
    );
    store.readMissing();
    tick(LONG);
    expect(store.reportMissing).toEqual([]);
    expect(store.changes).toHaveLength(1);
  }));

  it('an older server without these reads misses nothing', fakeAsync(() => {
    masking['overview'].mockReturnValue(of(overview('preview')));
    api['reach'].mockReturnValue(of(null));
    const store = open();
    tick(LONG);
    expect(store.reportMissing).toEqual([]);
    expect(api['reads']).not.toHaveBeenCalled();
  }));

  it('saves no file while the server could not read a part of it', fakeAsync(() => {
    api['report'].mockReturnValue(
      of('{"controls":[],"incomplete":["readers"]}')
    );
    const store = open();
    tick(LONG);
    store.exportReport('hipaa', 'json');
    tick(LONG);
    expect(fileUtils.saveRawAsFile).not.toHaveBeenCalled();
    expect(snack.openSnackBar.mock.calls[0][0]).toContain('who can read');
    expect(store.busy).toBeNull();
  }));

  it('saves no file without the columns', fakeAsync(() => {
    columns.mockReturnValue(failed);
    const store = open();
    tick(LONG);
    store.exportReport('hipaa', 'csv');
    tick(LONG);
    expect(fileUtils.saveRawAsFile).not.toHaveBeenCalled();
  }));
});

describe('the changes of the report', () => {
  const change = (id: number, over = {}) =>
    ({ id, at: '', actor: 'Dora', kind: 'access', text: '', ...over }) as never;

  it('have one line for a change that was taken back', () => {
    const undone = { at: '', actor: 'Dora' };
    const ids = once([
      change(3, { undoes: 1 }),
      change(2, { entries: [{ id: 1 }, { id: 2 }], undone }),
      // The change itself is on no page any more.
      change(0, { undoes: -7 }),
    ]).map(({ id }) => id);
    expect(ids).toEqual([2, 0]);
  });

  it('keeps what was taken back within minutes apart from the changes', () => {
    const undone = { id: 3, at: '', actor_id: 1, actor: 'admin' };
    const { changes, tried } = triedApart([
      change(5, { undoes: 4, tried: true }),
      change(4, { undone: { ...undone, id: 5 }, tried: true }),
      change(3, { undoes: 2 }),
      change(2, { undone }),
      change(1, {}),
    ]);
    expect(changes.map(({ id }) => id)).toEqual([2, 1]);
    expect(tried.map(({ id }) => id)).toEqual([4]);
  });
});
