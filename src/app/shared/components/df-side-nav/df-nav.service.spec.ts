import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { BehaviorSubject, Subject } from 'rxjs';
import { NavigationEnd } from '@angular/router';
import { DfUserDataService } from '../../services/df-user-data.service';
import { DfSetupService } from '../../setup/df-setup.service';
import { ROUTES } from '../../types/routes';
import { DfNavService } from './df-nav.service';

const KEYS = '/api-connections/api-keys';
const USERS = '/admin-settings/users';

describe('DfNavService', () => {
  const needs = signal(new Map<string, number>());
  const fresh = signal(new Map<string, number>());
  const userData$ = new BehaviorSubject<{ id: number } | null>({ id: 7 });
  let events: Subject<unknown>;
  let router: { events: Subject<unknown>; url: string };

  const create = () => {
    TestBed.resetTestingModule();
    events = new Subject();
    router = { events, url: '/home' };
    TestBed.configureTestingModule({
      providers: [
        { provide: Router, useValue: router },
        { provide: DfUserDataService, useValue: { userData$ } },
        {
          provide: DfSetupService,
          useValue: { navNeeds: needs, navNew: fresh },
        },
      ],
    });
    const service = TestBed.inject(DfNavService);
    service.nav.set([
      {
        path: '/admin-settings',
        route: ROUTES.ADMIN_SETTINGS,
        subRoutes: [
          { path: KEYS, route: ROUTES.API_KEYS },
          { path: USERS, route: ROUTES.USERS },
        ],
      },
    ]);
    return service;
  };
  const open = (url: string) => {
    router.url = url;
    events.next(new NavigationEnd(1, url, url));
  };

  beforeEach(() => {
    localStorage.clear();
    needs.set(new Map());
    fresh.set(new Map());
    userData$.next({ id: 7 });
  });

  it('marks nothing when nothing needs anyone', () => {
    expect(create().marks().size).toBe(0);
  });

  it('shows on the section what is inside, and need before new', () => {
    fresh.set(new Map([[USERS, 1]]));
    const service = create();
    expect([...service.marks()]).toEqual([
      [USERS, 'new'],
      ['/admin-settings', 'new'],
    ]);
    needs.set(new Map([[KEYS, 2]]));
    expect(service.marks().get('/admin-settings')).toBe('needs');
    expect(service.marks().get(KEYS)).toBe('needs');
  });

  it('drops the circle once this person opened the page, for good', () => {
    fresh.set(new Map([[USERS, 1]]));
    const service = create();
    open(`${USERS}/3?x=1`);
    expect(service.marks().size).toBe(0);
    expect(create().marks().size).toBe(0);
    userData$.next({ id: 8 });
    expect(create().marks().get(USERS)).toBe('new');
  });

  it('keeps the dot on an opened page', () => {
    needs.set(new Map([[KEYS, 1]]));
    const service = create();
    open(KEYS);
    expect(service.marks().get(KEYS)).toBe('needs');
  });
});
