import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { of } from 'rxjs';
import { DfSystemConfigDataService } from '../services/df-system-config-data.service';
import { DfPaidReadsService } from './paid-reads.service';

const setUp = (yes?: boolean, chargedRows = false) => {
  const open = jest.fn(() => ({ afterClosed: () => of(yes) }));
  TestBed.configureTestingModule({
    imports: [HttpClientTestingModule],
    providers: [
      { provide: MatDialog, useValue: { open } },
      {
        provide: DfSystemConfigDataService,
        useValue: { environment: { platform: { rules: { chargedRows } } } },
      },
    ],
  });
  return {
    open,
    paid: TestBed.inject(DfPaidReadsService),
    http: TestBed.inject(HttpTestingController),
  };
};
const SERVICES = {
  resource: [
    { name: 'warehouse', label: 'Warehouse', type: 'snowflake' },
    { name: 'shop', label: 'Shop', type: 'mysql' },
  ],
};
/** The dialog is loaded when it is needed. */
const loaded = () => new Promise(resolve => setTimeout(resolve, 50));

describe('DfPaidReadsService', () => {
  it('holds for the one API that somebody agreed to', () => {
    const { paid } = setUp();
    expect(paid.isAgreed('sales')).toBe(false);
    paid.agree('sales');
    expect(paid.isAgreed('sales')).toBe(true);
    expect(paid.isAgreed('archive')).toBe(false);
  });

  it('asks once for an API that costs, and never for another', async () => {
    const { paid, http, open } = setUp(true);
    const said: boolean[] = [];
    paid.ask(['shop']).subscribe(may => said.push(may));
    http.expectOne(({ url }) => url.endsWith('/service')).flush(SERVICES);
    expect(said).toEqual([true]);
    expect(open).not.toHaveBeenCalled();

    paid.ask(['warehouse']).subscribe(may => said.push(may));
    paid.ask(['warehouse']).subscribe(may => said.push(may));
    await loaded();
    expect(open).toHaveBeenCalledTimes(1);
    expect(said).toEqual([true, true, true]);

    paid.ask(['warehouse']).subscribe(may => said.push(may));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('takes a no for this time only', async () => {
    const { paid, http, open } = setUp(undefined);
    const said: boolean[] = [];
    paid.ask(['warehouse']).subscribe(may => said.push(may));
    http.expectOne(({ url }) => url.endsWith('/service')).flush(SERVICES);
    await loaded();
    paid.ask(['warehouse']).subscribe(may => said.push(may));
    await loaded();
    expect(said).toEqual([false, false]);
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('takes an API nobody knows for one that costs', () => {
    const { paid, http } = setUp();
    let names: string[] = [];
    paid
      .waiting(['shop', 'other'])
      .subscribe(all => (names = all.map(({ name }) => name)));
    http.expectOne(({ url }) => url.endsWith('/service')).flush(SERVICES);
    expect(names).toEqual(['other']);
  });

  it('asks the server where it has a list of its own', () => {
    const { paid, http } = setUp(true, true);
    let names: string[] = [];
    paid.waiting().subscribe(all => (names = all.map(({ label }) => label)));
    http
      .expectOne(({ url }) => url.endsWith('/charged_rows'))
      .flush({ resource: [{ service: 'shop', label: 'Shop' }] });
    expect(names).toEqual(['Shop']);
  });
});
