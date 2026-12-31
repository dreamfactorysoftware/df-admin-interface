import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DfManageLimitsTableComponent } from './df-manage-limits-table.component';
import { TranslocoService } from '@ngneat/transloco';
import { createTestBedConfig } from 'src/app/shared/utilities/testbed-config';
import { mockLimitTypes, mockTableData } from './mocks/mocks';
import { of } from 'rxjs';
import {
  LIMIT_CACHE_SERVICE_TOKEN,
  LIMIT_SERVICE_TOKEN,
} from 'src/app/shared/constants/tokens';

const mockLimitService = {
  getAll: jest.fn(),
  delete: jest.fn(),
};

const mockLimitCacheService = {
  delete: jest.fn(),
};

describe('DfManageLimitsTableComponent', () => {
  let component: DfManageLimitsTableComponent;
  let fixture: ComponentFixture<DfManageLimitsTableComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule(
      createTestBedConfig(
        DfManageLimitsTableComponent,
        [
          TranslocoService,
          {
            provide: LIMIT_CACHE_SERVICE_TOKEN,
            useValue: mockLimitCacheService,
          },
          {
            provide: LIMIT_SERVICE_TOKEN,
            useValue: mockLimitService,
          },
        ],
        {
          meta: { count: 2 },
          resource: [...mockLimitTypes],
        }
      )
    );
    fixture = TestBed.createComponent(DfManageLimitsTableComponent);
    component = fixture.componentInstance;
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should refresh rows', () => {
    mockLimitCacheService.delete.mockReturnValue(of({}));
    mockLimitService.getAll.mockReturnValue(of({}));
    component.refreshRow(mockTableData[0]);
    expect(mockLimitCacheService.delete).toHaveBeenCalled();
  });

  it('should delete rows when delete button is clicked', () => {
    mockLimitService.delete.mockReturnValue(of({}));
    mockLimitService.getAll.mockReturnValue(of({}));
    component.deleteRow(mockTableData[0]);
    expect(mockLimitService.delete).toHaveBeenCalled();
  });

  it('says what a limit applies to in one column', () => {
    const [byUser, byVerb] = component.mapDataToTable([
      { ...mockLimitTypes[0], userByUserId: { name: 'Test User' } as never },
      mockLimitTypes[1],
    ]);
    expect(byUser.target).toBe('Test User');
    expect(byVerb.target).toBe('DELETE');
    const [scoped] = component.mapDataToTable([
      {
        ...mockLimitTypes[1],
        verb: 'GET',
        endpoint: '_table/orders',
        serviceByServiceId: { name: 'shop' } as never,
        limitCacheByLimitId: [],
      },
    ]);
    expect(scoped.target).toBe('GET shop/_table/orders');
    expect(scoped.limitCounter).toBe('');
  });

  it('has the number of what it applies to where the name is not known', () => {
    const target = (more: object) =>
      component.mapDataToTable([
        { ...mockLimitTypes[1], verb: null, ...more } as never,
      ])[0].target;
    expect(target({ roleId: 3, roleByRoleId: null })).toBe('#3');
    expect(target({ serviceId: 7, endpoint: '_table/orders' })).toBe(
      '#7/_table/orders'
    );
    expect(target({ roleId: 3, roleByRoleId: { name: 'Reader' } })).toBe(
      'Reader'
    );
    expect(target({})).toBe('');
  });
});
