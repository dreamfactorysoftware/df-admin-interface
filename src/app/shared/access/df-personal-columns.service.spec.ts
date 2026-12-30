import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { DfDataMaskingApiService } from 'src/app/adf-data-masking/data-masking-api.service';
import { of, throwError } from 'rxjs';
import {
  DfPersonalColumnsService,
  comesAsStored,
  maskedOf,
  placesOf,
  reachOf,
} from './df-personal-columns.service';
import { DfRealValuesService } from './df-real-values.service';
import { NOTHING_MASKS } from './real-values';
import type { Got } from './what-arrives';

describe('looking at single tables', () => {
  let http: HttpTestingController;
  let service: DfPersonalColumnsService;
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        { provide: DfDataMaskingApiService, useValue: {} },
        { provide: DfRealValuesService, useValue: {} },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    service = TestBed.inject(DfPersonalColumnsService);
  });
  afterEach(() => http.verify());

  const next = () => http.expectOne(r => r.url.endsWith('data_masking/scan'));
  const said = (table: string, status: string) => ({ table, status });

  it('asks again for what is left, and names what failed', () => {
    const done = jest.fn();
    service.look('crm', ['users', 'bills', 'notes']).subscribe(done);
    next().flush({
      tables: [
        said('users', 'scanned'),
        said('bills', 'left'),
        said('notes', 'failed'),
      ],
      resource: [{ table: 'users', column: 'ssn' }],
    });
    const again = next();
    expect(again.request.body).toEqual({ service: 'crm', tables: ['bills'] });
    again.flush({
      tables: [said('bills', 'known')],
      resource: [{ table: 'bills', column: 'iban' }],
    });
    expect(done).toHaveBeenCalledWith({
      columns: [
        { table: 'users', column: 'ssn' },
        { table: 'bills', column: 'iban' },
      ],
      failed: ['notes'],
    });
  });

  it('does not ask for ever', () => {
    const done = jest.fn();
    service.look('crm', ['users']).subscribe(done);
    next().flush({ tables: [said('users', 'left')], resource: [] });
    expect(done).toHaveBeenCalledWith({ columns: [], failed: ['users'] });
  });
});

describe('what comes as stored', () => {
  it('never calls a column real that waits for a decision', () => {
    expect(
      comesAsStored([
        { real: ['ssn', 'notes'], check: ['notes'] },
        { real: ['ssn', 'patient_id'], check: ['patient_id'] },
      ])
    ).toEqual({ real: ['ssn'], check: ['notes', 'patient_id'] });
  });
});

