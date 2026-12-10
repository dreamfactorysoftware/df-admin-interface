import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { DfSearchService } from './df-search.service';
import { DfUserDataService } from './df-user-data.service';
import {
  ADMIN_SERVICE_TOKEN,
  APP_SERVICE_TOKEN,
  EMAIL_TEMPLATES_SERVICE_TOKEN,
  EVENT_SCRIPT_SERVICE_TOKEN,
  LIMIT_SERVICE_TOKEN,
  ROLE_SERVICE_TOKEN,
  SERVICES_SERVICE_TOKEN,
  SERVICE_TYPE_SERVICE_TOKEN,
  USER_SERVICE_TOKEN,
} from '../constants/tokens';
import { DfPaywallService } from './df-paywall.service';

describe('DfSearchService admin results', () => {
  const crud = () => ({ getAll: jest.fn(() => of({ resource: [] })) });
  let admins: ReturnType<typeof crud>;
  let userData: unknown;

  beforeEach(() => {
    admins = crud();
    const others = [
      USER_SERVICE_TOKEN,
      SERVICES_SERVICE_TOKEN,
      SERVICE_TYPE_SERVICE_TOKEN,
      ROLE_SERVICE_TOKEN,
      APP_SERVICE_TOKEN,
      EVENT_SCRIPT_SERVICE_TOKEN,
      LIMIT_SERVICE_TOKEN,
      EMAIL_TEMPLATES_SERVICE_TOKEN,
    ].map(provide => ({ provide, useValue: crud() }));
    TestBed.configureTestingModule({
      providers: [
        { provide: ADMIN_SERVICE_TOKEN, useValue: admins },
        ...others,
        {
          provide: DfUserDataService,
          useValue: {
            get userData() {
              return userData;
            },
          },
        },
        {
          provide: DfPaywallService,
          useValue: { activatePaywall: () => of(false) },
        },
      ],
    });
  });

  const search = () => TestBed.inject(DfSearchService).search('zz').subscribe();

  it('searches admins for an admin who can manage them', () => {
    userData = { isSysAdmin: true, isRootAdmin: true };
    search();
    expect(admins.getAll).toHaveBeenCalledTimes(1);
  });

  it('skips admins for a viewer, whose hits would lead to pages they cannot open', () => {
    userData = { isSysAdmin: true, isRootAdmin: false };
    search();
    expect(admins.getAll).not.toHaveBeenCalled();
  });
});
