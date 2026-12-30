import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { DfSnackbarService } from '../shared/services/df-snackbar.service';
import { DfCompareLinkService, tableToCompare } from './compare-link.service';
import { column } from './dm-testing';
import { PersonalColumn } from './masking-impact';

const col = (id: string, tier: 'restricted' | 'identity') =>
  ({ ...column({ id, tier }), serviceLabel: 'CRM' }) as PersonalColumn;

describe('link to the comparison', () => {
  it('opens the page of the API on that table', () => {
    const router = { navigate: jest.fn() };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Router, useValue: router },
        { provide: DfSnackbarService, useValue: { openError: jest.fn() } },
      ],
    });
    const link = TestBed.inject(DfCompareLinkService);
    link.open('crm', 'members', 'ssn');
    // The comparison starts with the column it was opened from.
    expect(link.columnOf('crm', 'members')).toBe('ssn');
    expect(link.columnOf('crm', 'visits')).toBeUndefined();
    TestBed.inject(HttpTestingController)
      .expectOne(r => r.url.endsWith('/system/service'))
      .flush({ resource: [{ id: 7, name: 'crm' }] });
    expect(router.navigate).toHaveBeenCalledWith(
      ['/', 'api-connections', 'api-types', 'database', 7],
      { queryParams: { compare: 'members' } }
    );
  });

  it('takes the strictest kind of data that a key can read', () => {
    const a = col('crm.a.email', 'identity');
    const b = col('crm.b.ssn', 'restricted');
    expect(tableToCompare([a, b], [])).toBe(b);
    expect(tableToCompare([a, b], [b])).toBe(a);
    expect(tableToCompare([b], [b])).toBe(b);
    expect(tableToCompare([], null)).toBeNull();
  });
});