describe('what somebody gets masked', () => {
  const row = (component: string) => ({
    service: 'claims',
    component,
    verbMask: 1,
    requestorMask: 1,
  });
  const rows = [row('_table/claims/*'), row('_table/members/*')];
  const scanned = (table: string, column: string) => ({
    service: 'claims',
    table,
    column,
    verdict: 'masked',
    format: 'redact',
    tier: 'restricted',
    class: 'x',
  });
  const gets = (name: string, gets: string, format: string | null) => ({
    name,
    gets,
    format,
  });
  const caller = {
    kind: 'key',
    id: '4',
    values: 'masked',
    reads: [
      {
        service: 'claims',
        table: 'claims',
        columns: [gets('member_id', 'masked', 'number')],
      },
      {
        service: 'claims',
        table: 'members',
        columns: [
          gets('full_name', 'real', null),
          // Nothing personal by itself.
          gets('member_id', 'masked', 'number'),
        ],
      },
    ],
  };
  const values = (more = {}) => ({ present: true, callers: [caller], ...more });
  let columns: unknown[];
  let read: jest.Mock;
  let overview: jest.Mock;
  const service = () => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        {
          provide: DfDataMaskingApiService,
          useValue: {
            overview,
            tables: () => of([]),
            columns: () => of(columns),
          },
        },
        { provide: DfRealValuesService, useValue: { read } },
      ],
    });
    return TestBed.inject(DfPersonalColumnsService);
  };
  beforeEach(() => {
    columns = [
      scanned('claims', 'member_id'),
      scanned('members', 'full_name'),
      scanned('vault', 'ssn'),
    ];
    read = jest.fn(() => of(values()));
    overview = jest.fn(() => of({ features: [] }));
  });

  it('has the keys that are masked with others, and only its tables', () => {
    const done = jest.fn();
    service().given({ key: 4 }, rows).subscribe(done);
    const own = done.mock.calls[0][0].get('claims');
    expect(placesOf(own.masked)).toEqual([
      'claims.member_id',
      'members.member_id',
    ]);
    expect(own.masked[0].format).toBe('number');
    expect(placesOf(own.real)).toEqual(['members.full_name']);
  });

  it('has an example, and where the same record has the same number', () => {
    const number = {
      ...scanned('claims', 'member_id'),
      format: 'number',
      formats: [{ format: 'number', json: -593008244 }],
      key: { kind: 'foreign', ref: 'members.member_id' },
    };
    columns = [number, scanned('members', 'full_name')];
    const done = jest.fn();
    service().given({ key: 4 }, rows).subscribe(done);
    expect(maskedOf(done.mock.calls[0][0].get('claims').masked)).toEqual([
      {
        place: 'claims.member_id',
        example: -593008244,
        same: ['members.member_id'],
      },
      {
        place: 'members.member_id',
        example: -593008244,
        same: ['claims.member_id'],
      },
    ]);
  });

  it('goes by the rule for a key that is stopped', () => {
    read = jest.fn(() => of(values({ callers: [{ ...caller, reads: [] }] })));
    const done = jest.fn();
    service().given({ key: 4 }, rows).subscribe(done);
    expect(placesOf(done.mock.calls[0][0].get('claims').masked)).toEqual([
      'claims.member_id',
      'members.full_name',
    ]);
  });

  it('fails when that cannot be read, and is empty where nothing masks', () => {
    const failed = jest.fn();
    read = jest.fn(() => of(null));
    const asked = service();
    asked.given({ key: 4 }, rows).subscribe({ error: failed });
    expect(failed).toHaveBeenCalledTimes(1);
    read.mockReturnValue(of(values()));
    overview.mockReturnValue(throwError(() => new Error('off')));
    asked.given({ key: 4 }, rows).subscribe({ error: failed });
    expect(failed).toHaveBeenCalledTimes(2);
    read.mockReturnValue(of({ present: false, callers: [] }));
    const done = jest.fn();
    asked.given({ key: 4 }, rows).subscribe(done);
    expect(done.mock.calls[0][0].size).toBe(0);
  });
});

describe('what a role gets while nobody uses it', () => {
  const EVERYTHING = [
    { service: 'shop', component: '*', verbMask: 1, requestorMask: 1 },
  ];
  const map = (said: Record<string, Got>) => ({
    values: {
      ...NOTHING_MASKS,
      present: true,
      setRoles: [4],
      ofRole: () => new Map([['shop.claims', new Map(Object.entries(said))]]),
    },
    decisions: { reason: true, undo: true },
    tables: new Map([
      [
        'shop',
        new Map([
          [
            'claims',
            [
              {
                id: 'shop.claims.email',
                service: 'shop',
                table: 'claims',
                column: 'email',
                class: 'email',
                verdict: 'masked',
              } as never,
            ],
          ],
        ]),
      ],
    ]),
    labels: new Map(),
    unscanned: [],
  });

  it('is what the rules say, column by column', () => {
    const [claims] = reachOf(
      map({
        email: { way: 'covered', waits: false },
        ref: { way: 'covered', waits: true },
        plan: { way: 'nothing', waits: false, chosen: true },
        note: { way: 'stored', waits: false, open: true },
        status: { way: 'stored', waits: false },
      }),
      { role: 4 },
      EVERYTHING
    ).tables;
    expect(claims).toMatchObject({
      held: ['ref'],
      nothing: ['plan'],
      real: ['note'],
      check: ['note'],
    });
    expect(claims.columns.map(({ name }) => name)).toEqual([
      'email',
      'ref',
      'plan',
      'note',
    ]);
  });

  it('is asked of the rules only for a role', () => {
    const [claims] = reachOf(
      map({ ref: { way: 'covered', waits: true } }),
      { key: 9 },
      EVERYTHING
    ).tables;
    expect(claims).toMatchObject({ held: [], nothing: [], real: ['email'] });
  });
});
