import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA } from '@angular/material/dialog';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { Subject } from 'rxjs';
import {
  ROLE_SERVICE_TOKEN,
  SERVICES_SERVICE_TOKEN,
} from 'src/app/shared/constants/tokens';
import { DfServiceRoleScopeDialogComponent } from './df-service-role-scope-dialog.component';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const rolesEn = require('src/assets/i18n/roles/en.json');

describe('DfServiceRoleScopeDialogComponent', () => {
  it('shows the access of the role once it has loaded', async () => {
    const role = new Subject<object>();
    const services = new Subject<object>();
    TestBed.configureTestingModule({
      imports: [
        DfServiceRoleScopeDialogComponent,
        TranslocoTestingModule.forRoot({
          langs: { en: {}, 'roles/en': rolesEn },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
        }),
      ],
      providers: [
        {
          provide: MAT_DIALOG_DATA,
          useValue: { roleId: 1, verb: 'GET', serviceLabel: 'Claims' },
        },
        { provide: ROLE_SERVICE_TOKEN, useValue: { get: () => role } },
        {
          provide: SERVICES_SERVICE_TOKEN,
          useValue: { getAll: () => services },
        },
      ],
    });
    const fixture = TestBed.createComponent(DfServiceRoleScopeDialogComponent);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    const text = () => fixture.nativeElement.textContent;
    expect(text()).toContain(rolesEn.roleScope.loading);

    role.next({ id: 1, name: 'Analyst', roleServiceAccessByRoleId: [] });
    role.complete();
    services.next({ resource: [] });
    services.complete();
    fixture.detectChanges();

    expect(text()).not.toContain(rolesEn.roleScope.loading);
    expect(text()).toContain(rolesEn.roleScope.noAccess);
  });
});
