import { TestBed } from '@angular/core/testing';
import { MatDialog, MatDialogState } from '@angular/material/dialog';
import {
  ActivatedRouteSnapshot,
  NavigationEnd,
  Router,
  RouterStateSnapshot,
  Route,
} from '@angular/router';
import { NEVER, Observable, Subject, of } from 'rxjs';
import { routes } from 'src/app/routes';
import { DfUserDataService } from '../services/df-user-data.service';
import { trackPageEntry, unsavedChangesGuard } from './unsaved-changes.guard';

describe('unsavedChangesGuard', () => {
  let answer: boolean | undefined;
  const close = jest.fn();
  let closed: () => Observable<boolean | undefined>;
  const open = jest.fn(() => ({
    afterClosed: () => closed(),
    getState: () => MatDialogState.OPEN,
    close,
  }));
  const user = { isLoggedIn: true };

  beforeEach(() => {
    open.mockClear();
    close.mockClear();
    closed = () => of(answer);
    user.isLoggedIn = true;
    TestBed.configureTestingModule({
      providers: [
        { provide: MatDialog, useValue: { open } },
        { provide: DfUserDataService, useValue: user },
      ],
    });
  });

  const leave = (dirty: boolean, url = '/home') => {
    let result: unknown;
    const answered = TestBed.runInInjectionContext(() =>
      unsavedChangesGuard(
        { hasUnsavedChanges: () => dirty },
        {} as ActivatedRouteSnapshot,
        {} as RouterStateSnapshot,
        { url } as RouterStateSnapshot
      )
    );
    if (answered instanceof Observable) {
      answered.subscribe(value => (result = value));
      return result;
    }
    return answered;
  };

  it('lets an unchanged form go without a question', () => {
    expect(leave(false)).toBe(true);
    expect(open).not.toHaveBeenCalled();
  });

  it.each([
    [true, true],
    [undefined, false],
  ])('leaves a changed form on the answer %s: %s', (given, expected) => {
    answer = given;
    expect(leave(true)).toBe(expected);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('watches every form that has something to lose', () => {
    const guarded: string[] = [];
    const walk = (list: Route[], path = ''): void =>
      list.forEach(route => {
        const here = [path, route.path].filter(Boolean).join('/');
        if (route.canDeactivate?.includes(unsavedChangesGuard)) {
          guarded.push(here);
        }
        walk(route.children ?? [], here);
      });
    walk(routes);
    expect(guarded).toEqual(
      expect.arrayContaining([
        'profile',
        'system-settings/config/cors/create',
        'system-settings/config/cors/:id',
        'system-settings/config/email-templates/create',
        'system-settings/config/email-templates/:id',
        'system-settings/config/global-lookup-keys',
        'admin-settings/schema/:name/create',
        'admin-settings/schema/:name/:id',
        'admin-settings/schema/:name/:id/fields/create',
        'admin-settings/schema/:name/:id/relationships/create',
        'api-connections/api-types/api-builder/create',
        'api-connections/api-types/api-builder/:id',
      ])
    );
  });

  it('does not ask once the session has ended', () => {
    user.isLoggedIn = false;
    expect(leave(true)).toBe(true);
    user.isLoggedIn = true;
    expect(leave(true, '/auth/login')).toBe(true);
    expect(open).not.toHaveBeenCalled();
  });

  it('takes the question away when another page change takes over', () => {
    closed = () => NEVER;
    const asked = TestBed.runInInjectionContext(() =>
      unsavedChangesGuard(
        { hasUnsavedChanges: () => true },
        {} as ActivatedRouteSnapshot,
        {} as RouterStateSnapshot,
        { url: '/home' } as RouterStateSnapshot
      )
    ) as Observable<boolean>;
    asked.subscribe().unsubscribe();
    expect(close).toHaveBeenCalled();
  });

  describe('after Back', () => {
    const events = new Subject<unknown>();
    const heard = jest.fn();
    const browser = {
      currentEntry: { key: 'form' },
      traverseTo: jest.fn((key: string) => {
        browser.currentEntry = { key };
        window.dispatchEvent(new PopStateEvent('popstate'));
        return { finished: Promise.resolve() };
      }),
    };

    beforeEach(() => {
      browser.traverseTo.mockClear();
      browser.currentEntry = { key: 'form' };
      Object.assign(window, { navigation: browser });
      trackPageEntry({ events } as unknown as Router);
      window.addEventListener('popstate', heard);
    });
    afterEach(() => {
      window.removeEventListener('popstate', heard);
      Object.assign(window, { navigation: undefined });
      events.next(new NavigationEnd(1, '/', '/'));
    });

    const ask = () =>
      new Promise(resolve =>
        (
          TestBed.runInInjectionContext(() =>
            unsavedChangesGuard(
              { hasUnsavedChanges: () => true },
              {} as ActivatedRouteSnapshot,
              {} as RouterStateSnapshot,
              { url: '/list' } as RouterStateSnapshot
            )
          ) as Observable<boolean>
        ).subscribe(resolve)
      );

    it('Cancel returns the browser to the entry of the page', async () => {
      answer = undefined;
      browser.currentEntry = { key: 'list' };
      expect(await ask()).toBe(false);
      expect(browser.traverseTo).toHaveBeenCalledWith('form');
      expect(heard).not.toHaveBeenCalled();
      window.dispatchEvent(new PopStateEvent('popstate'));
      expect(heard).toHaveBeenCalledTimes(1);
    });

    it('Leave, or a link in the page, moves nothing', async () => {
      answer = undefined;
      expect(await ask()).toBe(false);
      answer = true;
      browser.currentEntry = { key: 'list' };
      expect(await ask()).toBe(true);
      expect(browser.traverseTo).not.toHaveBeenCalled();
    });

    it('knows the entry of the page that opened last', async () => {
      browser.currentEntry = { key: 'next' };
      events.next(new NavigationEnd(2, '/next', '/next'));
      browser.currentEntry = { key: 'form' };
      answer = undefined;
      await ask();
      expect(browser.traverseTo).toHaveBeenCalledWith('next');
    });
  });
});
