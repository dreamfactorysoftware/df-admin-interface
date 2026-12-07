import { TestBed } from '@angular/core/testing';
import { Router, UrlTree } from '@angular/router';
import { BehaviorSubject, Observable, of, throwError } from 'rxjs';
import { rootAdminGuard, serverSettingsGuard } from './admin.guard';
import { DfUserDataService } from '../services/df-user-data.service';
import { ROUTES } from '../types/routes';

describe('serverSettingsGuard', () => {
  const userData$ = new BehaviorSubject<unknown>(null);
  const accessibleTabs = jest.fn();
  const router = {
    createUrlTree: jest.fn(
      (commands: string[]) => commands as unknown as UrlTree
    ),
  };

  const run = () =>
    TestBed.runInInjectionContext(() =>
      serverSettingsGuard()
    ) as Observable<unknown>;

  beforeEach(() => {
    userData$.next(null);
    router.createUrlTree.mockClear();
    accessibleTabs.mockReset().mockReturnValue(of([]));
    TestBed.configureTestingModule({
      providers: [
        { provide: DfUserDataService, useValue: { userData$, accessibleTabs } },
        { provide: Router, useValue: router },
      ],
    });
  });

  it('sends a restricted admin Home when the tabs cannot be loaded', done => {
    accessibleTabs.mockReturnValue(throwError(() => new Error('403')));
    userData$.next({ isSysAdmin: true, roleId: 3 });
    run().subscribe(r => {
      expect(r).toEqual([ROUTES.HOME]);
      done();
    });
  });

  it('waits for user data instead of deciding on the initial null', () => {
    const seen: unknown[] = [];
    run().subscribe(r => seen.push(r));
    expect(seen).toEqual([]);
    userData$.next({ isSysAdmin: true });
    expect(seen).toEqual([true]);
  });
});

describe('rootAdminGuard', () => {
  const userData$ = new BehaviorSubject<unknown>(null);
  const router = {
    createUrlTree: jest.fn(
      (commands: string[]) => commands as unknown as UrlTree
    ),
  };

  const run = () =>
    TestBed.runInInjectionContext(() =>
      rootAdminGuard()
    ) as Observable<unknown>;

  const decide = (user: object) => {
    const seen: unknown[] = [];
    run().subscribe(r => seen.push(r));
    userData$.next(user);
    return seen;
  };

  beforeEach(() => {
    userData$.next(null);
    router.createUrlTree.mockClear();
    TestBed.configureTestingModule({
      providers: [
        { provide: DfUserDataService, useValue: { userData$ } },
        { provide: Router, useValue: router },
      ],
    });
  });

  it('lets the root admin in (df-compliance installed)', () => {
    expect(decide({ isSysAdmin: true, isRootAdmin: true })).toEqual([true]);
  });

  it('sends a non-root admin Home (df-compliance installed)', () => {
    expect(decide({ isSysAdmin: true, isRootAdmin: false })).toEqual([
      [ROUTES.HOME],
    ]);
  });

  it('lets a sys admin in when df-compliance is not installed', () => {
    expect(decide({ isSysAdmin: true })).toEqual([true]);
  });

  it('waits for user data instead of deciding on the initial null', () => {
    const seen: unknown[] = [];
    run().subscribe(r => seen.push(r));
    expect(seen).toEqual([]);
  });
});
