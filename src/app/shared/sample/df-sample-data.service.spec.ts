import {
  HttpClientTestingModule,
  HttpTestingController,
  TestRequest,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { DfSampleDataService } from './df-sample-data.service';
import { SAMPLE_CLAIMS, SAMPLE_MEMBERS } from './sample-data';

describe('DfSampleDataService', () => {
  let service: DfSampleDataService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    service = TestBed.inject(DfSampleDataService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  const next = (method: string, url: string): TestRequest =>
    http.expectOne(r => r.method === method && r.url === `/api/v2/${url}`);
  const names = (...list: string[]) => ({
    resource: list.map(name => ({ name })),
  });
  /** Runs up to the tables; the caller answers for them. */
  const toTables = (existing: string[] = []) => {
    next('GET', 'system/service?fields=name').flush(names(...existing));
    const made = next('POST', 'system/service?fields=id,name');
    made.flush({ resource: [{ id: 40, name: 'x' }] });
    return made.request.body.resource[0];
  };
  const fail = (request: TestRequest) =>
    request.flush(null, { status: 500, statusText: 'x' });

  it('makes the API, both tables and their rows, and has them scanned', async () => {
    const done = jest.fn();
    service.create().subscribe(done);
    expect(service.step()).toBe('api');
    expect(toTables()).toMatchObject({
      name: 'sample_claims',
      label: 'Sample claims',
      type: 'sqlite',
    });
    expect(service.step()).toBe('tables');
    next('POST', 'sample_claims/_schema').flush(names('members', 'claims'));
    const members = next('POST', 'sample_claims/_table/members');
    expect(members.request.body.resource).toBe(SAMPLE_MEMBERS);
    members.flush({ resource: [] });
    expect(service.step()).toBe('claims');
    next('POST', 'sample_claims/_table/claims').flush({ resource: [] });
    expect(service.step()).toBe('scan');
    await import('../access/df-personal-columns.service');
    await new Promise(resolve => setTimeout(resolve));
    const scan = next('POST', 'system/data_masking/scan');
    expect(scan.request.body).toEqual({
      service: 'sample_claims',
      made_up: true,
    });
    // A server that masks nothing: the sample is there all the same.
    scan.flush(null, { status: 404, statusText: 'x' });
    expect(done).toHaveBeenCalledWith({ id: 40, name: 'sample_claims' });
    expect(service.step()).toBeNull();
  });

  it('takes the next free name, and a file of its own', () => {
    service.create().subscribe();
    const body = toTables(['sample_claims', 'Sample_Claims_2']);
    expect(body.name).toBe('sample_claims_3');
    expect(body.label).toBe('Sample claims 3');
    expect(body.config.database).toMatch(/^sample_claims_3_\w+\.sqlite$/);
    next('POST', 'sample_claims_3/_schema');
  });

  const expectCleanUp = () => {
    fail(next('DELETE', 'sample_claims/_schema/claims'));
    next('DELETE', 'sample_claims/_schema/members').flush({});
    next('DELETE', 'system/service/40?sample_file=true').flush({});
  };

  it('removes the API again when a table did not come back', () => {
    const error = jest.fn();
    service.create().subscribe({ error });
    toTables();
    next('POST', 'sample_claims/_schema').flush(names('members'));
    expect(error).not.toHaveBeenCalled();
    expectCleanUp();
    expect(error).toHaveBeenCalledTimes(1);
    expect(service.step()).toBeNull();
  });

  it('removes the API again when the rows are refused', () => {
    const error = jest.fn();
    service.create().subscribe({ error });
    toTables();
    next('POST', 'sample_claims/_schema').flush(names('members', 'claims'));
    fail(next('POST', 'sample_claims/_table/members'));
    expectCleanUp();
    expect(error.mock.calls[0][0].status).toBe(500);
  });

  it('goes on when the page is left, and starts once', () => {
    service.create().subscribe().unsubscribe();
    service.create().subscribe();
    toTables();
    next('POST', 'sample_claims/_schema');
  });

  it('uses invented people only', () => {
    expect(SAMPLE_MEMBERS).toHaveLength(15);
    expect(SAMPLE_CLAIMS).toHaveLength(25);
    for (const member of SAMPLE_MEMBERS) {
      expect(member['email']).toMatch(/@example\.com$/);
      expect(member['ssn']).toMatch(/^9\d\d-\d\d-\d{4}$/);
    }
    const ids = SAMPLE_MEMBERS.map(m => m['id']);
    expect(SAMPLE_CLAIMS.every(c => ids.includes(c['member_id']))).toBe(true);
  });
});
