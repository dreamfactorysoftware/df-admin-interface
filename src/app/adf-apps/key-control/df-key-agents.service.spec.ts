import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { McpAgentApiService } from 'src/app/adf-mcp/mcp-agent-api.service';
import { DfAiAgentsService } from 'src/app/shared/access/df-ai-agents.service';
import { DfLastStopService } from 'src/app/shared/calls/df-last-stop.service';
import { DfKeyAgentsService } from './df-key-agents.service';

const agent = (recordId: number, extra = {}) => ({
  id: `server:${recordId}`,
  kind: 'server',
  recordId,
  name: `Agent ${recordId}`,
  server: `agent_${recordId}`,
  path: `/ai/mcp/${recordId}`,
  active: false,
  keyIds: [4],
  ...extra,
});

describe('DfKeyAgentsService', () => {
  const setActive = jest.fn();
  const all = jest.fn();
  const keysOf = jest.fn((id: number) => of(new Set(id === 1 ? [4] : [])));
  let service: DfKeyAgentsService;

  beforeEach(() => {
    setActive.mockReset().mockReturnValue(of({}));
    TestBed.configureTestingModule({
      providers: [
        { provide: DfAiAgentsService, useValue: { all } },
        { provide: DfLastStopService, useValue: { keysOf } },
        { provide: McpAgentApiService, useValue: { setActive } },
      ],
    });
    service = TestBed.inject(DfKeyAgentsService);
  });

  it('finds the stopped agents of a key, and which one press stopped', () => {
    all.mockReturnValue(
      of([
        agent(1),
        agent(2),
        agent(3, { active: true }),
        agent(5, { keyIds: [7] }),
        agent(6, { kind: 'record' }),
      ])
    );
    const found = jest.fn();
    service.stopped(4).subscribe(found);
    expect(found.mock.calls[0][0]).toMatchObject([
      { id: 1, server: 'agent_1', together: true },
      { id: 2, server: 'agent_2', together: false },
    ]);
  });

  it('names those that run and come in with a key', () => {
    all.mockReturnValue(
      of([
        agent(1),
        agent(3, { active: true }),
        agent(5, { active: true, keyIds: [7] }),
        agent(6, { active: true, kind: 'record' }),
      ])
    );
    const found = jest.fn();
    service.running(4).subscribe(found);
    expect(found).toHaveBeenCalledWith(['Agent 3']);
  });

  it('starts them, and names the one that stayed down', done => {
    const [one, two] = [1, 2].map(id => ({
      id,
      name: `Agent ${id}`,
      server: `agent_${id}`,
      path: '',
      together: true,
    }));
    setActive.mockImplementation((id: number) =>
      id === 2 ? throwError(() => new Error('down')) : of({})
    );
    service.start([one, two]).subscribe(left => {
      expect(setActive).toHaveBeenCalledWith(1, 'agent_1', true);
      expect(left).toEqual([two]);
      done();
    });
  });
});
