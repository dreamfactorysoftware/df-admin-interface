import { ComponentFixture, TestBed } from '@angular/core/testing';

import { DfSideNavComponent } from './df-side-nav.component';
import { TranslocoService, provideTransloco } from '@ngneat/transloco';
import { TranslocoHttpLoader } from 'src/transloco-loader';
import { ActivatedRoute, Router } from '@angular/router';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { of } from 'rxjs';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { ROUTES } from '../../types/routes';
import { DfUserDataService } from '../../services/df-user-data.service';
import { UserSession } from '../../types/user';
import { DfSnackbarService } from '../../services/df-snackbar.service';

describe('DfSideNavComponent', () => {
  let component: DfSideNavComponent;
  let fixture: ComponentFixture<DfSideNavComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        DfSideNavComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
        MatSnackBarModule,
      ],
      providers: [
        provideTransloco({
          config: {
            defaultLang: 'en',
            availableLangs: ['en'],
          },
          loader: TranslocoHttpLoader,
        }),
        TranslocoService,
        {
          provide: ActivatedRoute,
          useValue: {
            data: {
              pipe: () => {
                return {
                  subscribe: (fn: (value: any) => void) => fn({}),
                };
              },
            },
          },
        },
      ],
    });
    fixture = TestBed.createComponent(DfSideNavComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should return true when isActive() is called with a matching route', () => {
    const nav = { path: '/test', route: 'test' as ROUTES };
    const router = TestBed.inject(Router);
    jest.spyOn(router, 'url', 'get').mockReturnValue('/test/123');
    expect(component.isActive(nav)).toBe(true);
  });

  it('should return false when isActive() is called with a non-matching route', () => {
    const nav = { path: '/test', route: 'test' as ROUTES };
    const router = TestBed.inject(Router);
    jest.spyOn(router, 'url', 'get').mockReturnValue('/other');
    expect(component.isActive(nav)).toBe(false);
  });

  it('should return the expected nav label when navLabel() is called', () => {
    const label = component.navLabel('/test/123');
    expect(label).toBe('nav.test.123.nav');
  });

  it('should navigate to a parent nav route when handleNavClick() is called', () => {
    const nav = { path: '/ai', route: ROUTES.AI };
    const router = TestBed.inject(Router);
    const navigateSpy = jest.spyOn(router, 'navigate').mockResolvedValue(true);
    jest.spyOn(router, 'url', 'get').mockReturnValue('/home');

    component.handleNavClick(nav);

    expect(navigateSpy).toHaveBeenCalledWith(['/ai']);
  });

  describe('breadcrumb of a record no resolver names', () => {
    const url = '/ai/semantic-catalog/clm_prd';
    let data: Record<string, unknown>;
    const last = () => {
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;
      return [
        el.querySelector('.breadcrumb-current')?.textContent?.trim(),
        el.querySelector('h1.page-header')?.textContent?.trim(),
      ];
    };

    beforeEach(() => {
      data = {};
      const router = TestBed.inject(Router);
      jest.spyOn(router, 'url', 'get').mockReturnValue(url);
      Object.defineProperty(router, 'routerState', {
        value: {
          snapshot: { root: { params: { service: 'clm_prd' }, data } },
        },
      });
      component.isLoggedIn$ = of(true);
    });

    it('reads the same as the title once the page publishes its label', () => {
      expect(last()).toEqual(['clm_prd', 'clm_prd']);
      TestBed.inject(DfSnackbarService).setPageLabel(url, 'Claims');
      expect(last()).toEqual(['Claims', 'Claims']);
    });

    it('leaves a crumb the resolver named alone', () => {
      data['data'] = { name: 'claims_db' };
      TestBed.inject(DfSnackbarService).setPageLabel(url, 'Claims');
      expect(last()).toEqual(['claims_db', 'Claims']);
      expect(document.title).toBe('Claims | DreamFactory');
    });
  });

  describe('breadcrumb of a page below a record', () => {
    const url = '/api-connections/role-based-access/1/scope';

    it('shows the name the page publishes, not the id', () => {
      const router = TestBed.inject(Router);
      jest.spyOn(router, 'url', 'get').mockReturnValue(url);
      Object.defineProperty(router, 'routerState', {
        value: { snapshot: { root: { params: { id: '1' }, data: {} } } },
      });
      component.isLoggedIn$ = of(true);
      const parent = () => {
        fixture.detectChanges();
        const link = fixture.nativeElement.querySelector(
          '.breadcrumb-link.parent'
        );
        return [link.textContent.trim(), link.getAttribute('href')];
      };
      const href = '/api-connections/role-based-access/1';
      expect(parent()).toEqual(['1', href]);
      TestBed.inject(DfSnackbarService).setPageLabel(url, 'Reach', 'Analyst');
      expect(parent()).toEqual(['Analyst', href]);
    });
  });

  it('brings the entry of the current page into view', async () => {
    component.isLoggedIn$ = of(true);
    const router = TestBed.inject(Router);
    jest.spyOn(router, 'url', 'get').mockReturnValue('/ai/connections');
    fixture.detectChanges();
    const entry: HTMLElement = fixture.nativeElement.querySelector(
      '[data-testid=nav-ai-connections]'
    );
    const box = entry.closest('.mat-drawer-inner-container') as HTMLElement;
    const at = (el: HTMLElement, top: number, bottom: number) =>
      jest
        .spyOn(el, 'getBoundingClientRect')
        .mockReturnValue({ top, bottom } as DOMRect);
    const show = async () => {
      component.showCurrent();
      await new Promise(resolve => setTimeout(resolve));
      return box.scrollTop;
    };
    // Opening the menu shows the entry too; let that pass first.
    await show();
    at(box, 0, 600);
    at(entry, 640, 670);
    expect(await show()).toBe(70);
    at(entry, 100, 130);
    expect(await show()).toBe(70);
    at(entry, -20, 10);
    expect(await show()).toBe(50);
  });

  it('opens the section that lists the page, not the one in its address', () => {
    component.navList.nav.set([
      {
        path: '/admin-settings',
        route: ROUTES.ADMIN_SETTINGS,
        subRoutes: [{ path: '/admin-settings/users', route: ROUTES.USERS }],
      },
      {
        path: '/system-settings',
        route: ROUTES.SYSTEM_SETTINGS,
        subRoutes: [
          {
            path: '/system-settings/file-logs',
            linkPath: '/admin-settings/logs',
            route: ROUTES.FILE_LOGS,
          },
        ],
      },
    ]);
    const at = (url: string) => {
      jest.spyOn(TestBed.inject(Router), 'url', 'get').mockReturnValue(url);
      component['findActiveSection']();
      return component.activeSection;
    };
    expect(at('/admin-settings/logs')).toBe('/system-settings');
    expect(at('/admin-settings/users/3')).toBe('/admin-settings');
    expect(at('/admin-settings')).toBe('/admin-settings');
    expect(at('/profile')).toBeUndefined();
  });

  describe('missing admin app role notice', () => {
    const signIn = (over: Partial<UserSession>) => {
      TestBed.inject(DfUserDataService).userData = {
        id: 7,
        name: 'Pat',
        sessionToken: 'tok',
        ...over,
      } as UserSession;
      fixture.detectChanges();
      return fixture.nativeElement.querySelector('.app-role-missing');
    };

    it('is shown to a non-admin user without a role', () => {
      expect(signIn({ isSysAdmin: false })).not.toBeNull();
    });

    it('is not shown to a user with a role or to an admin', () => {
      expect(signIn({ isSysAdmin: false, roleId: 3 })).toBeNull();
      expect(signIn({ isSysAdmin: true })).toBeNull();
    });
  });
});
