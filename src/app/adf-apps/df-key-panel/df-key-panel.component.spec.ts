import { HttpClientTestingModule } from '@angular/common/http/testing';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of, throwError } from 'rxjs';
import { DfCopyTextsComponent } from 'src/app/shared/access/df-copy-texts.component';
import {
  ROLE_SERVICE_TOKEN,
  SERVICES_SERVICE_TOKEN,
} from 'src/app/shared/constants/tokens';
import { DfKeyPanelComponent } from './df-key-panel.component';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const apps = require('../../../assets/i18n/apps/en.json');

describe('DfKeyPanelComponent', () => {
  const claims = { id: 10, name: 'claims', type: 'pgsql', isActive: true };
  const says = (serviceId: number | null, services: object[] | null) => {
    TestBed.resetTestingModule();
    const role = {
      roleServiceAccessByRoleId:
        serviceId === null
          ? []
          : [{ serviceId, component: '*', verbMask: 1, requestorMask: 1 }],
    };
    TestBed.configureTestingModule({
      imports: [
        DfKeyPanelComponent,
        HttpClientTestingModule,
        MatSnackBarModule,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({
          langs: { en: { apps } },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        { provide: ROLE_SERVICE_TOKEN, useValue: { get: () => of(role) } },
        {
          provide: SERVICES_SERVICE_TOKEN,
          useValue: {
            getAll: () =>
              services
                ? of({ resource: services })
                : throwError(() => new Error('403')),
          },
        },
      ],
    }).overrideComponent(DfKeyPanelComponent, {
      remove: { imports: [DfCopyTextsComponent] },
      add: { schemas: [CUSTOM_ELEMENTS_SCHEMA] },
    });
    const fixture = TestBed.createComponent(DfKeyPanelComponent);
    Object.entries({ apiKey: 'k', roleId: 1, called: false }).forEach(
      ([name, value]) => fixture.componentRef.setInput(name, value)
    );
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    return {
      test: !!el.querySelector('[data-testid="api-key-test"]'),
      none: el
        .querySelector('[data-testid="api-key-no-sample"]')
        ?.textContent?.trim(),
    };
  };

  it('says why there is no sample call only once that is known', () => {
    const { noRead, unseen } = apps.key;
    expect(says(10, [claims])).toEqual({ test: true, none: undefined });
    expect(says(null, [claims])).toEqual({ test: false, none: noRead });
    expect(says(7, [claims])).toEqual({ test: false, none: unseen });
    // Not read: nothing is said, and nothing can be tried.
    expect(says(10, null)).toEqual({ test: false, none: undefined });
  });
});
