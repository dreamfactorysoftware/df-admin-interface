import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { caseInterceptor } from 'src/app/shared/interceptors/case.interceptor';
import { TableOpenApiResponse } from '../types';
import { DfSchemaContractsService } from './df-schema-contracts.service';

describe('DfSchemaContractsService', () => {
  it('keeps column names in a schema as the database spells them', () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([caseInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    let result: TableOpenApiResponse | undefined;
    TestBed.inject(DfSchemaContractsService)
      .getTableOpenApi('db', 'loan')
      .subscribe(response => (result = response));
    TestBed.inject(HttpTestingController)
      .expectOne(req => req.url.endsWith('/db/tables/loan/openapi'))
      .flush({
        schema_name: 'Loan',
        snapshot_version: 2,
        schema: { properties: { borrower_id: { type: 'integer' } } },
      });

    expect(result?.schemaName).toBe('Loan');
    expect(result?.snapshotVersion).toBe(2);
    expect(result?.schema).toEqual({
      properties: { borrower_id: { type: 'integer' } },
    });
  });
});
