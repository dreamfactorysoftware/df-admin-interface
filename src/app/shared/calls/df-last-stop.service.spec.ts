import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of, throwError } from 'rxjs';
import { DfUserDataService } from '../services/df-user-data.service';
import { aChange } from './calls-testing';
import type { ChangeFilter, LoggedChange } from './calls.types';
import { DfCallsService } from './df-calls.service';
import { DfLastStopService } from './df-last-stop.service';

const NOW = new Date();
const switched = (
  type: string,
  recordId: number,
  on: boolean,
  extra: Partial<LoggedChange> = {}
) =>
  aChange({
    type,
    recordId,
    at: NOW,
    actorId: 1,
    actor: 'Dora',
    changes: [{ field: 'is_active', old: !on, new: on }],
    ...extra,
  });

describe('DfLastStopService', () => {
  let log: LoggedChange[] = [];
  const changes = jest.fn(({ type, recordId }: ChangeFilter) =>
    of({
      rows: log.filter(
        row => row.type === type && (recordId ?? row.recordId) === row.recordId
      ),
    })
  );
  let service: DfLastStopService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: DfCallsService, useValue: { changes } },
        { provide: DfUserDataService, useValue: { userData: { id: 1 } } },
      ],
    });
    service = TestBed.inject(DfLastStopService);
  });

  const words = (kind: 'server' | 'key' | 'record', recordId = 5) =>
    firstValueFrom(service.words({ kind, recordId }));

  it('says when, who, and how many keys went with a server', async () => {
    log = [switched('mcp', 5, false), switched('key', 4, false)];
    expect(await words('server')).toMatch(
      /^today \d\d:\d\d by you, with 1 key$/
    );
    log.push(switched('key', 7, false));
    expect(await words('server')).toMatch(/, with 2 keys$/);
    expect([...(await firstValueFrom(service.keysOf(5)))]).toEqual([4, 7]);
  });

  it('counts no key of another moment, of another person or that runs', async () => {
    log = [
      switched('mcp', 5, false),
      switched('key', 4, false, { at: new Date(NOW.getTime() - 60_000) }),
      switched('key', 6, false, { actorId: 2 }),
      switched('key', 7, true),
      switched('key', 7, false),
    ];
    expect(await words('server')).toMatch(/^today \d\d:\d\d by you$/);
  });

  it('names the other person, also for a key', async () => {
    log = [switched('key', 5, false, { actorId: 3, actor: 'Paula' })];
    expect(await words('key')).toMatch(/^today \d\d:\d\d by Paula$/);
  });

  it('claims nothing that nobody knows', async () => {
    log = [switched('mcp', 5, true)];
    expect(await words('server')).toBe('');
    expect(await words('record')).toBe('');
    changes.mockReturnValueOnce(throwError(() => new Error()) as never);
    expect(await words('server')).toBe('');
  });
});
