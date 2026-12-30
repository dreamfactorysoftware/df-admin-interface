import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { BehaviorSubject, of } from 'rxjs';
import { RouterTestingModule } from '@angular/router/testing';
import { DfMayOpenService } from 'src/app/shared/shell/may-open.service';
import { DfSystemConfigDataService } from 'src/app/shared/services/df-system-config-data.service';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { Nav } from 'src/app/shared/types/nav';
import { ROUTES } from 'src/app/shared/types/routes';
import { Environment } from 'src/app/shared/types/system';
import { UserSession } from 'src/app/shared/types/user';
import {
  SEMANTIC_PROBE_URL,
  SemanticAvailability,
  SemanticAvailabilityService,
} from './semantic-availability.service';

const user = (id: number, isSysAdmin = true) =>
  ({ id, isSysAdmin, sessionToken: `token-${id}` }) as UserSession;

const environment = (packages?: string[]) =>
  ({
    platform: packages
      ? { packages: packages.map(name => ({ name, version: '1.0.0' })) }
      : {},
  }) as unknown as Environment;

const INSTALLED = ['dreamfactory/df-core', 'dreamfactory/df-semantic'];

describe('SemanticAvailabilityService', () => {
  let userData$: BehaviorSubject<UserSession | null>;
  let environment$: BehaviorSubject<Environment>;
  let http: HttpTestingController;
  let service: SemanticAvailabilityService;
  let states: SemanticAvailability[];

  function setup(who: UserSession | null, env: Environment) {
    userData$ = new BehaviorSubject(who);
    environment$ = new BehaviorSubject(env);
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        { provide: DfUserDataService, useValue: { userData$ } },
        {
          provide: DfSystemConfigDataService,
          useValue: {
            environment$,
            get environment() {
              return environment$.value;
            },
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    service = TestBed.inject(SemanticAvailabilityService);
    states = [];
    service.state$.subscribe(state => states.push(state));
  }

  afterEach(() => http.verify());

  it('asks nothing while signed out', () => {
    setup(null, environment(INSTALLED));
    expect(states).toEqual(['checking']);
  });

  it('asks nothing when the package list does not name df-semantic', () => {
    setup(user(1), environment(['dreamfactory/df-core']));
    expect(states).toEqual(['checking', 'unsupported']);
  });

  it('is available when the catalog list answers', () => {
    setup(user(1), environment(INSTALLED));
    const req = http.expectOne(SEMANTIC_PROBE_URL);
    // At login the session cookie is not written yet when this leaves.
    expect(req.request.headers.get('X-DreamFactory-Session-Token')).toBe(
      'token-1'
    );
    req.flush({ resource: [] });
    expect(states).toEqual(['checking', 'available']);
  });

  it('asks for a role user too: a role can be given system/semantic', () => {
    // Such a user is not told the packages.
    setup(user(9, false), environment());
    http.expectOne(SEMANTIC_PROBE_URL).flush({ resource: [] });
    expect(states).toEqual(['checking', 'available']);
  });

  it.each([
    [401, 'forbidden'],
    [403, 'forbidden'],
    [404, 'unsupported'],
    [500, 'unknown'],
  ])('reads HTTP %d as %s', (status, expected) => {
    setup(user(1), environment(INSTALLED));
    http
      .expectOne(SEMANTIC_PROBE_URL)
      .flush('<html>', { status, statusText: 'Error' });
    expect(states).toEqual(['checking', expected]);
  });

  it('does not take any 200 for a catalog', () => {
    setup(user(1), environment(INSTALLED));
    http.expectOne(SEMANTIC_PROBE_URL).flush({ something: 'else' });
    expect(states).toEqual(['checking', 'unknown']);
  });

  it('asks once however many screens listen, and again for another user', () => {
    setup(user(1), environment(INSTALLED));
    const seen: boolean[] = [];
    service.available$.subscribe(v => seen.push(v));
    http.expectOne(SEMANTIC_PROBE_URL).flush({ resource: [] });
    userData$.next({ ...user(1), name: 'Renamed' } as UserSession);
    http.expectNone(SEMANTIC_PROBE_URL);
    userData$.next(null);
    userData$.next(user(2));
    http
      .expectOne(SEMANTIC_PROBE_URL)
      .flush('', { status: 403, statusText: 'Forbidden' });
    expect(seen).toEqual([false, true, false]);
  });

  it('does not wait forever for an environment that never loads', fakeAsync(() => {
    setup(user(1), {} as Environment);
    tick(3999);
    http.expectNone(SEMANTIC_PROBE_URL);
    tick(1);
    http.expectOne(SEMANTIC_PROBE_URL).flush({ resource: [] });
    expect(states).toEqual(['checking', 'available']);
  }));
});

/**
 * The entry in the list every menu, search and page asks. A root admin gets the whole route table with
 * no tab filter, so the gate cannot live in the tab filter alone.
 */
describe('what is listed: Semantic Catalog entry', () => {
  let available$: BehaviorSubject<boolean>;
  let userData$: BehaviorSubject<UserSession | null>;
  let restrictedAccess$: BehaviorSubject<string[]>;

  const ai = () =>
    TestBed.inject(DfMayOpenService)
      .pages()
      .filter((n: Nav) => n.path.startsWith('/ai/'));
  const aiRoutes = () => ai().map(n => n.route);

  function create(who: Partial<UserSession>, tabs: string[] = []) {
    userData$.next(who as UserSession);
    restrictedAccess$.next(tabs);
    TestBed.inject(DfMayOpenService);
  }

  beforeEach(() => {
    available$ = new BehaviorSubject(false);
    userData$ = new BehaviorSubject<UserSession | null>(null);
    restrictedAccess$ = new BehaviorSubject<string[]>([]);
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, RouterTestingModule],
      providers: [
        { provide: SemanticAvailabilityService, useValue: { available$ } },
        {
          provide: DfUserDataService,
          useValue: {
            userData$,
            restrictedAccess$,
            isLoggedIn$: of(true),
            get userData() {
              return userData$.value;
            },
          },
        },
      ],
    });
  });

  const rootAdmin = { id: 1, isRootAdmin: true, isSysAdmin: true };

  it('is hidden until the catalog is known to open', () => {
    create(rootAdmin);
    expect(aiRoutes()).toContain(ROUTES.AI_MCP);
    expect(aiRoutes()).not.toContain(ROUTES.AI_SEMANTIC_CATALOG);
  });

  it('appears as one plain link, with no reload', () => {
    create(rootAdmin);
    available$.next(true);
    const at = aiRoutes().indexOf(ROUTES.AI_SEMANTIC_CATALOG);
    expect(at).toBeGreaterThan(-1);
    expect(ai()[at].subRoutes).toBeUndefined();
    expect(ai()[at].linkPath).toBeUndefined();
  });

  it.each([
    ['an admin limited to tabs', { isSysAdmin: true, roleId: 9, role_id: 9 }],
    ['a user with a role', { isSysAdmin: false, roleId: 9, role_id: 9 }],
  ])('shows for %s who can open it', (_, who) => {
    available$.next(true);
    create({ id: 2, isRootAdmin: false, ...who }, ['apps']);
    expect(aiRoutes()).toContain(ROUTES.AI_SEMANTIC_CATALOG);
  });
});
