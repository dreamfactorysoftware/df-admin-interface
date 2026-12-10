import { TestBed } from '@angular/core/testing';
import { Router, UrlTree } from '@angular/router';
import { BehaviorSubject, Observable, of, throwError } from 'rxjs';
import {
  adminsListGuard,
  rootAdminGuard,
  serverSettingsGuard,
} from './admin.guard';
import { DfSystemConfigDataService } from '../services/df-system-config-data.service';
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

describe('adminsListGuard', () => {
  const userData$ = new BehaviorSubject<unknown>(null);
  const fetchEnvironmentData = jest.fn();
  const router = {
    createUrlTree: jest.fn(
      (commands: string[]) => commands as unknown as UrlTree
    ),
  };

  const decide = (user: object) => {
    const seen: unknown[] = [];
    (
      TestBed.runInInjectionContext(() =>
        adminsListGuard()
      ) as Observable<unknown>
    ).subscribe(r => seen.push(r));
    userData$.next(user);
    return seen;
  };

  beforeEach(() => {
    userData$.next(null);
    fetchEnvironmentData.mockReset();
    TestBed.configureTestingModule({
      providers: [
        { provide: DfUserDataService, useValue: { userData$ } },
        {
          provide: DfSystemConfigDataService,
          useValue: { fetchEnvironmentData },
        },
        { provide: Router, useValue: router },
      ],
    });
  });

  const otherAdmin = { isSysAdmin: true, isRootAdmin: false };

  it('lets a manager in without asking the server', () => {
    expect(decide({ isSysAdmin: true, isRootAdmin: true })).toEqual([true]);
    expect(decide({ isSysAdmin: true })).toEqual([true]);
    expect(fetchEnvironmentData).not.toHaveBeenCalled();
  });

  it('lets another admin in while the root admin allows it', () => {
    fetchEnvironmentData.mockReturnValue(
      of({ platform: { adminsVisibleToNonRoot: true } })
    );
    expect(decide(otherAdmin)).toEqual([true]);
  });

  it('sends another admin Home while the setting is off or missing', () => {
    fetchEnvironmentData.mockReturnValue(
      of({ platform: { adminsVisibleToNonRoot: false } })
    );
    expect(decide(otherAdmin)).toEqual([[ROUTES.HOME]]);
    fetchEnvironmentData.mockReturnValue(of({ platform: {} }));
    expect(decide(otherAdmin)).toEqual([[ROUTES.HOME]]);
  });

  it('sends another admin Home when the environment cannot be loaded', () => {
    fetchEnvironmentData.mockReturnValue(throwError(() => new Error('500')));
    expect(decide(otherAdmin)).toEqual([[ROUTES.HOME]]);
  });

  it('sends a non-admin Home without asking the server', () => {
    expect(decide({ isSysAdmin: false })).toEqual([[ROUTES.HOME]]);
    expect(fetchEnvironmentData).not.toHaveBeenCalled();
  });
});
