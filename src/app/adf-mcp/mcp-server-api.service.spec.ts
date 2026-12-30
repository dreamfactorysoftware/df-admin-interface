import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { McpServerApiService } from './mcp-server-api.service';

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
});
