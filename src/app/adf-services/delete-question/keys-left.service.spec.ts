import { FOR_AGENT } from 'src/app/shared/access/agent-mark';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { Caller } from 'src/app/shared/access/access.types';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { KeysLeftService, keysLeft, pagesFor } from './keys-left.service';

const row = (service: string | null, component = '*') => ({
  service,
  component,
  verbMask: 1,
  requestorMask: 3,
});
const caller = (
  keyId: number,
  name: string,
  rows = [row('claims')],
  over = {}
) => ({ keyId, name, rows, active: true, roleActive: true, ...over }) as Caller;
const SERVICES = [
  { name: 'claims', label: 'Health claims' },
  { name: 'lending', label: 'Commercial lending' },
  { name: 'files', label: null },
  { name: 'old', label: 'Switched off', isActive: false },
];

describe('pages that may go on calling', () => {
  const entry = (path: string, origin: string, enabled = true) => ({
    path,
    origin,
    enabled,
  });

  it('are those of each entry that covers the API, by address', () => {
    expect(
      pagesFor('claims', [
        entry('api/*', 'https://a.test,https://b.test'),
        entry('/api/v2/claims/*', 'https://b.test, https://c.test'),
        entry('api/v2/lending/*', 'https://d.test'),
        entry('*', '*'),
        entry('api/v2/*', 'https://off.test', false),
      ])
    ).toEqual(['https://a.test', 'https://b.test', 'https://c.test']);
  });
});

describe('keys that keep working', () => {
  it('says what each still opens', () => {
    const left = keysLeft(
      [
        caller(1, 'Portal', [row('claims'), row('lending'), row('files')]),
        caller(2, 'Only claims'),
        caller(3, 'Everything', [row(null)]),
        caller(7, 'Nearly everything', [
          row(null),
          { ...row('lending'), verbMask: 0 },
        ]),
        caller(4, 'Elsewhere', [row('lending')]),
        caller(5, 'Stopped', undefined, { active: false }),
        caller(6, 'Role off', undefined, { roleActive: false }),
      ],
      SERVICES,
      'claims'
    );
    expect(left.map(k => [k.name, k.opens, k.all])).toEqual([
      ['Portal', ['Commercial lending', 'files'], false],
      ['Only claims', [], false],
      ['Everything', ['Commercial lending', 'files'], true],
      ['Nearly everything', ['files'], false],
    ]);
  });

  it('names stopped keys last where the API goes for good', () => {
    const left = keysLeft(
      [
        caller(5, 'Stopped', undefined, { active: false }),
        caller(6, 'Role off', undefined, { roleActive: false }),
        caller(1, 'Portal'),
      ],
      SERVICES,
      'claims',
      [],
      false,
      true
    );
    expect(left.map(k => [k.name, k.off])).toEqual([
      ['Portal', undefined],
      ['Stopped', 'key'],
      ['Role off', 'role'],
    ]);
  });

  it('counts keys for the APIs of a server that lets in any key', () => {
    const keys = [caller(1, 'Portal', [row('lending')])];
    expect(keysLeft(keys, SERVICES, 'agent')).toEqual([]);
    expect(keysLeft(keys, SERVICES, 'agent', ['lending'])[0].opens).toEqual([
      'Commercial lending',
    ]);
  });
});

it('knows the key that was made for the agent', () => {
  const keys = [
    caller(1, 'Portal', [row('agent'), row('claims')]),
    caller(2, 'Assistant', [row('agent'), row('claims')], {
      description: FOR_AGENT,
    }),
    caller(3, 'Its role', [row('agent')], {
      roleDescription: 'Reads through the MCP server agent',
    }),
    caller(4, 'Everything', [row(null)], { description: FOR_AGENT }),
  ];
  const left = keysLeft(keys, SERVICES, 'agent', ['claims'], true);
  expect(left.filter(({ made }) => made).map(({ name }) => name)).toEqual([
    'Assistant',
    'Its role',
  ]);
});

describe('KeysLeftService', () => {
  it('stops what was ticked and names what still runs', () => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        { provide: DfCallersService, useValue: { all: () => of([]) } },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    let running: string[] | undefined;
    TestBed.inject(KeysLeftService)
      .stop([
        { id: 1, name: 'Portal' },
        { id: 2, name: 'Web' },
      ])
      .subscribe(names => (running = names));
    const [first, second] = http.match(r => r.method === 'PATCH');
    expect(first.request.body).toEqual({ isActive: false });
    first.flush({ id: 1, isActive: false });
    second.flush({}, { status: 403, statusText: 'x' });
    expect(running).toEqual(['Web']);
  });

  it('deletes a role once, and only when all its keys are gone', () => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        { provide: DfCallersService, useValue: { all: () => of([]) } },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const service = TestBed.inject(KeysLeftService);
    const key = (id: number) => ({
      id,
      name: `k${id}`,
      gone: { role: { id: 7, name: 'Reader', limits: [] } },
    });
    let left: string[] | undefined;
    const remove = (fails: boolean) => {
      service.stop([key(1), key(2)]).subscribe(names => (left = names));
      const [first, second] = http.match(r => r.url.includes('/app/'));
      first.flush({});
      http.expectNone(r => r.url.includes('/role/'));
      second.flush({}, fails ? { status: 500, statusText: 'x' } : undefined);
    };
    remove(false);
    http.expectOne(r => r.url.includes('/role/7')).flush({});
    expect(left).toEqual([]);
    remove(true);
    http.expectNone(r => r.url.includes('/role/'));
    expect(left).toEqual(['k2']);
  });

  it('does not pass a failed read off as no keys', () => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        {
          provide: DfCallersService,
          useValue: {
            all: () => of([caller(1, 'Portal', [], { accessKnown: false })]),
          },
        },
      ],
    });
    let keys: unknown;
    TestBed.inject(KeysLeftService)
      .of({ id: 3, name: 'claims' })
      .subscribe(found => (keys = found));
    TestBed.inject(HttpTestingController)
      .match(() => true)
      .forEach(call => call.flush({ resource: SERVICES }));
    expect(keys).toBeNull();
  });

  it('does not count the MCP server that goes empty with its API', () => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        {
          provide: DfCallersService,
          useValue: {
            all: () => of([caller(1, 'Portal', [row('claims'), row('agent')])]),
          },
        },
      ],
    });
    let keys: Array<{ opens: string[] }> | null = null;
    TestBed.inject(KeysLeftService)
      .of({ id: 3, name: 'claims' })
      .subscribe(found => (keys = found));
    const agent = { name: 'agent', label: 'Agent' };
    TestBed.inject(HttpTestingController)
      .match(() => true)
      .forEach(call =>
        call.flush({
          resource: call.request.params.has('filter')
            ? [
                // As the server does: a list with `fields` has no config.
                call.request.params.has('fields')
                  ? agent
                  : { ...agent, config: { exposedServices: ['claims'] } },
              ]
            : [...SERVICES, agent],
        })
      );
    expect(keys).toMatchObject([{ name: 'Portal', opens: [] }]);
  });
});
