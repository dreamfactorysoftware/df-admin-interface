import { signal } from '@angular/core';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { DfSystemOverviewComponent } from './df-system-overview.component';
import { DfSetupService } from '../shared/setup/df-setup.service';
import { TranslocoTestingModule, Translation } from '@ngneat/transloco';
import { RouterTestingModule } from '@angular/router/testing';
import { DfNavService } from '../shared/components/df-side-nav/df-nav.service';
import { navSections } from '../shared/components/df-side-nav/nav-sections';
import { ROUTES } from '../shared/types/routes';
import { transformRoutes, withoutRoute } from '../shared/utilities/route';
import { routes } from '../routes';
import { DfSystemConfigDataService } from '../shared/services/df-system-config-data.service';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const ROOT: Translation = require('../../assets/i18n/en.json');

describe('DfSystemOverviewComponent Server Settings card', () => {
  /** The sidebar offers the page or not; this page lists what it lists. */
  const offer = (canOpen: boolean) => {
    const all = transformRoutes(routes);
    TestBed.inject(DfNavService).nav.set(
      navSections(canOpen ? all : withoutRoute(all, ROUTES.SERVER_SETTINGS))
    );
  };
  const environment = { authentication: {}, server: {} };
  let component: DfSystemOverviewComponent;

  const cards = () => component.groups().flatMap(group => group.cards);
  const titles = () => cards().map(card => card.title);

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        HttpClientTestingModule,
        RouterTestingModule,
        TranslocoTestingModule.forRoot({
          langs: { en: ROOT },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        {
          provide: DfSetupService,
          useValue: { state: signal(null), hidden: signal(false) },
        },
        {
          provide: DfSystemConfigDataService,
          useValue: { environment, environment$: of(environment) },
        },
      ],
    });
    offer(false);
    component = TestBed.runInInjectionContext(
      () => new DfSystemOverviewComponent()
    );
  });

  it('has no Server Settings card when it cannot be opened (old backend or no access)', () => {
    expect(titles()).not.toContain('Server settings');
    expect(titles()).toContain('System info');
    expect(titles()).toContain('Cache');
  });

  it('adds the card, right after System Info, once it can be opened', () => {
    const before = titles();
    offer(true);

    expect(titles()).toContain('Server settings');
    expect(titles().filter(title => title !== 'Server settings')).toEqual(
      before
    );
    expect(titles().indexOf('Server settings')).toBe(
      titles().indexOf('System info') + 1
    );
    expect(cards().find(card => card.title === 'Server settings')?.route).toBe(
      '/system-settings/config/server-settings'
    );
  });

  it('counts the records of a page, and says None for an empty one', () => {
    const meta = (title: string) =>
      cards().find(card => card.title === title)?.meta;
    expect(meta('Email templates')).toBeUndefined();
    const http = TestBed.inject(HttpTestingController);
    http
      .expectOne(r => r.url === '/api/v2/system/email_template')
      .flush({ resource: [], meta: { count: 0 } });
    http
      .expectOne(r => r.url === '/api/v2/system/lookup')
      .flush(null, { status: 403, statusText: 'x' });
    expect(meta('Email templates')).toBe('None');
    expect(meta('Global lookup keys')).toBeUndefined();
  });

  it('says something about every page once the counts are in', () => {
    TestBed.inject(HttpTestingController)
      .match(() => true)
      .forEach(request => request.flush({ resource: [] }));
    const bare = cards().filter(card => !card.meta);
    // The version and the cache driver come with the environment, the other
    // two with the setup state; this test has neither.
    expect(bare.map(card => card.title)).toEqual([
      'System info',
      'Alerts',
      'Scheduler',
      'Cache',
    ]);
  });

  it('removes the card again when access goes away', () => {
    offer(true);
    offer(false);
    expect(titles()).not.toContain('Server settings');
  });

  it('keeps the cards array stable between changes', () => {
    const first = component.groups();
    expect(component.groups()).toBe(first);
    offer(true);
    const second = component.groups();
    expect(second).not.toBe(first);
    expect(component.groups()).toBe(second);
  });
});
