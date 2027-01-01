import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { McpServerApiService } from './mcp-server-api.service';
import { McpEditorStore, McpServiceType } from './mcp-store';

describe('McpServerApiService', () => {
  let service: McpServerApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    service = TestBed.inject(McpServerApiService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  const asked = () => {
    const answers: boolean[] = [];
    service.knowsDraftsOnly().subscribe(knows => answers.push(knows));
    return {
      answers,
      call: http.expectOne(({ url }) =>
        url.endsWith('/system/service_type/system_mcp')
      ),
    };
  };

  it('finds the setting among those of the type', () => {
    const { answers, call } = asked();
    call.flush({
      configSchema: [{ name: 'lazy_mode' }, { name: 'drafts_only' }],
    });
    expect(answers).toEqual([true]);
  });

  it('takes a type without it, and one that is not there, for a no', () => {
    const one = asked();
    one.call.flush({ configSchema: [{ name: 'lazy_mode' }] });
    const other = asked();
    other.call.flush({}, { status: 404, statusText: 'Not Found' });
    expect([...one.answers, ...other.answers]).toEqual([false, false]);
  });

  const store = (type: McpServiceType, config: Record<string, unknown>) => {
    const made = new McpEditorStore();
    made.init(
      {
        id: 3,
        name: 'admin_mcp',
        label: '',
        description: '',
        isActive: true,
        type,
        raw: {},
      },
      config
    );
    return made;
  };

  it('asks for the tools of a System API server as they stand on screen', () => {
    const tools = [{ name: 'list_users', description: 'Lists users.' }];
    let answer: unknown;
    service
      .toolDetails(
        store('system_mcp', {
          disabledTools: ['delete_user'],
          draftsOnly: false,
        })
      )
      .subscribe(found => (answer = found));
    const call = http.expectOne(
      ({ url }) => url === '/_internal/ai/mcp-catalog'
    );
    const { params } = call.request;
    expect(
      Object.fromEntries(params.keys().map(key => [key, params.get(key)]))
    ).toMatchObject({
      service: 'admin_mcp',
      disabled_tools: 'delete_user',
      drafts_only: 'false',
    });
    call.flush({ tools });
    expect(answer).toEqual(tools);
  });

  it('gives no instructions where the server does not say them', () => {
    const answers: unknown[] = [];
    const ask = () => {
      service
        .instructions(store('mcp', { standardInstructions: true }))
        .subscribe(told => answers.push(told));
      return http.expectOne('/_internal/ai/mcp-catalog');
    };
    ask().flush({ tools: [] });
    ask().flush({}, { status: 503, statusText: 'Service Unavailable' });
    expect(answers).toEqual([null, null]);
  });
});
