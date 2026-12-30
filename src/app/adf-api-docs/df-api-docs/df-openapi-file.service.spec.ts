import { DfPaidReadsService } from 'src/app/shared/live/paid-reads.service';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { DfPersonalColumnsService } from 'src/app/shared/access/df-personal-columns.service';
import { DfServerAddressService } from 'src/app/shared/access/df-server-address.service';
import { saveRawAsFile } from 'src/app/shared/utilities/file';
import {
  DfOpenApiFileService,
  NO_COLUMNS,
  OpenApiFile,
} from './df-openapi-file.service';

jest.mock('src/app/shared/utilities/file', () => ({
  saveRawAsFile: jest.fn(),
}));

const FILE = {
  service: 'claims',
  withTables: true,
  who: { key: 4 },
  key: {
    name: 'Portal',
    rows: [
      {
        service: 'claims',
        component: '_table/Goods In/*',
        verbMask: 1,
        requestorMask: 1,
      },
    ],
  },
} as OpenApiFile;
const DOC = {
  info: { title: 'Claims', version: '2.0', group: 'Database' },
  servers: [{ url: '/api/v2/claims' }],
  paths: {
    '/_table/Goods In': {
      get: {
        responses: { 200: { $ref: '#/components/responses/RecordsResponse' } },
      },
    },
    '/_table/members': { get: {} },
  },
  components: {
    responses: { RecordsResponse: {} },
    schemas: { RecordsResponse: { properties: {} } },
  },
};

describe('the OpenAPI file of a key', () => {
  let http: HttpTestingController;
  let given: jest.Mock;
  const saved = saveRawAsFile as unknown as jest.Mock;
  const save = (withoutColumns = false) => {
    const said = { next: jest.fn(), error: jest.fn() };
    TestBed.inject(DfOpenApiFileService)
      .save(FILE, undefined, withoutColumns)
      .subscribe(said);
    http.expectOne(r => r.url.includes('/api_docs/claims')).flush(DOC);
    return said;
  };
  const columns = () =>
    http.expectOne(r => r.url.includes('claims/_schema?ids=Goods%20In'));

  beforeEach(() => {
    saved.mockReset();
    given = jest.fn(() =>
      of(
        new Map([
          [
            'claims',
            {
              masked: [{ table: 'Goods In', name: 'supplier', format: null }],
              real: [],
            },
          ],
        ])
      )
    );
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        { provide: DfPersonalColumnsService, useValue: { given } },
        {
          provide: DfServerAddressService,
          useValue: {
            load: () => of(null),
            origin: () => 'https://api.test',
            onlyHere: () => false,
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    TestBed.inject(DfPaidReadsService).agree('claims');
  });

  it('has its table only, with the columns and the address of others', () => {
    const { next } = save();
    columns().flush({
      resource: [
        {
          name: 'Goods In',
          field: [
            { name: 'supplier', type: 'string' },
            { name: 'at', type: 'timestamp' },
          ],
        },
      ],
    });
    expect(next).toHaveBeenCalledWith('claims-openapi-Portal.json');
    expect(given).toHaveBeenCalledWith({ key: 4 }, FILE.key?.rows);
    const file = saved.mock.calls[0][0];
    expect(file).toContain('https://api.test/api/v2/claims');
    expect(file).toContain('supplier');
    expect(Object.keys(JSON.parse(file).paths)).toEqual(['/_table/Goods%20In']);
  });

  it('is not saved when its columns could not be read', fakeAsync(() => {
    const { error } = save();
    columns().flush(null, { status: 500, statusText: 'x' });
    tick(1000);
    columns().flush(null, { status: 500, statusText: 'x' });
    expect(error.mock.calls[0][0].message).toBe(NO_COLUMNS);
    expect(saved).not.toHaveBeenCalled();
  }));

  it('is not saved when it is not known what comes masked', () => {
    given.mockReturnValue(throwError(() => new Error('off')));
    const { error } = save();
    http.match(() => true);
    expect(error.mock.calls[0][0].message).toBe(NO_COLUMNS);
    expect(saved).not.toHaveBeenCalled();
  });

  it('goes without columns when somebody says so', () => {
    const { next } = save(true);
    expect(next).toHaveBeenCalled();
    expect(given).not.toHaveBeenCalled();
  });
});
