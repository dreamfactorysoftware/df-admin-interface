import { TestBed } from '@angular/core/testing';
import { Route, Router, UrlSegment } from '@angular/router';
import { Observable, firstValueFrom, isObservable, of } from 'rxjs';
import { DfAuthService } from '../adf-user-management/services/df-auth.service';
import { DfUserDataService } from '../shared/services/df-user-data.service';
import { HomeRoutes } from './routes';

/** Which of the pages at `/home` opens for whom. */
describe('the first page', () => {
  const everything = HomeRoutes[0];

  async function matches(
    route: Route,
    session: Record<string, unknown> | null,
    { known = true, tabs = [] as string[] } = {}
  ): Promise<boolean> {
    const users = {
      isLoggedIn: known && !!session,
      userData: known ? session : null,
      accessibleTabs: () => of(tabs),
    };
    const checkSession = jest.fn(() => {
      users.userData = session;
      return of(!!session);
    });
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: DfUserDataService, useValue: users },
        { provide: DfAuthService, useValue: { checkSession } },
        { provide: Router, useValue: { getCurrentNavigation: () => null } },
      ],
    });
    const guard = route.canMatch?.[0] as (
      route: Route,
      segments: UrlSegment[]
    ) => boolean | Observable<boolean>;
    const found = TestBed.runInInjectionContext(() => guard(route, []));
    return isObservable(found) ? firstValueFrom(found) : found;
  }

  const person = { id: 9, isSysAdmin: false };
  const limited = { id: 8, isSysAdmin: true, roleId: 4 };
  const full = { id: 1, isSysAdmin: true, isRootAdmin: true };

  it.each([
    ['somebody who is no administrator', person, [], true],
    ['an administrator who may not see roles', limited, ['apps'], true],
    [
      'an administrator who sees keys, roles and APIs',
      limited,
      ['apps', 'roles', 'services'],
      false,
    ],
    ['a full administrator', full, [], false],
    ['nobody, who has to sign in first', null, [], false],
  ])('is Everything or not for %s', async (_, session, tabs, is) => {
    expect(await matches(everything, session, { tabs })).toBe(is);
    // After a reload, too, when the session is still to be asked for.
    expect(await matches(everything, session, { tabs, known: false })).toBe(is);
  });
});
